#!/usr/bin/env python3
"""Convert downloaded upstream sources (see download_sources.py) into the
sharded JSON the app fetches at runtime, plus jouyo-only KanjiVG SVGs.

Usage:
  python3 download_sources.py /tmp/jed-build
  python3 build_data.py /tmp/jed-build

Regenerate after a jmdict-simplified/KanjiVG update by re-running both.
"""
import glob
import json
import os
import sys

from _common import DATA, char_bucket, dump, find_one, stamp_data_version, write_buckets
from _words import write_words

SCRATCH = sys.argv[1] if len(sys.argv) > 1 else "/tmp/jed-build"


# ------------------------------------------------------------- word data --

def build_words():
    path = find_one(SCRATCH, "jmdict-eng-*.json")
    with open(path, encoding="utf-8") as f:
        words = json.load(f)["words"]

    entries = []
    for w in words:
        senses = []
        for s in w.get("sense", []):
            gloss = [g["text"] for g in s.get("gloss", []) if g.get("lang") == "eng"]
            if not gloss:
                continue
            senses.append({
                "pos": s.get("partOfSpeech", []),
                "gloss": gloss,
                "misc": s.get("misc", []),
                "field": s.get("field", []),
            })
        if not senses:
            continue

        entries.append((w["id"], {
            "k": [{"t": k["text"], "c": k.get("common", False), "tg": k.get("tags", [])} for k in w.get("kanji") or []],
            "r": [{"t": r["text"], "c": r.get("common", False), "tg": r.get("tags", [])} for r in w["kana"]],
            "s": senses,
        }))
    write_words(entries)


# ------------------------------------------------------------ kanji data --

# Jōyō kanji that KRADFILE/RADKFILE only have under their JIS X 0208 form.
KRAD_VARIANT = {"剝": "剥", "𠮟": "叱"}


def build_kanji():
    kanjidic_path = find_one(SCRATCH, "kanjidic2-en-*.json")
    kradfile_path = find_one(SCRATCH, "kradfile-*.json")

    with open(kanjidic_path, encoding="utf-8") as f:
        chars = json.load(f)["characters"]
    with open(kradfile_path, encoding="utf-8") as f:
        krad = json.load(f)["kanji"]

    out = {}
    jouyo_chars = set()
    grade_counts = {}
    for c in chars:
        misc = c.get("misc", {})
        grade = misc.get("grade")
        grade_counts[grade] = grade_counts.get(grade, 0) + 1
        jouyo = grade in (1, 2, 3, 4, 5, 6, 8)
        if jouyo:
            jouyo_chars.add(c["literal"])

        on, kun = [], []
        for group in c.get("readingMeaning", {}).get("groups", []):
            for r in group.get("readings", []):
                if r["type"] == "ja_on":
                    on.append(r["value"])
                elif r["type"] == "ja_kun":
                    kun.append(r["value"])

        meanings = []
        for group in c.get("readingMeaning", {}).get("groups", []):
            for m in group.get("meanings", []):
                if m.get("lang") == "en":
                    meanings.append(m["value"])

        out[c["literal"]] = {
            "strokes": (misc.get("strokeCounts") or [None])[0],
            "grade": grade,
            "freq": misc.get("frequency"),
            "jlpt_old": misc.get("jlptLevel"),
            "meanings": meanings,
            "readings_on": on,
            "readings_kun": kun,
            "radicals": krad.get(c["literal"]) or krad.get(KRAD_VARIANT.get(c["literal"]), []),
            "jouyo": jouyo,
        }

    write_buckets("kanji", out, char_bucket)
    print(f"kanji: {len(out)} kanji, {len(jouyo_chars)} jouyo "
          f"(grade counts: {sorted(grade_counts.items(), key=lambda x: (x[0] is None, x[0]))})")
    return jouyo_chars


# --------------------------------------------------------------- radicals --

def build_radicals():
    """Refresh which kanji each radical in data/radicals.json has. The rest of
    that file (names, stroke counts, readings) is fixed and kept as it is."""
    radkfile_path = find_one(SCRATCH, "radkfile-*.json")
    with open(radkfile_path, encoding="utf-8") as f:
        radk = json.load(f)["radicals"]

    path = os.path.join(DATA, "radicals.json")
    with open(path, encoding="utf-8") as f:
        radicals = json.load(f)
    unmatched = 0
    for r in radicals:
        entry = radk.get(r["char"]) or radk.get(r["variant"])
        unmatched += entry is None
        kanji = entry["kanji"] if entry else []
        r["kanji"] = kanji + [k for k, form in KRAD_VARIANT.items() if form in kanji and k not in kanji]

    size = dump(path, radicals)
    print(f"radicals.json: {len(radicals)} entries, {unmatched} unmatched against RADKFILE, {size/1e6:.2f} MB")


# ------------------------------------------------------------- kanjivg --

def build_kanjivg(jouyo_chars):
    src_dir = os.path.join(SCRATCH, "kanjivg", "kanji")
    if not os.path.isdir(src_dir):
        # zip may have extracted one level deeper
        candidates = glob.glob(os.path.join(SCRATCH, "kanjivg", "**", "*.svg"), recursive=True)
        if not candidates:
            raise SystemExit(f"no kanjivg svgs found under {SCRATCH}/kanjivg")
        src_dir = os.path.dirname(candidates[0])

    out_dir = os.path.join(DATA, "kanjivg")
    os.makedirs(out_dir, exist_ok=True)

    found, missing = 0, []
    for ch in jouyo_chars:
        hexname = format(ord(ch), "05x")
        src = os.path.join(src_dir, f"{hexname}.svg")
        if os.path.exists(src):
            with open(src, "rb") as fin, open(os.path.join(out_dir, f"{hexname}.svg"), "wb") as fout:
                fout.write(fin.read())
            found += 1
        else:
            missing.append(ch)

    total_bytes = sum(os.path.getsize(os.path.join(out_dir, f)) for f in os.listdir(out_dir))
    print(f"kanjivg: {found}/{len(jouyo_chars)} jouyo kanji found, {len(missing)} missing, "
          f"{total_bytes/1e6:.1f} MB total")
    if missing:
        print(f"  missing sample: {missing[:20]}")


if __name__ == "__main__":
    os.makedirs(DATA, exist_ok=True)
    build_words()
    jouyo = build_kanji()
    build_radicals()
    build_kanjivg(jouyo)
    stamp_data_version()
