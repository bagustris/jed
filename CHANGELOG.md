# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions were semantic up to 1.1.2 and `YYYY.MM.DD` up to 2026.12.14. Now they are
`YYYY-MM-DD.N`: the release date plus a counter, `.1` for the first release that
day. They are stamped automatically on push to `main` (see
`scripts/bump-version.py`); describe your change under `## [Unreleased]`.

The version shown in Settings → About is read from the latest entry below, so
this file is the single source of truth for the app version.

## [2026-12-30.2]

### Fixed
- Stroke order diagram: 135 more kanji (右, 直, 北, 無) show their components, and
  表, 挿 and 随 are split correctly. No two components of a kanji share a color.
- 剝 and 𠮟 list their radicals and can be found with the radical picker.

## [2026-12-30.1]

### Added
- A search with one to four kanji shows them above the words, with a link to
  their pages (海: かい / うみ · sea, ocean).
- Tap the reading on an entry page to hear the word.
- More inflected forms are recognized: 食べちゃった, 行かなければならない, 食べれる,
  書かされる, 高くありません, 寒くなった, 読みたいです.
- Romaji as typed on a Japanese keyboard (`syasin`, `tukue`, `tyotto`) and with
  long vowel marks (`obāsan`, `ōkii`).
- Words that are both する verbs and な-adjectives (安心) show both conjugations.

### Changed
- Words that are usually written in kana are shown in kana first, with the kanji
  next to it: これ 此れ, コーヒー 珈琲. Not when you search by the kanji.
- Of several words with the same reading or spelling, the most used comes first:
  `sensei` gives 先生 (was 先制), `miru` 見る, 人 ひと, 下手 へた.
- Example words on kanji pages are the most used ones (学: 学校, 大学, 学ぶ), and nearly
  every reading in common use has one.
- Radical picker: the matching kanji and their number are above the radicals and
  stay in view while you scroll.
- Kanji pages say what the grade and old JLPT level mean: 小学2年 grade 2,
  中学以上 secondary school, 人名用 for names, 旧JLPT 4級.

### Fixed
- Punctuation made a search fail: `what?`, 食べた。, 「食べる」.
- Radicals that were dead buttons (氵, 亻, 扌, 艹, 忄) work, and kanji pages list them
  instead of a kanji containing them (海 had 汁).
- A tap on a radical of a kanji page starts a new selection.
- New results appeared off screen when the page was scrolled down.
- An update that fails halfway can no longer break the installed app offline, and
  words looked up before an update stay available offline after it.
- With site data blocked in the browser the app didn't start. When a word or tag
  can't be saved, it says so.
- Notepad looked empty after removing the last use of the tag it was filtered by.
- Enter that accepts a Japanese input conversion no longer saves the unfinished
  tag, and the field is ready for the next tag.
- 々 was a link to an empty kanji page.

## [2026-12-24.1]

### Added
- Stroke order diagram: each component of the kanji has its own color, with a
  legend that links to the components' own pages, and a dot moves along each
  stroke as it is drawn.

## [2026-12-23.2]

### Changed
- Entry page: only the main spelling is shown large. Other forms are listed on a
  small line of their own, clearly separated.

## [2026-12-23.1]

### Added
- **Check for updates** button in Settings: looks for a new release, installs it
  and reloads.
- Search by inflected form: 食べました, `tabemashita` or 行けなかった find 食べる / 行く,
  勉強する finds 勉強, and the result says which form it is.
- English search with several words (`ice cream`, `look for`).
- The search text is part of the URL, so reloading keeps it and it can be shared.
- Radicals that can't be combined with the current selection are greyed out.
- `/` jumps to the search box, Escape closes Settings.
- Usage notes on entries are spelled out ("usually written in kana", not "uk").

### Changed
- Much faster: the dictionary data is split into small files. Searching "dog"
  downloads about 0.03 MB instead of 6.4 MB, and opening a word no longer loads a
  2.8 MB sentence file.
