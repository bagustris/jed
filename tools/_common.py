"""Shared helpers for the tools/build_*.py data-regeneration scripts: paths,
bucket keys, reading normalization, and bucketed JSON I/O.

The bucket-key functions and fold_kana() are one half of a contract -- the
other half is js/data-loader.js. See README.md, "Frontend/build contract".
"""
import collections
import glob
import hashlib
import json
import os
import re
import shutil
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")


def find_one(scratch, pattern):
    matches = glob.glob(os.path.join(scratch, pattern))
    if not matches:
        raise SystemExit(f"missing {pattern} in {scratch} -- run download_sources.py first")
    return matches[0]


# ------------------------------------------------------ reading/text keys --

SMALL_TO_BASE = {
    "ぁ": "あ", "ぃ": "い", "ぅ": "う", "ぇ": "え", "ぉ": "お",
    "っ": "つ", "ゃ": "や", "ゅ": "ゆ", "ょ": "よ", "ゎ": "わ",
}
VOWEL_ROWS = {
    "あ": "あかさたなはまやらわがざだばぱぁゃゎゕ",
    "い": "いきしちにひみりぎじぢびぴぃゐ",
    "う": "うくすつぬふむゆるぐずづぶぷぅゅゔ",
    "え": "えけせてねへめれげぜでべぺぇゑゖ",
    "お": "おこそとのほもよろをごぞどぼぽぉょ",
}
VOWEL_OF = {ch: vowel for vowel, row in VOWEL_ROWS.items() for ch in row}
SAME_SOUND = {"を": "お", "ぢ": "じ", "づ": "ず"}


def fold_kana(text):
    """Collapse spellings that sound the same onto one search key: katakana ->
    hiragana, ー -> the vowel it lengthens (コーヒー -> こおひい), を/ぢ/づ ->
    お/じ/ず, and drop ・ and spaces. Applied to indexed readings here and to
    the typed query in js/data-loader.js's foldKana()."""
    out = []
    for ch in unicodedata.normalize("NFKC", text):
        if "ァ" <= ch <= "ヶ":
            ch = chr(ord(ch) - 0x60)
        if ch == "ー" and out:
            ch = VOWEL_OF.get(out[-1], ch)
        if ch == "・" or ch.isspace():
            continue
        out.append(SAME_SOUND.get(ch, ch))
    return "".join(out)


def kana_bucket(text):
    """First kana of a folded reading, small kana -> base; anything that is
    not hiragana goes to a shared catch-all."""
    ch = fold_kana(text)[:1]
    ch = SMALL_TO_BASE.get(ch, ch)
    return ch if ch and "ぁ" <= ch <= "ん" else "_other"


def char_bucket(ch):
    """codepoint % 256, for anything keyed by a (kanji) character."""
    return format(ord(ch) % 256, "02x")


def seq_bucket(seq):
    """JMdict id % 256, for anything keyed by a word entry."""
    return format(int(seq) % 256, "02x")


def english_bucket(token):
    """First three characters, '_' for padding and for anything not a-z. The
    fourth character is always '_': con.json, aux.json and nul.json can't exist
    on Windows, which would make the repository impossible to check out there."""
    return "".join(c if "a" <= c <= "z" else "_" for c in token[:3].ljust(4, "_"))


# ---------------------------------------------------------------- file I/O --

def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    return os.path.getsize(path)


def write_dir(name, files):
    """Replace data/<name>/ with one <key>.json per item of `files`."""
    out_dir = os.path.join(DATA, *name.split("/"))
    shutil.rmtree(out_dir, ignore_errors=True)
    sizes = {key: dump(os.path.join(out_dir, f"{key}.json"), obj) for key, obj in files.items()}
    largest = max(sizes, key=sizes.get)
    print(f"{name}/: {len(sizes)} files, {sum(sizes.values())/1e6:.1f} MB, "
          f"largest {largest}.json ({sizes[largest]/1e3:.0f} KB)")


def write_buckets(name, mapping, bucket_fn):
    """Split one big {key: value} mapping into data/<name>/<bucket>.json."""
    buckets = collections.defaultdict(dict)
    for key, value in mapping.items():
        buckets[bucket_fn(key)][key] = value
    write_dir(name, buckets)


def read_buckets(name):
    """Inverse of write_buckets()."""
    paths = sorted(glob.glob(os.path.join(DATA, *name.split("/"), "*.json")))
    if not paths:
        raise SystemExit(f"missing data/{name}/ -- see tools/README.md for the build order")
    out = {}
    for path in paths:
        with open(path, encoding="utf-8") as f:
            out.update(json.load(f))
    return out


def data_hash():
    """Content hash of everything under data/. js/__tests__/data-loader-test.js
    recomputes it to catch a forgotten stamp."""
    digest = hashlib.sha256()
    paths = [os.path.relpath(os.path.join(d, name), DATA).replace(os.sep, "/")
             for d, _, names in os.walk(DATA) for name in names]
    for rel in sorted(paths, key=lambda p: p.encode("utf-8")):
        digest.update(rel.encode("utf-8") + b"\0")
        with open(os.path.join(DATA, rel), "rb") as f:
            digest.update(f.read())
    return digest.hexdigest()[:12]


def stamp_words_build(build):
    """Record which numbering of the entries the word files use, see _words.py."""
    dump(os.path.join(DATA, "words-build.json"), build)


def stamp_data_version():
    """Write js/data-version.js. Every data URL carries this value, which is
    what lets the service worker cache data files forever: changed data means
    changed URLs. Each build script calls this last."""
    version = data_hash()
    with open(os.path.join(DATA, "words-build.json"), encoding="utf-8") as f:
        build = json.load(f)
    path = os.path.join(ROOT, "js", "data-version.js")
    with open(path, "w", encoding="utf-8") as f:
        f.write("// Generated by tools/_common.py's stamp_data_version() -- do not edit.\n"
                "// Loaded by both index.html and sw.js (importScripts).\n"
                f"self.JED_DATA_VERSION = '{version}';\n"
                f"self.JED_WORDS_BUILD = '{build}';\n")
    print(f"data version: {version}")


# ------------------------------------------------------------ gloss tokens --

TOKEN_RE = re.compile(r"[a-z][a-z'-]*")


def strip_parens(text):
    """Drop parenthetical asides, including nested ones ("dog (Canis (lupus)
    familiaris)" -> "dog")."""
    out, depth = [], 0
    for ch in text:
        if ch == "(":
            depth += 1
            out.append(" ")
        elif ch == ")" and depth:
            depth -= 1
        elif not depth:
            out.append(ch)
    return "".join(out)


def plain_latin(text):
    """Lowercase, accents removed (café -> cafe)."""
    text = unicodedata.normalize("NFKD", text)
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


def gloss_tokens(plain):
    """Words of a gloss; a hyphenated one also counts as its parts, so that
    "part time" finds "part-time"."""
    out = []
    for tok in TOKEN_RE.findall(plain):
        out.append(tok)
        if "-" in tok:
            out += tok.split("-")
    return [t for t in out if len(t) > 1]
