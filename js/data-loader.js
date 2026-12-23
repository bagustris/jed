// Fetch-and-cache access to data/. The key functions here (foldKana, the
// *Bucket functions) MUST stay in sync with tools/_common.py -- see
// tools/README.md's "Frontend/build contract".
// Works in browser (window.DataStore) and Node (require, for tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.DataStore = factory(root);
})(typeof self !== 'undefined' ? self : globalThis, function (root) {
  'use strict';

  const CHUNK = 128; // entries per data/entries/ file; same as tools/_words.py

  const SMALL_TO_BASE = {
    'ぁ': 'あ', 'ぃ': 'い', 'ぅ': 'う', 'ぇ': 'え', 'ぉ': 'お',
    'っ': 'つ', 'ゃ': 'や', 'ゅ': 'ゆ', 'ょ': 'よ', 'ゎ': 'わ',
  };
  const SAME_SOUND = { 'を': 'お', 'ぢ': 'じ', 'づ': 'ず' };
  const VOWEL_OF = {};
  for (const row of [
    'あかさたなはまやらわがざだばぱぁゃゎゕ', 'いきしちにひみりぎじぢびぴぃゐ',
    'うくすつぬふむゆるぐずづぶぷぅゅゔ', 'えけせてねへめれげぜでべぺぇゑゖ',
    'おこそとのほもよろをごぞどぼぽぉょ',
  ]) for (const ch of row) VOWEL_OF[ch] = row[0];

  // Collapse spellings that sound the same onto one search key: katakana ->
  // hiragana, ー -> the vowel it lengthens (コーヒー -> こおひい), を/ぢ/づ ->
  // お/じ/ず, and drop ・ and spaces.
  function foldKana(text) {
    let out = '';
    for (let ch of text.normalize('NFKC')) {
      if (ch >= 'ァ' && ch <= 'ヶ') ch = String.fromCharCode(ch.charCodeAt(0) - 0x60);
      if (ch === 'ー' && out) ch = VOWEL_OF[out[out.length - 1]] || ch;
      if (ch === '・' || /\s/.test(ch)) continue;
      out += SAME_SOUND[ch] || ch;
    }
    return out;
  }

  function kanaBucket(text) {
    const first = foldKana(text)[0] || '';
    const ch = SMALL_TO_BASE[first] || first;
    return (ch >= 'ぁ' && ch <= 'ん') ? ch : '_other';
  }

  // codepoint % 256, for anything keyed by a (kanji) character. codePointAt,
  // not charCodeAt: 𠮟 (U+20B9F) must land where Python's ord() puts it.
  function charBucket(ch) {
    return (ch.codePointAt(0) % 256).toString(16).padStart(2, '0');
  }

  function seqBucket(seq) {
    return (Number(seq) % 256).toString(16).padStart(2, '0');
  }

  function englishBucket(token) {
    return token.slice(0, 3).padEnd(4, '_').replace(/[^a-z]/g, '_');
  }

  function kanjivgFilename(char) {
    return char.codePointAt(0).toString(16).padStart(5, '0') + '.svg';
  }

  // --- fetch layer ---

  // Parsed responses, least recently used first, so a long session doesn't
  // accumulate every file it ever touched.
  const MAX_CACHED = 400;
  const cache = new Map();

  function cached(path, load) {
    let promise = cache.get(path);
    if (promise) cache.delete(path);
    else {
      promise = load();
      promise.catch(() => { if (cache.get(path) === promise) cache.delete(path); });
    }
    cache.set(path, promise);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
    return promise;
  }

  // Every data URL carries the data version, so a URL's content never changes
  // and sw.js can serve it from cache without revalidating.
  function dataUrl(path) {
    return root.JED_DATA_VERSION ? `data/${path}?v=${root.JED_DATA_VERSION}` : `data/${path}`;
  }

  // Resolves to null when the file doesn't exist: with bucketed data that is
  // an ordinary answer ("nothing starts with that"), not a failure.
  function fetchData(path, read) {
    return cached(path, async () => {
      const res = await fetch(dataUrl(path));
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`fetch failed: ${path} (${res.status})`);
      return read(res);
    });
  }
  const fetchJSON = (path) => fetchData(path, (res) => res.json());

  // Files that contain gids say which build they belong to. The server only has
  // the latest one, whatever ?v= asks for, so a page left open across a data
  // release would combine its old indexes with new entries and show the wrong
  // words. Fail instead; js/app.js then updates the page.
  function fetchWordFile(path) {
    return fetchData(path, async (res) => {
      const file = await res.json();
      if (root.JED_WORDS_BUILD && file.b !== root.JED_WORDS_BUILD) {
        throw Object.assign(new Error(`${path} belongs to another data release`), { name: 'StaleDataError' });
      }
      return file;
    });
  }

  const kanaIndex = (bucket) => fetchWordFile(`index/kana/${bucket}.json`);
  const kanjiIndex = async (bucket) => (await fetchWordFile(`index/kanji/${bucket}.json`) || { h: {} }).h;
  const englishIndex = (bucket) => fetchWordFile(`index/english/${bucket}.json`);

  const lookup = async (dir, bucket, key) => (await fetchJSON(`${dir}/${bucket}.json`) || {})[key];
  const kanjiInfo = (char) => lookup('kanji', charBucket(char), char);
  const kanjiWords = (char) => lookup('kanji-words', charBucket(char), char);
  const kanjiSentences = (char) => lookup('sentences/kanji', charBucket(char), char);
  const wordSentences = (seq) => lookup('sentences/word', seqBucket(seq), seq);
  const kanjivgSvg = (char) => fetchData(`kanjivg/${kanjivgFilename(char)}`, (res) => res.text());

  // Part of the app shell (precached by sw.js under its plain URL).
  const radicalsData = () => cached('radicals.json', async () => {
    const res = await fetch('data/radicals.json');
    if (!res.ok) throw new Error(`fetch failed: radicals.json (${res.status})`);
    return res.json();
  });

  // The build drops false/empty fields; put them back so callers needn't care.
  function restoreEntry(raw) {
    const form = (f) => ({ t: f.t, c: !!f.c, tg: f.tg || [] });
    return {
      k: raw.k.map(form),
      r: raw.r.map(form),
      s: raw.s.map((s) => ({ pos: s.pos || [], gloss: s.gloss, misc: s.misc || [], field: s.field || [] })),
    };
  }

  // gid (an entry's position in the current build, see tools/_words.py) ->
  // {seq, shard, entry}.
  async function entryByGid(gid) {
    const chunk = Math.floor(gid / CHUNK).toString(16).padStart(3, '0');
    const raw = (await fetchWordFile(`entries/${chunk}.json`) || { e: [] }).e[gid % CHUNK];
    return raw ? { seq: raw.id, shard: kanaBucket(raw.r[0].t), entry: restoreEntry(raw) } : null;
  }

  // Search results already know the gid of what they link to; remembering it
  // saves the index/seq lookup when one is opened.
  const knownGids = new Map();
  const rememberGid = (seq, gid) => { knownGids.set(String(seq), gid); };

  async function entryBySeq(seq) {
    const gid = knownGids.has(seq) ? knownGids.get(seq)
      : (await fetchWordFile(`index/seq/${seqBucket(seq)}.json`) || { s: {} }).s[seq];
    return gid === undefined ? null : entryByGid(gid);
  }

  return {
    CHUNK, foldKana, kanaBucket, charBucket, seqBucket, englishBucket, kanjivgFilename,
    kanaIndex, kanjiIndex, englishIndex, entryByGid, entryBySeq, rememberGid,
    kanjiInfo, kanjiWords, kanjiSentences, wordSentences, kanjivgSvg, radicalsData,
  };
});