- Downloaded dictionary data is kept across app updates and no longer re-fetched
  on every use.
- English results put the most direct translation first (water: 水, not 井戸).
- A new release no longer reloads the page while it is in use.
- Release versions are now `YYYY-MM-DD.N`.

### Fixed
- Katakana words couldn't be found by romaji or hiragana (`terebi`, `koohii`), and
  romaji such as `fa`, `ti`, `she` was converted to "null".
- Words sharing a spelling: only one of them was found by kanji (今日, 上手).
- Words couldn't be found by a secondary reading starting with another kana
  (みょうにち for 明日).
- English results were missing when the word was also a Japanese reading (`sun`,
  `hate`), and searching `constructor` could fail.
- `tsuzuku`, `matcha`, `shimbun` and other Hepburn spellings.
- Conjugation: ある (was あいます), 問う, くれる, 愛する, かっこいい; する nouns such as 勉強
  had no table at all.
- Clearing the search box during a search no longer brings results back; opening
  two words quickly no longer shows the wrong one.
- Pages open at the top, and going back returns to the previous scroll position.
- Opening an entry no longer fails when browser storage is full.
- Spellings that JMdict lists for searching only are no longer displayed.

## [2026.12.14]

### Fixed
- Updating this app no longer deletes the offline caches of other apps on the same
  site; only this app's old caches are removed.

## [2026.09.07]

### Fixed
- Settings dialog: scrolling it on a phone no longer reloads the page. The
  overlay is now its own scroll container (`overflow-y: auto` +
  `overscroll-behavior: contain`), so a swipe over the settings panel stops
  at the dialog instead of chaining to the document and triggering Android
  Chrome's pull-to-refresh; `overscroll-behavior-y: contain` on the page
  itself suppresses the same gesture on every other screen. The panel is
  also centred with `margin: auto` rather than flex `align-items: center`,
  so its top is reachable when it is taller than the viewport instead of
  being clipped off screen.

## [2026.08.24] 

### Changed  
- English searchBoth default to True as fallback to Japanese  

### Added 
- Fuzzy typo tolerance with mechanism below.
- levenshtein(a, b, maxDist) — bounded edit distance.
  - fuzzyPrefixDistance(query, text, maxDist) — edit distance from query to the closest-length prefix of text, so a
    partially-typed word isn't penalized for what hasn't been typed yet.
  - fuzzyTolerance(len) — scales tolerance with query length (0 for ≤2 chars, 1 for 3–4, 2 for 5+) to avoid false
    positives on very short queries.
  - rankWordShardResultsFuzzy(shardObj, queryKana, limit) — scans the shard for readings within tolerance, scored by
    distance/commonness.
  - searchJapanese() now falls back to the fuzzy scan only when the exact/prefix search returns nothing, so normal
    searches pay zero extra cost.

## [1.1.2] - 2026-08-24

### Removed
- Japanese and English buttons in the header were removed. The search is now automatically detected from the typed fonts (hiragana or romaji), and the user can override it in Settings. 

### Fixed
- Duplicate results in kanji search (js/search.js, searchJapanese)  
- Misleading placeholder text (index.html)  

## [1.1.1] - 2026-08-21

### Fixed
- Word entry example sentences no longer show sentences about an unrelated
  word that merely shares a kanji character (e.g. 履歴書 "resume" showing a
  sentence about 履く "to wear," or 腕時計 "wristwatch" showing one about 腕
  "arm"). Sentences JMdict itself attaches to a word's own sense are now
  used first (`data/word-sentences.json`, built by the new
  `tools/build_word_sentences.py`), then a literal whole-word search over
  Tatoeba's full sentence corpus (CC BY 2.0 FR, single collective credit —
  see `CREDITS.md`) for compound words JMdict didn't already cover, raising
  coverage of multi-kanji compound words from ~12% to ~16%; the
  kanji-character-level list is used only as a last-resort fallback, and
  only for sentences that literally contain the whole word.
