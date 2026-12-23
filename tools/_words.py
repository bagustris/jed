"""Write and read the word data: entry chunks plus the indexes into them.

Every entry gets a number ("gid"): its position when all entries are sorted by
folded reading. Indexes store gids only, and entry `gid` lives in
data/entries/<gid // CHUNK, hex>.json at offset gid % CHUNK. Sorting by reading
keeps the results of a kana prefix search in one or two neighbouring chunks.

gids are only meaningful within one build, so nothing persistent may use them:
URLs, the notepad and history identify a word by its JMdict id ("seq"), which
data/index/seq/ maps back to a gid. Every file containing gids carries the
build it belongs to in "b"; js/data-loader.js refuses to mix builds, which could
otherwise happen in a page that stays open while new data is deployed.
"""
import collections
import glob
import hashlib
import json
import os
import re
import unicodedata

from _common import (
    DATA, char_bucket, english_bucket, fold_kana, gloss_tokens, kana_bucket,
    plain_latin, seq_bucket, stamp_data_version, stamp_words_build, strip_parens, write_dir,
)

CHUNK = 128          # entries per chunk file
PREVIEWS = 40        # results per token/kana whose preview is embedded in the index
GLOSS_PREVIEW = 120  # characters

# A sense carrying one of these is a poor first answer to an English query.
MARKED_USAGE = {
    "arch", "obs", "rare", "dated", "hist", "vulg", "derog", "sl", "net-sl", "m-sl", "joc", "col",
    "hon", "hum", "pol", "poet", "fam", "chn", "male", "fem", "form", "sens",
}
NOT_A_WORD = {"organization", "company", "product", "work", "place", "surname", "given", "person", "serv", "ev"}

AFFIXES = {"pref", "suf", "n-pref", "n-suf", "ctr"}

COMMON, PRIMARY = 1, 2  # flag bits in data/index/kana/*.json


def is_common(entry):
    return any(f.get("c") for f in entry["k"] + entry["r"])


def search_only(form):
    """JMdict sK/sk: a form listed to be findable, not to be displayed."""
    return bool({"sK", "sk"} & set(form.get("tg", [])))


def compact(entry):
    """Drop false/empty fields; js/data-loader.js restores them."""
    def form(f):
        return {key: value for key, value in f.items() if value}
    return {
        "k": [form(f) for f in entry["k"]],
        "r": [form(f) for f in entry["r"]],
        "s": [form(s) for s in entry["s"]],
    }


def preview(seq, entry):
    """What a result card shows: [seq, kanji, reading, gloss, pos, common]."""
    kanji = next((k["t"] for k in entry["k"] if not search_only(k)), 0)
    sense = entry["s"][0]
    gloss = "; ".join(sense["gloss"])
    if len(gloss) > GLOSS_PREVIEW:
        gloss = gloss[:GLOSS_PREVIEW].rsplit(" ", 1)[0].rstrip(";,") + "…"
    return [seq, kanji, entry["r"][0]["t"], gloss, (sense.get("pos") or [0])[0], int(is_common(entry))]


def rank_glosses(entry):
    """{token: sort key} for one entry; smaller is a better answer. The first
    element is 0 when some gloss consists of just that word ("to eat"), 1 when
    the word is only part of a gloss ("to eat out")."""
    best = {}
    reading_len = len(entry["r"][0]["t"])
    uncommon = 0 if is_common(entry) else 1
    for si, sense in enumerate(entry["s"]):
        misc = set(sense.get("misc", []))
        affix = AFFIXES & set(sense.get("pos", []))
        marked = 2 if misc & NOT_A_WORD else 1 if misc & MARKED_USAGE or affix else 0
        for gi, gloss in enumerate(sense["gloss"]):
            plain = " ".join(strip_parens(plain_latin(gloss)).split())
            tokens = gloss_tokens(plain)
            whole = re.sub(r"^(to|a|an|the) ", "", plain)
            for tok in tokens:
                key = (0 if whole == tok else 1, uncommon, marked, si, gi, len(tokens), reading_len)
                if tok not in best or key < best[tok]:
                    best[tok] = key
    return best


