#!/usr/bin/env bash
# Refresh data/ from upstream JMdict/KANJIDIC2/KRADFILE/RADKFILE/KanjiVG.
# See README.md for what each step does and why.
set -euo pipefail

SCRATCH="${1:-/tmp/jed-build}"
SCRATCH="$(realpath -m "$SCRATCH")" # before the cd, so a relative path works
cd "$(dirname "$0")"

python3 download_sources.py "$SCRATCH"
python3 build_data.py "$SCRATCH"
python3 build_sentences.py "$SCRATCH"
python3 build_word_sentences.py "$SCRATCH"
python3 build_furigana.py
python3 _words.py  # rank the words again, now by the new sentences
python3 build_kanji_words.py

echo "Done. Scratch dir left at $SCRATCH -- safe to delete."
