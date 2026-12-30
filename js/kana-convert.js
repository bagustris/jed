// Romaji -> Hiragana converter, driven by data/kana-romaji.json (ported from
// JED's own translation.dat/strict_kana.dat/dakuten.dat/handakuten.dat).
// Works in browser (window.KanaConvert) and Node (require, for tests).
//
// Design: buildTable()/toHiragana() are pure functions of an explicit table
// argument -- no fetch, no module state -- so tests can build a table from
// the real ported JSON via fs.readFileSync and exercise the exact matching
// logic the app uses. `load()`/`convert()` are a thin stateful convenience
// wrapper for the browser (fetches once, caches the built table).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KanaConvert = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Kunrei-shiki spellings, which are also how romaji is typed on a Japanese
  // keyboard. The ported table is Hepburn; it reads tu/du as トウ/ドウ.
  const KEYBOARD = {
    si: 'し', hu: 'ふ', tu: 'つ', zi: 'じ', du: 'づ',
    sya: 'しゃ', syu: 'しゅ', syo: 'しょ', tya: 'ちゃ', tyu: 'ちゅ', tyo: 'ちょ', cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ',
    zya: 'じゃ', zyu: 'じゅ', zyo: 'じょ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ',
  };
  // Whether romaji is spelled that way, ti/di included. Such text is more often
  // an English word ("site", "human", "sin") than Hepburn is.
  function isKeyboardStyle(romaji) {
    return /si|tu|du|[tdz]i|[stzcj]y|(^|[^sc])hu/.test(romaji);
  }

  // ti/di are ティ/ディ in loanwords (pa-ti-) but ち/ぢ on a Japanese keyboard,
  // which only a look at the dictionary can tell. This gives the second reading.
  function keyboardTi(romaji) {
    return romaji.replace(/ti/g, 'chi').replace(/di/g, 'ji');
  }

  function isConsonant(ch) {
    return /[bcdfghjklmpqrstvwxyz]/.test(ch);
  }

  function toHiraganaChars(katakana) {
    return katakana.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
  }

  // Build a { map: Map<romaji,hiragana>, sortedKeys: string[] (longest first) }
  // from the parsed data/kana-romaji.json object.
  function buildTable(data) {
    const map = new Map();
    for (const { romaji, hiragana, katakana } of data.romajiToKana) {
      // Loanword-only syllables (fa, ti, she, va...) have no hiragana column.
      const kana = hiragana || (katakana && toHiraganaChars(katakana));
      if (kana) map.set(romaji, kana);
    }
    if (!map.has('n')) map.set('n', 'ん'); // safety net; present in the ported data anyway
    for (const [alt, canonical] of Object.entries(data.alternateRomaji || {})) {
      const kana = map.get(canonical);
      if (kana) map.set(alt, kana);
    }
    for (const [romaji, kana] of Object.entries(KEYBOARD)) map.set(romaji, kana);
    const sortedKeys = [...map.keys()].sort((a, b) => b.length - a.length);
    return { map, sortedKeys };
  }

  // Greedy longest-match tokenizer over `table`. Plain doubled "n" before a
  // na-row vowel or "y" is NOT a special case -- it's just two adjacent
  // syllables that both happen to start with n (konnichiwa = ko+n+nichi+wa;
  // konnyaku = ko+n+nya+ku), and greedy matching handles it correctly on its
  // own. The one real special case is an explicit apostrophe, which forces a
  // syllable-final ん before a vowel/y that would otherwise combine into the
  // next mora (kon'ya -> こんや, not こんにゃ). A doubled consonant other
  // than n inserts っ (kitte -> きって), as does Hepburn's "tch" (matcha ->
  // まっちゃ); Hepburn's m before b/m/p is ん (shimbun -> しんぶん), and a
  // hyphen after a syllable is a long vowel mark (ko-hi- -> こーひー).
  function toHiragana(input, table) {
    const { map, sortedKeys } = table;
    const s = input.toLowerCase();
    let out = '';
    let i = 0;
    while (i < s.length) {
      const ch = s[i];

      if (ch === 'n' && s[i + 1] === "'") {
        out += 'ん';
        i += 2;
        continue;
      }

      if (ch === 'm' && /[bmp]/.test(s[i + 1] || '')) {
        out += 'ん';
        i += 1;
        continue;
      }

      if (ch === '-' && /[ぁ-ゖ]$/.test(out)) {
        out += 'ー';
        i += 1;
        continue;
      }

      if (isConsonant(ch) && ch !== 'n' && (s[i + 1] === ch || s.startsWith('tch', i))) {
        out += 'っ';
        i += 1;
        continue;
      }

      let matched = false;
      for (const key of sortedKeys) {
        if (key.length <= s.length - i && s.startsWith(key, i)) {
          out += map.get(key);
          i += key.length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        out += s[i]; // mid-typed consonant awaiting its vowel, or already-kana/kanji text
        i += 1;
      }
    }
    return out;
  }

  function toKatakana(hiragana) {
    return hiragana.replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  }

  // --- stateful browser convenience wrapper ---
  let cachedTable = null;

  async function load() {
    if (cachedTable) return cachedTable;
    const res = await fetch('data/kana-romaji.json');
    if (!res.ok) throw new Error(`fetch failed: kana-romaji.json (${res.status})`);
    const data = await res.json();
    cachedTable = buildTable(data);
    return cachedTable;
  }

  return { buildTable, toHiragana, toHiraganaChars, toKatakana, isKeyboardStyle, keyboardTi, load };
});
