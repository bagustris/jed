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
import math
import os
import re
import unicodedata

from _common import (
    DATA, char_bucket, english_bucket, fold_kana, gloss_tokens, kana_bucket,
    plain_latin, read_buckets, seq_bucket, stamp_data_version, stamp_words_build, strip_parens, write_dir,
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

COMMON, PRIMARY = 1, 2  # flag bits in data/index/kana/*.json; the bits above them
USAGE_SHIFT = 2         # hold usage_level(), 0-15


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


def main_kanji(entry):
    return next((k["t"] for k in entry["k"] if not search_only(k)), 0)


def kana_first(entry):
    """Usually written in kana, at least in its main sense: show これ, not 此れ."""
    return bool(main_kanji(entry)) and "uk" in entry["s"][0].get("misc", [])


def preview(seq, entry):
    """What a result card shows: [seq, kanji, reading, gloss, pos, common], and
    a final 1 for words shown in kana first."""
    sense = entry["s"][0]
    gloss = "; ".join(sense["gloss"])
    if len(gloss) > GLOSS_PREVIEW:
        gloss = gloss[:GLOSS_PREVIEW].rsplit(" ", 1)[0].rstrip(";,") + "…"
    out = [seq, main_kanji(entry), entry["r"][0]["t"], gloss, (sense.get("pos") or [0])[0], int(is_common(entry))]
    return out + [1] if kana_first(entry) else out


# ----------------------------------------------------- how much a word is used --

MAX_PHRASE = 8
KANJI_RE = re.compile("[一-鿿々]")
KANA = "".join(map(chr, range(ord("ぁ"), ord("ゖ") + 1))) + "".join(map(chr, range(ord("ァ"), ord("ヶ") + 1))) + "ー"
INFLECTED = re.compile("v[15k]|adj-ix?$")

# What can follow the stem of a verb/adjective, by its dictionary ending.
ENDINGS = {
    "う": "わいうえおっ", "く": "かきくけこいっ", "ぐ": "がぎぐげごい", "す": "さしすせそ", "つ": "たちつてとっ",
    "ぬ": "なにぬねのん", "ぶ": "ばびぶべぼん", "む": "まみむめもん", "る": "らりるれろっ", "い": "いくかけさそ",
}
ICHIDAN_ENDINGS = "るたてまなれよずさ"


def count_phrases(sentences):
    """{phrase: number of sentences it occurs in}. Kanji at either end of a
    phrase must not continue outside it: 日本 says nothing about 本."""
    counts = collections.Counter()
    for text in sentences:
        kanji = [bool(KANJI_RE.match(c)) for c in text] + [False]
        found = set()
        for i in range(len(text)):
            if i and kanji[i] and kanji[i - 1]:
                continue
            for j in range(i + 1, min(len(text), i + MAX_PHRASE) + 1):
                if not (kanji[j - 1] and kanji[j]):
                    found.add(text[i:j])
        counts.update(found)
    return counts


def usage_counter(entries):
    """A function (seq, entry[, spelling]) -> how much the word is used in that
    spelling (default: its usual one), estimated from the example sentences
    already in data/ (0 for everything without them). Decides which of several
    words with the same reading or spelling comes first."""
    try:
        own = read_buckets("sentences/word")
        lists = [*own.values(), *read_buckets("sentences/kanji").values()]
    except SystemExit:
        print("no data/sentences/ yet: words are not ranked by use -- run _words.py again after building them")
        return lambda seq, entry, word=None: 0
    sentences = {s["jp"]: s.get("furigana", ()) for group in lists for s in group}
    counts = count_phrases(sentences)
    # {word: {reading: times}}: the corpus gives readings for ambiguous words.
    furigana = collections.defaultdict(collections.Counter)
    for parts in sentences.values():
        for part in parts:
            if part["r"]:
                furigana[part["t"]][part["r"]] += 1

    def spellings(entry):
        """How the word can be written in a text, the usual way last."""
        kanji, kana = main_kanji(entry), entry["r"][0]["t"]
        return [kanji, kana] if kana_first(entry) else [kanji or kana]

    def endings(word, entry):
        """(stem, the kana that can follow it), or None if not inflected."""
        pos = [p for p in entry["s"][0].get("pos", []) if INFLECTED.match(p)]
        if not pos or len(word) < 2:
            return None
        ichidan = any(p.startswith("v1") or p == "vk" for p in pos)
        return word[:-1], ICHIDAN_ENDINGS if ichidan else ENDINGS.get(word[-1], word[-1])

    def weight(word, entry):
        """More senses mean a more basic word -- but not in kanji, if it is
        usually written in kana (正面: しょうめん, not まとも)."""
        return len(entry["s"]) * (1 if word == spellings(entry)[-1] else 0.1)

    # {食: べう...}: what follows a kanji when it is the start of a verb or
    # adjective, not a word of its own.
    okurigana = collections.defaultdict(set)
    weights = collections.Counter()  # of all the words with that spelling
    for _seq, entry in entries:
        for word in spellings(entry):
            weights[word] += weight(word, entry)
            if is_common(entry) and endings(word, entry):
                stem, after = endings(word, entry)
                kanji = stem.rstrip(KANA)
                okurigana[kanji].update(stem[len(kanji)] if len(kanji) < len(stem) else after)

    def count(word, entry):
        inflected = endings(word, entry)
        if inflected:
            stem, after = inflected
            # い, す or な alone would match everything.
            return counts[word] if len(stem) == 1 and stem in KANA else sum(counts[stem + c] for c in after)
        # A kana alone is found in every word, unless it is a particle.
        if word in KANA and entry["s"][0].get("pos", [0])[0] != "prt":
            return 0
        return max(0, counts[word] - sum(counts[word + c] for c in okurigana.get(word, ())))

    def share(word, entry):
        """How often a spelling that several words have (下手: へた, したて, しもて;
        いる: 居る, 要る) stands for this one: as furigana tells, or a guess."""
        known = furigana[word]
        guess = weight(word, entry) / weights[word]
        return (sum(known[r["t"]] for r in entry["r"]) + guess) / (sum(known.values()) + 1)

    def usage(seq, entry, word=None):
        word = word or spellings(entry)[-1]
        amount = count(word, entry) * share(word, entry)
        # No sentence was found, or picked by JMdict's editors, for this very word.
        if seq not in own:
            amount *= 0.1
        sense = entry["s"][0]
        pos = set(sense.get("pos", []))
        affix = AFFIXES & pos and "n" not in pos  # 愛 is both
        if affix or {"arch", "obs", "rare", "dated"} & set(sense.get("misc", [])):
            amount *= 0.1
        return amount

    return usage


def usage_level(amount):
    return min(15, round(math.log2(1 + amount)))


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


def kana_score(reading, query, flags):
    """scoreReading() in js/search.js."""
    exact = reading == query
    return ((103 if flags & PRIMARY else 100) if exact else 35) + (10 if flags & COMMON else 0) \
        + 0.19 * (flags >> USAGE_SHIFT) - 0.5 * len(reading)


def write_words(entries):
    """entries: list of (seq, {"k": [...], "r": [...], "s": [...]})."""
    usage = usage_counter(entries)
    order = sorted(entries, key=lambda e: (kana_bucket(e[1]["r"][0]["t"]), fold_kana(e[1]["r"][0]["t"]), int(e[0])))

    chunks = collections.defaultdict(list)
    seq_index = collections.defaultdict(dict)
    kana_rows = collections.defaultdict(dict)   # bucket -> {(folded reading, gid): flags}
    headwords = collections.defaultdict(dict)   # bucket -> {headword: {ref: rank key}}
    postings = collections.defaultdict(list)    # token -> [(rank key, gid)]

    for gid, (seq, entry) in enumerate(order):
        chunks[format(gid // CHUNK, "03x")].append({"id": seq, **compact(entry)})
        seq_index[seq_bucket(seq)][seq] = gid
        common = is_common(entry)
        used = usage(seq, entry)

        for i, r in enumerate(entry["r"]):
            folded = fold_kana(r["t"])
            if folded:
                flags = (COMMON if common else 0) | (PRIMARY if i == 0 else 0) | usage_level(used) << USAGE_SHIFT
                rows = kana_rows[kana_bucket(r["t"])]
                rows[folded, gid] = rows.get((folded, gid), 0) | flags

        # Several entries can share a spelling (今日 is both きょう and
        # こんにち), hence a list. ref = gid * 2 + common. Best first: words
        # whose main spelling this is (人 for ひと, but not for 仁), most used.
        main = main_kanji(entry)
        level = usage_level(usage(seq, entry, main)) if main else 0
        for k in entry["k"]:
            text = unicodedata.normalize("NFKC", k["t"])
            refs = headwords[char_bucket(text[0])].setdefault(text, {})
            key = (not common, k["t"] != main, -level, kana_first(entry), -used, gid)
            ref = gid * 2 + common
            refs[ref] = min(key, refs.get(ref, key))

        for tok, key in rank_glosses(entry).items():
            postings[tok].append((key, gid))

    def previews(gids):
        return {gid: preview(*order[gid]) for gid in gids}

    kana_files = {}
    for bucket, rows in kana_rows.items():
        ordered = sorted(rows.items())
        # A one-kana query matches the whole bucket, so its results would be
        # scattered over every chunk; ship those previews with the index.
        one_kana = sorted(ordered, key=lambda row: (-kana_score(row[0][0], bucket, row[1]), row[0][1]))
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
    write_dir("index/kanji", {
        name: {"b": build, "h": {text: sorted(refs, key=refs.get) for text, refs in m.items()}}
        for name, m in headwords.items()
    })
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