def write_words(entries):
    """entries: iterable of (seq, {"k": [...], "r": [...], "s": [...]})."""
    order = sorted(entries, key=lambda e: (kana_bucket(e[1]["r"][0]["t"]), fold_kana(e[1]["r"][0]["t"]), int(e[0])))

    chunks = collections.defaultdict(list)
    seq_index = collections.defaultdict(dict)
    kana_rows = collections.defaultdict(dict)   # bucket -> {(folded reading, gid): flags}
    headwords = collections.defaultdict(dict)   # bucket -> {headword: [ref]}
    postings = collections.defaultdict(list)    # token -> [(rank key, gid)]

    for gid, (seq, entry) in enumerate(order):
        chunks[format(gid // CHUNK, "03x")].append({"id": seq, **compact(entry)})
        seq_index[seq_bucket(seq)][seq] = gid
        common = is_common(entry)

        for i, r in enumerate(entry["r"]):
            folded = fold_kana(r["t"])
            if folded:
                flags = (COMMON if common else 0) | (PRIMARY if i == 0 else 0)
                rows = kana_rows[kana_bucket(r["t"])]
                rows[folded, gid] = rows.get((folded, gid), 0) | flags

        # Several entries can share a spelling (今日 is both きょう and
        # こんにち), hence a list. ref = gid * 2 + common.
        for k in entry["k"]:
            text = unicodedata.normalize("NFKC", k["t"])
            refs = headwords[char_bucket(text[0])].setdefault(text, [])
            if gid * 2 + common not in refs:
                refs.append(gid * 2 + common)

        for tok, key in rank_glosses(entry).items():
            postings[tok].append((key, gid))

    def previews(gids):
        return {gid: preview(*order[gid]) for gid in gids}

    kana_files = {}
    for bucket, rows in kana_rows.items():
        ordered = sorted(rows.items())
        # A one-kana query matches the whole bucket, so its results would be
        # scattered over every chunk; ship those previews with the index.
        # Must cover what js/search.js's scoreReading() ranks highest.
        one_kana = sorted(ordered, key=lambda row: (
            row[0][0] != bucket, -(row[1] & COMMON),
            -(row[1] & PRIMARY) if row[0][0] == bucket else 0, len(row[0][0])))
        kana_files[bucket] = {
            "r": [folded for (folded, _), _ in ordered],
            "g": [gid for (_, gid), _ in ordered],
            "f": [flags for _, flags in ordered],
            "p": previews(gid for (_, gid), _ in one_kana[:PREVIEWS]),
        }

    # {token: [how many are whole-gloss matches, ref, ref, ...best first]}
    english = collections.defaultdict(lambda: {"t": {}, "p": {}})
    for tok in sorted(postings, key=lambda t: (len(t), t)):
        ranked = sorted(postings[tok])
        whole = sum(1 for key, _ in ranked if key[0] == 0)
        target = english[english_bucket(tok)]
        target["t"][tok] = [whole] + [gid * 2 + is_common(order[gid][1]) for _, gid in ranked]
        target["p"].update(previews(gid for _, gid in ranked[:PREVIEWS]))

    build = hashlib.sha256(",".join(seq for seq, _ in order).encode()).hexdigest()[:8]
    write_dir("entries", {name: {"b": build, "e": chunk} for name, chunk in chunks.items()})
    write_dir("index/seq", {name: {"b": build, "s": m} for name, m in seq_index.items()})
    write_dir("index/kana", {name: {"b": build, **f} for name, f in kana_files.items()})
    write_dir("index/kanji", {name: {"b": build, "h": m} for name, m in headwords.items()})
    write_dir("index/english", {name: {"b": build, **f} for name, f in english.items()})
    stamp_words_build(build)
    print(f"words: {len(order)} entries, {len(postings)} English tokens")


def iter_words():
    """Yield (seq, shard, entry) for every word already built into data/."""
    paths = sorted(glob.glob(os.path.join(DATA, "entries", "*.json")))
    if not paths:
        raise SystemExit("missing data/entries/ -- run build_data.py first")
    for path in paths:
        with open(path, encoding="utf-8") as f:
            for entry in json.load(f)["e"]:
                yield entry["id"], kana_bucket(entry["r"][0]["t"]), entry


if __name__ == "__main__":
    # Re-derive chunks and indexes from the entries already in data/, e.g.
    # after changing the ranking above. Needs no downloads.
    write_words([(seq, entry) for seq, _shard, entry in iter_words()])
    stamp_data_version()
