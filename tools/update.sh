#!/usr/bin/env bash
# Refresh data/ from upstream JMdict/KANJIDIC2/KRADFILE/RADKFILE/KanjiVG.
# See README.md for what each step does and why.
set -euo pipefail

SCRATCH="${1:-/tmp/jed-build}"
SCRATCH="$(realpath -m "$SCRATCH")" # before the cd, so a relative path works
cd "$(dirname "$0")"

# build_data.py needs these halfway through. Stop now rather than leave data/
# half rebuilt.
APK=/tmp/jed/extracted/com/umibouzu/japanese
for f in radicals/radicals.dat kana/{strict_kana,dakuten,handakuten,translation}.dat; do
  if [ ! -f "$APK/$f" ]; then
    echo "missing $APK/$f -- see README.md about the APK tables" >&2
    exit 1
  fi
done

python3 download_sources.py "$SCRATCH"
python3 build_data.py "$SCRATCH"
python3 build_sentences.py "$SCRATCH"
python3 build_word_sentences.py "$SCRATCH"
python3 build_furigana.py
python3 build_kanji_words.py

echo "Done. Scratch dir left at $SCRATCH -- safe to delete."