- fetch_tatoeba_file() (and the pre-existing sibling
  fetch_examples_utf() in build_furigana.py) wrote the decompressed cache file
  directly at its final path. An interrupted download (network blip, disk full,
  Ctrl-C) would leave a truncated file there, and the next run would silently
  trust it forever since it only checked os.path.exists(). Fixed both to write
  to a .tmp path and os.replace() into place atomically — a partial file can
  never be mistaken for a complete one now. 
- Hardened the Tatoeba TSV parsing with bounded maxsplit so a stray tab inside
  sentence text can't crash the build with an unpacking error (cheap, no added
  complexity).

### Removed 
- Removed a redundant word in jp substring scan in add_source_b() —
  has_boundary_match() already does its own scan and returns False when the word
  isn't present, so the extra check was pure wasted work on every candidate.
- Extracted the find_one() helper (byte-identical across build_data.py, 
  build_sentences.py, build_word_sentences.py) into a new shared
  tools/_common.py, removing three copies of the same 5-line function.


## [1.1.0] - 2026-08-20

### Added
- Common example sentences per kanji (from EDRDG's JMdict examples data,
  ultimately the Tanaka Corpus), shown on the word entry page directly below
  the conjugation table, with real word-level furigana sourced from the
  corpus's own human-indexed readings (not guessed) — toggleable in Settings.
- Example words containing each kanji in any position (not just as the
  first character, e.g. 給食/外食 as well as 食べる), shown on the kanji
  detail page with furigana rendered above the kanji.
- Setting to show the conjugation table expanded by default, instead of
  collapsed behind "Show conjugations".
- Notepad export as plain text (the spiritual equivalent of original JED's
  Anki-export feature, simplified to need no target app).
- Keyboard accessibility for kanji characters within a word entry — they're
  now focusable and Enter/Space-activatable, not mouse/touch-only.
- Friendly error states on the entry and kanji detail pages when data fails
  to load, instead of hanging on "Loading..." indefinitely.

### Changed
- Conjugation table no longer shows a redundant reading line under each
  conjugated form.

### Fixed
- The "← Back" button on entry/kanji detail views was never wired to
  anything and did nothing.
- The service worker intercepted requests for its own script file, serving
  back a stale cached copy of `sw.js` and defeating its own update
  detection — edits to the app could go unnoticed across reloads.
- Searching a word containing a supplementary-plane kanji (e.g. 𠮟る, a
  real jōyō-2010 word) silently returned zero results: `containsKanji()`
  and shard/index bucket lookups operated on UTF-16 code units instead of
  full Unicode code points.
- A slow, superseded search request could overwrite newer, correct results
  with an error message (missing staleness guard in the search error path).
- The service worker's background cache revalidation could be cut short
  before finishing, and requests for uncached resources while offline threw
  instead of failing gracefully.
- The Notepad view could crash entirely on a saved record missing a `tags`
  field.
- An English-search result cap could be exceeded due to a mis-scoped loop
  `break` that only exited the inner loop instead of the whole scan.
- Removed dead code (an unreachable ternary) and unused markup.

## [1.0.0] - 2026-08-19

### Added
- Initial release: full Japanese-English dictionary search (kana, kanji,
  romaji with live conversion, and English), built from a fresh JMdict/
  KANJIDIC2/KRADFILE/RADKFILE/KanjiVG data pipeline (`tools/`).
- Entry detail view with copy-to-clipboard, notepad star + free-text tags.
- Verb/i-adjective/na-adjective conjugation, derived from JMdict
  part-of-speech tags rather than guessed from the dictionary form's ending.
- Kanji detail view: stroke count, grade, frequency, JLPT level, readings,
  radical composition, and an animated stroke-order diagram (jōyō kanji).
- Multi-select radical picker with kanji-set intersection.
- Notepad (saved entries with tags) and history (recently viewed), both
  `localStorage`-based.
- Romaji-to-kana input conversion and radical reference table, ported from
  the original JED Android APK's bundled lookup tables.
- Installable PWA, offline-capable via service worker, light/dark theme.
