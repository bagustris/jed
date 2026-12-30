#!/usr/bin/env python3
"""Build data/kanji-words/: for each kanji character, a short list of
common words containing that character (any position, not just as the
first character -- unlike data/index/kanji/*.json, which is a lookup index
keyed by exact headword and only useful for locating a word you already
know, not for "what vocabulary uses this kanji").

The most used words come first, judged by the example sentences. Words whose
other kanji are taught much later than this one count for less. Every reading that
is in common use gets at least one word, and the kanji on its own is listed if it
is one.

Pure local computation over the already-built data/entries/, data/kanji/ and
data/sentences/ -- no network access, no upstream download.

Usage:
  python3 build_kanji_words.py
"""
import re

from _common import char_bucket, fold_kana, read_buckets, stamp_data_version, write_buckets
from _words import AFFIXES, iter_words, kana_first, preview, usage_counter

KANJI_RE_START, KANJI_RE_END = 0x4E00, 0x9FFF  # CJK Unified Ideographs; 々 handled separately
ITERATION_MARK = "々"

WORDS_PER_KANJI = 8
OUT_OF_SCHOOL = 10   # grade assumed for kanji that have none
GRADE_MARGIN = 2     # a word may use kanji taught this many years later
MIN_READING_USE = 4  # sentences a word needs to earn its reading a place
MIN_OWN_USE = 1      # and the kanji on its own (数, but not 難)

VOICED = str.maketrans("かきくけこさしすせそたちつてとはひふへほ", "がぎぐげござじずぜぞだぢづでどばびぶべぼ")
HALF_VOICED = str.maketrans("はひふへほ", "ぱぴぷぺぽ")


def is_kanji(ch):
    return KANJI_RE_START <= ord(ch) <= KANJI_RE_END or ch == ITERATION_MARK


def readings_of(info):
    """A kanji's readings as [(folded kana, okurigana)]; on'yomi have none."""
    out = [(on, "") for on in info["readings_on"]]
    for kun in info["readings_kun"]:
        stem, _, okurigana = kun.strip("-").partition(".")
        out.append((stem, okurigana))
    return list(dict.fromkeys((fold_kana(stem), okurigana) for stem, okurigana in out if stem))


def has_reading(word, ch, stem, okurigana):
    """Whether `ch` is probably read `stem` in the word: that is what the word's
    reading starts or ends with, in its plain, voiced or doubled form."""
    text, reading = word["k"], fold_kana(word["r"])
    if okurigana and ch + okurigana not in text:
        return False
    forms = {stem, stem[0].translate(VOICED) + stem[1:], stem[0].translate(HALF_VOICED) + stem[1:]}
    if len(stem) > 1:
        forms |= {form[:-1] + "っ" for form in forms}
    forms = tuple(fold_kana(form + okurigana) for form in forms)
    return (text.startswith(ch) and reading.startswith(forms)) or (text.endswith(ch + okurigana) and reading.endswith(forms))


def pick(candidates, ch, readings):
    """The words to show, best first."""
    ranked = sorted(candidates, key=lambda w: w["rank"])
    chosen = ranked[:WORDS_PER_KANJI]
    good = [w for w in ranked if w["good"]]
    wanted = [[w for w in good if (w["use"] >= MIN_READING_USE or w["k"] == ch) and has_reading(w, ch, *reading)]
              for reading in readings]
    wanted.append([w for w in good if w["k"] == ch and w["use"] >= MIN_OWN_USE])
    for fits in wanted:
        if not fits or any(w in chosen for w in fits):
            continue
        # Make room by dropping the last word whose readings all occur elsewhere.
        for w in reversed(chosen):
            others = [o for o in chosen if o is not w] + [fits[0]]
            mine = [r for r in readings if has_reading(w, ch, *r)]
            if all(any(has_reading(o, ch, *r) for o in others) for r in mine):
                chosen = others
                break
    return sorted(chosen, key=lambda w: w["rank"])


def main():
    kanji = read_buckets("kanji")
    entries = [(seq, shard, entry) for seq, shard, entry in iter_words()]
    usage = usage_counter([(seq, entry) for seq, _shard, entry in entries])

    def grade(ch):
        return kanji.get(ch, {}).get("grade") or OUT_OF_SCHOOL

    by_kanji = {}  # char -> {spelling: candidate}
    for seq, shard, entry in entries:
        _, text, reading, _, _, common = preview(seq, entry)[:6]
        if not text:
            continue
        # Poor examples: affixes, numbers, and words nobody writes this way.
        # They only fill up a list that would otherwise be short.
        poor = (AFFIXES >= set(entry["s"][0].get("pos", [])) or bool(re.search(r"\d", text)) or kana_first(entry))
        use = usage(seq, entry, text)
        for ch in dict.fromkeys(c for c in text if is_kanji(c)):
            harder = max((grade(c) for c in text if is_kanji(c) and c != ch), default=0) > grade(ch) + GRADE_MARGIN
            word = {
                "k": text, "r": reading, "g": entry["s"][0]["gloss"][0], "seq": seq, "shard": shard, "use": use,
                "good": common and not poor,
                "rank": (not common, poor, -(use * 0.2 if harder else use), len(text), reading, int(seq)),
            }
            # Of several words with the same spelling, only the best.
            words = by_kanji.setdefault(ch, {})
            if text not in words or word["rank"] < words[text]["rank"]:
                words[text] = word

    out = {}
    for ch, words in by_kanji.items():
        readings = readings_of(kanji[ch]) if ch in kanji else []
        out[ch] = [{key: w[key] for key in ("k", "r", "g", "seq", "shard")}
                   for w in pick(words.values(), ch, readings)]

    write_buckets("kanji-words", out, char_bucket)
    with_full = sum(1 for v in out.values() if len(v) >= WORDS_PER_KANJI)
    print(f"kanji-words: {len(out)} kanji covered, {with_full} have the full {WORDS_PER_KANJI} words, "
          f"from {len(entries)} word entries scanned")

    jouyo = [ch for ch, info in kanji.items() if info.get("jouyo")]
    jouyo_covered = sum(1 for ch in jouyo if ch in out)
    print(f"jouyo coverage: {jouyo_covered}/{len(jouyo)} ({100 * jouyo_covered / len(jouyo):.1f}%)")
    stamp_data_version()


if __name__ == "__main__":
    main()
