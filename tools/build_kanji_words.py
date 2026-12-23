#!/usr/bin/env python3
"""Build data/kanji-words/: for each kanji character, a short list of
common words containing that character (any position, not just as the
first character -- unlike data/index/kanji/*.json, which is a lookup index
keyed by exact headword and only useful for locating a word you already
know, not for "what vocabulary uses this kanji").

Pure local computation over the already-built data/entries/ --
no network access, no upstream download.

Usage:
  python3 build_kanji_words.py
"""
from _common import char_bucket, read_buckets, stamp_data_version, write_buckets
from _words import iter_words, preview

KANJI_RE_START, KANJI_RE_END = 0x4E00, 0x9FFF  # CJK Unified Ideographs; 々 handled separately
ITERATION_MARK = "々"


def is_kanji(ch):
    return KANJI_RE_START <= ord(ch) <= KANJI_RE_END or ch == ITERATION_MARK


def main():
    by_kanji = {}  # char -> list of candidate dicts
    seen_per_kanji = {}  # char -> set of kanji-text already added (dedupe)

    total_entries = 0
    for seq, shard, entry in iter_words():
        total_entries += 1
        _, text, reading, _, _, common = preview(seq, entry)
        if not text:
            continue
        for ch in {c for c in text if is_kanji(c)}:
            seen = seen_per_kanji.setdefault(ch, set())
            if text in seen:
                continue
            seen.add(text)
            by_kanji.setdefault(ch, []).append({
                "k": text, "r": reading, "g": entry["s"][0]["gloss"][0], "seq": seq, "shard": shard,
                "c": common, "len": len(text),
            })

    out = {}
    for ch, candidates in by_kanji.items():
        candidates.sort(key=lambda c: (not c["c"], c["len"]))
        top = [{"k": c["k"], "r": c["r"], "g": c["g"], "seq": c["seq"], "shard": c["shard"]} for c in candidates[:8]]
        out[ch] = top

    write_buckets("kanji-words", out, char_bucket)
    with_full = sum(1 for v in out.values() if len(v) >= 8)
    print(f"kanji-words: {len(out)} kanji covered, {with_full} have the full 8 words, "
          f"from {total_entries} word entries scanned")

    jouyo = [ch for ch, info in read_buckets("kanji").items() if info.get("jouyo")]
    jouyo_covered = sum(1 for ch in jouyo if ch in out)
    print(f"jouyo coverage: {jouyo_covered}/{len(jouyo)} ({100 * jouyo_covered / len(jouyo):.1f}%)")
    stamp_data_version()


if __name__ == "__main__":
    main()
