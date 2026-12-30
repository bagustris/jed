// Search: query parsing, matching and ranking over the compact indexes in
// data/index/ (see tools/_words.py for their layout). Matching works on gids
// and scores only; the few entries that make it into the result list are
// loaded at the end.
// Works in browser (window.Search) and Node (require, for tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./data-loader.js'), require('./deinflect.js'), require('./kana-convert.js'));
  } else root.Search = factory(root.DataStore, root.Deinflector, root.KanaConvert);
})(typeof self !== 'undefined' ? self : this, function (DataStore, Deinflector, KanaConvert) {
  'use strict';

  const LIMIT = 40; // results shown; PREVIEWS in tools/_words.py matches it
  const COMMON = 1, PRIMARY = 2, USAGE_SHIFT = 2; // flag bits in data/index/kana/, see tools/_words.py

  // Given up first when no gloss contains all the words typed.
  const STOPWORDS = new Set(['to', 'the', 'an', 'of', 'and', 'in', 'for', 'with', "one's"]);

  // Not Object.hasOwn: Safari only has it since 15.4.
  const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

  // ------------------------------- ranking -------------------------------
  // One scale for every path, so merged results sort sensibly. Roughly: the
  // word itself > what the inflected form comes from > glosses consisting of
  // the query > glosses containing it > longer words starting with it.
  const SCORE = {
    exact: 100, inflected: 92, wholeGloss: 96, inGloss: 38, prefix: 35, glossPrefix: 12,
    common: 10, primary: 3, phrase: 40, perKana: -0.5, perRank: -0.2,
    perUsage: 0.19, // usage levels go up to 15; together they weigh less than `primary`
    literal: 120, // with the punctuation as typed: 100% comes before 100
    doubtful: -20, // keyboard-style romaji that is also a common English word
  };

  // What an entry gets for being common and much used: from its flags in a kana
  // index, or from its ref (gid * 2 + common) and place in a best-first list.
  const flagBonus = (flags) => (flags & COMMON ? SCORE.common : 0) + (flags >> USAGE_SHIFT) * SCORE.perUsage;
  const refBonus = (ref, rank) => (ref & 1 ? SCORE.common : 0) + rank * SCORE.perRank;

  // tools/_words.py's kana_score() must agree.
  function scoreReading(reading, query, flags, allowExact) {
    const exact = allowExact && reading === query;
    return (exact ? SCORE.exact + (flags & PRIMARY ? SCORE.primary : 0) : SCORE.prefix)
      + flagBonus(flags) + reading.length * SCORE.perKana;
  }

  // Collects hits, keeping the best-scoring reason each entry was found.
  function hitList() {
    const hits = new Map();
    return {
      add(gid, score, source, extra) {
        const seen = hits.get(gid);
        const sources = seen ? new Set([...seen.sources, source]) : new Set([source]);
        hits.set(gid, !seen || score > seen.score ? { ...extra, gid, score, sources } : { ...seen, sources });
      },
      top: (n) => [...hits.values()].sort((a, b) => b.score - a.score || a.gid - b.gid).slice(0, n),
    };
  }

  // ---------------------------- query parsing -----------------------------

  const KANA_ONLY = /^[ぁ-ゖァ-ヶー・\s]+$/;
  const LATIN_ONLY = /^(?=.*\p{Script=Latin})[\p{Script=Latin}\p{M}\d\s'.,&/+-]+$/u;

  // Punctuation around text, as copied from a page: 「食べた。」, "what?". A final
  // hyphen stays, it is a typed long vowel mark (ko-hi-).
  const AROUND = /^[\p{P}\p{S}]+|(?:[^\P{P}-]|\p{S})+$/gu;

  // What to look up for the typed text:
  //   { kana, others, partial, broken }  search readings; others: further ones
  //                                      the same romaji can stand for
  //   { headword }               search spellings (anything with kanji in it)
  //   { english }                search glosses, for Latin letters
  //   { literal }                a spelling with punctuation around it (C++)
  //   { katakana }               a reading as typed, if that was in katakana
  // Latin input is ambiguous between romaji and English, so it can give both.
  // `table` (js/kana-convert.js) is omitted when romaji input is switched off.
  function parseQuery(raw, table) {
    const text = raw.normalize('NFKC').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ');
    if (!text) return {};
    const inner = text.replace(AROUND, '').trim() || text;
    const query = parseText(inner, table);
    if (inner !== text) query.literal = text.replace(/\s/g, '');
    return query;
  }

  function parseText(text, table) {
    const latin = text.replace(/[^\p{L}\p{M}\p{N}'.,&/+-]+/gu, ' '); // "eat (food)"
    if (LATIN_ONLY.test(latin)) {
      const query = { english: latin.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase() };
      if (!table) return query;
      const [first, ...others] = romajiVariants(latin).map((romaji) => {
        const converted = KanaConvert.toHiragana(romaji, table);
        return { converted, typed: converted.replace(/[a-z'-]+$/, '') }; // without a syllable still being typed
      });
      const { converted, typed } = first;
      if (!typed || typed === 'っ' || !KANA_ONLY.test(typed[0])) return query;
      // Latin letters left in the middle, e.g. "gaksei" -> がkせい: either a
      // typo, which only the fuzzy search can fix, or an English word.
      if (!KANA_ONLY.test(typed)) return { ...query, kana: converted, broken: true };
      return {
        ...query, kana: typed, partial: typed !== converted,
        ...(others.length && { others: others.map((o) => o.typed) }),
        ...(KanaConvert.isKeyboardStyle(query.english) && { doubtful: true }),
      };
    }
    // An IME shows 食b / たb while the next syllable is being composed.
    const typed = text.replace(/\s/g, '').replace(/(\P{Script=Latin})[a-z]+$/u, '$1'); // no lookbehind: Safari < 16.4
    if (KANA_ONLY.test(typed)) return { kana: KanaConvert.toHiraganaChars(typed), ...(/[ァ-ヶ]/.test(typed) && { katakana: typed }) };
    return { headword: typed };
  }

  // Plain romaji for everything the text can mean, most likely first. A macron
  // doubles its vowel, but ō is おう or おお (kyō, ōkii): try both, for up to
  // three of them. The other ambiguity is ti/di, see keyboardTi().
  function romajiVariants(text) {
    const LONG_O = /o[\u0302\u0304]/g;
    const marked = text.normalize('NFD').toLowerCase().replace(/\s/g, '').replace(/([aiue])[\u0302\u0304]/g, '$1$1');
    const count = Math.min(3, (marked.match(LONG_O) || []).length);
    const variants = Array.from({ length: 2 ** count }, (_, choice) => {
      let i = 0;
      return marked.replace(LONG_O, () => ((choice >> i++) & 1 ? 'oo' : 'ou')).replace(/\p{M}/gu, '');
    });
    return [...new Set([...variants, ...variants.map(KanaConvert.keyboardTi)])];
  }

  // -------------------------- Japanese matching ---------------------------

  // idx: a data/index/kana/ file. Adds every reading starting with `query`.
  function matchReadings(idx, query, allowExact, hits, extra) {
    for (let i = 0; i < idx.r.length; i++) {
      if (!idx.r[i].startsWith(query)) continue;
      const via = idx.f[i] & PRIMARY ? null : idx.r[i];
      hits.add(idx.g[i], scoreReading(idx.r[i], query, idx.f[i], allowExact), 'ja', { ...extra, via });
    }
  }

  // idx: a data/index/kanji/ file, {headword: [ref, ...best first]}.
  function matchHeadwords(idx, query, hits) {
    for (const headword of Object.keys(idx)) {
      if (!headword.startsWith(query)) continue;
      const base = (headword === query ? SCORE.exact : SCORE.prefix) + headword.length * SCORE.perKana;
      idx[headword].forEach((ref, rank) => hits.add(ref >> 1, base + refBonus(ref, rank), 'ja'));
    }
  }

  // Dictionary entries spelled or read exactly like `word`: [{ gid, bonus }].
  async function exactEntries(word) {
    if (!KANA_ONLY.test(word)) {
      const idx = await DataStore.kanjiIndex(DataStore.charBucket(word));
      return (hasOwn(idx, word) ? idx[word] : []).map((ref, rank) => ({ gid: ref >> 1, bonus: refBonus(ref, rank) }));
    }
    const idx = await DataStore.kanaIndex(DataStore.kanaBucket(word));
    const folded = DataStore.foldKana(word);
    const found = [];
    if (idx) idx.r.forEach((r, i) => { if (r === folded) found.push({ gid: idx.g[i], bonus: flagBonus(idx.f[i]) }); });
    return found;
  }

  async function matchInflected(word, hits, extra) {
    if ([...word].length < 2) return;
    // Group by dictionary form: several rules can lead to the same one.
    const byWord = new Map();
    for (const c of Deinflector.deinflect(word)) {
      if (!byWord.has(c.word)) byWord.set(c.word, []);
      byWord.get(c.word).push(c);
    }
    await Promise.all([...byWord].map(async ([dictForm, rules]) => {
      for (const { gid, bonus } of await exactEntries(dictForm)) {
        const found = await DataStore.entryByGid(gid);
        const pos = new Set(found ? found.entry.s.flatMap((s) => s.pos) : []);
        const rule = rules.find((r) => pos.has(r.pos));
        if (!rule) continue;
        const score = SCORE.inflected + bonus + dictForm.length * SCORE.perKana;
        hits.add(gid, score, 'ja', { ...extra, inflection: rule.label });
      }
    }));
  }

  // Edit distance from `query` to the closest prefix of `text`, so a word
  // isn't penalized for the part that hasn't been typed yet ("がくせ" vs
  // "がくせい" is 0). A leftover romaji letter is known to be wrong, so
  // replacing it costs only half: がkせい is closer to がくせい than to がせい.
  // Returns maxDist + 1 for anything further away.
  function fuzzyPrefixDistance(query, text, maxDist) {
    const target = text.slice(0, query.length + maxDist);
    let row = Array.from({ length: target.length + 1 }, (_, j) => j);
    for (let i = 1; i <= query.length; i++) {
      const next = [i];
      let best = i;
      const replaceCost = /[a-z]/.test(query[i - 1]) ? 0.5 : 1;
      for (let j = 1; j <= target.length; j++) {
        next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (query[i - 1] === target[j - 1] ? 0 : replaceCost));
        if (next[j] < best) best = next[j];
      }
      if (best > maxDist) return maxDist + 1;
      row = next;
    }
    return Math.min(maxDist + 1, ...row);
  }

  // How many wrong/missing/extra kana to tolerate. Short queries get none:
  // nearly everything is one edit away from them.
  function fuzzyTolerance(length) {
    return length <= 2 ? 0 : length <= 4 ? 1 : 2;
  }

  // Last resort for typos ("gaksei", "shogakko"). Can't fix the first kana,
  // since that chose which index file to look in.
  function matchFuzzy(idx, query, hits) {
    const maxDist = fuzzyTolerance(query.length);
    if (!maxDist) return;
    for (let i = 0; i < idx.r.length; i++) {
      const distance = fuzzyPrefixDistance(query, idx.r[i], maxDist);
      if (distance > maxDist) continue;
      const score = -20 * distance + flagBonus(idx.f[i]) + idx.r[i].length * SCORE.perKana;
      hits.add(idx.g[i], score, 'ja', { fuzzy: true, via: idx.f[i] & PRIMARY ? null : idx.r[i] });
    }
  }

  // --------------------------- English matching ---------------------------

  function glossTokens(text) {
    return (text.match(/[a-z][a-z'-]*/g) || []).filter((t) => t.length > 1);
  }

  // The postings [wholeGlossCount, ref, ref, ...] (best answer first) of a
  // token in a data/index/english/ file.
  function postings(idx, token) {
    return idx && hasOwn(idx.t, token) ? idx.t[token] : [0];
  }

  function matchToken(idx, token, hits) {
    const [whole, ...refs] = postings(idx, token);
    refs.slice(0, LIMIT).forEach((ref, rank) => {
      const base = rank < whole ? SCORE.wholeGloss : SCORE.inGloss;
      hits.add(ref >> 1, base + refBonus(ref, rank), 'en');
    });
    // Shorter tokens don't share a file with the words they're a prefix of.
    if (!idx || token.length < 3 || refs.length >= LIMIT) return refs.length;
    let room = LIMIT - refs.length;
    for (const longer of Object.keys(idx.t)) {
      if (longer === token || !longer.startsWith(token)) continue;
      for (const ref of postings(idx, longer).slice(1, 1 + room)) {
        hits.add(ref >> 1, SCORE.glossPrefix + refBonus(ref, LIMIT - room), 'en');
        room--;
      }
      if (room <= 0) break;
    }
    return refs.length;
  }

  // Refs of the entries whose glosses contain every token, best first. The
  // last token may still be incomplete ("ice crea").
  function intersectPostings(indexes, tokens) {
    const ranks = tokens.map((token, i) => {
      const idx = indexes[i];
      const refs = postings(idx, token).slice(1);
      if (idx && token.length > 2 && i === tokens.length - 1) {
        for (const longer of Object.keys(idx.t)) {
          if (longer !== token && longer.startsWith(token)) refs.push(...idx.t[longer].slice(1));
        }
      }
      const rank = new Map();
      refs.forEach((ref, r) => { if (!rank.has(ref)) rank.set(ref, r); });
      return rank;
    });
    const [smallest, ...others] = [...ranks].sort((a, b) => a.size - b.size);
    return [...smallest.keys()]
      .filter((ref) => others.every((rank) => rank.has(ref)))
      .map((ref) => ({ ref, order: ranks.reduce((sum, rank) => sum + rank.get(ref), 0) }))
      .sort((a, b) => (b.ref & 1) - (a.ref & 1) || a.order - b.order)
      .map(({ ref }) => ref);
  }

  // For comparing a typed phrase with a gloss: "To look for" = "look for",
  // "part-time job" = "part time job".
  function normalizePhrase(text) {
    return text.toLowerCase().replace(/-/g, ' ').replace(/^(to|an?|the) /, '');
  }

  // Returns how many entries matched every word exactly (prefix matches, which
  // may be a coincidence, don't count) and the previews that came along.
  // `phrase` is set when word order matters for ranking the results, `isWord`
  // when a common Japanese word translates to exactly the one word typed.
  async function matchEnglish(typed, hits) {
    // "x ray", "t shirt": the letter alone isn't indexed, "x-ray" is.
    const text = typed.replace(/(^| )([b-hj-z]) (?=[a-z])/g, '$1$2-').replace(/^(to|an?|the) (?=.)/, '');
    const load = (tokens) => Promise.all(tokens.map((t) => DataStore.englishIndex(DataStore.englishBucket(t))));
    const unique = (tokens) => [...new Set(tokens)];

    let tokens = unique(glossTokens(text));
    if (!tokens.length) return { matched: 0, previews: {} };
    let indexes = await load(tokens);
    // A hyphenation the dictionary doesn't use: try the words separately.
    if (tokens.some((t, i) => t.includes('-') && postings(indexes[i], t).length === 1)) {
      tokens = unique(glossTokens(text.replace(/-/g, ' ')));
      if (!tokens.length) return { matched: 0, previews: {} };
      indexes = await load(tokens);
    }
    const previews = Object.assign({}, ...indexes.map((idx) => idx && idx.p));
    if (tokens.length === 1) {
      const [whole, best] = postings(indexes[0], tokens[0]);
      return { matched: matchToken(indexes[0], tokens[0], hits), previews, isWord: whole > 0 && !!(best & 1) };
    }

    let refs = intersectPostings(indexes, tokens);
    if (!refs.length) {
      const content = tokens.map((t, i) => [t, indexes[i]]).filter(([t]) => !STOPWORDS.has(t));
      if (content.length && content.length < tokens.length) {
        refs = intersectPostings(content.map(([, idx]) => idx), content.map(([t]) => t));
      }
    }
    refs = refs.slice(0, LIMIT);
    refs.forEach((ref, rank) => {
      hits.add(ref >> 1, SCORE.inGloss + refBonus(ref, rank), 'en');
    });
    return { matched: refs.length, previews, phrase: normalizePhrase(text) };
  }

  // -------------------------------- results -------------------------------

  // Same fields and rules as preview() in tools/_words.py.
  function previewOf({ seq, shard, entry }) {
    const kanji = displayForms(entry.k)[0];
    return {
      seq, shard, kanji: kanji ? kanji.t : null, reading: entry.r[0].t, gloss: entry.s[0].gloss.join('; '),
      pos: entry.s[0].pos[0] || null, common: [...entry.k, ...entry.r].some((f) => f.c),
      kanaFirst: !!kanji && entry.s[0].misc.includes('uk'), // usually written in kana: これ, not 此れ
    };
  }

  // Forms worth showing: JMdict's search-only ones exist to be found.
  function displayForms(forms) {
    return forms.filter((f) => !f.tg.includes('sK') && !f.tg.includes('sk'));
  }

  async function resolve(hit, previews) {
    const { gid, score, fuzzy, inflection, via } = hit;
    let result;
    let matchedReading = null;
    if (hasOwn(previews, gid)) {
      const [seq, kanji, reading, gloss, pos, common, kanaFirst] = previews[gid];
      result = {
        seq, shard: DataStore.kanaBucket(reading), kanji: kanji || null, reading, gloss, pos: pos || null,
        common: !!common, kanaFirst: !!kanaFirst,
      };
    } else {
      const found = await DataStore.entryByGid(gid);
      if (!found) return null;
      result = previewOf(found);
      const other = via && found.entry.r.find((r) => DataStore.foldKana(r.t) === via);
      if (other) matchedReading = other.t;
    }
    DataStore.rememberGid(result.seq, gid);
    return {
      ...result, score, fuzzy: !!fuzzy, inflection: inflection || null, matchedReading,
      englishOnly: !hit.sources.has('ja'),
    };
  }

  // opts: { romaji: convert Latin letters to kana, english: also search
  // glosses for Latin letters }.
  // -> { results, kana: what romaji was read as, correction: closest reading
  //      when only a fuzzy match was found, incomplete: part of the data
  //      couldn't be loaded, so there may be more }
  async function search(raw, opts) {
    const table = opts.romaji ? await KanaConvert.load() : null;
    const query = parseQuery(raw, table);
    const japanese = hitList();
    const english = hitList();
    const previews = {};
    const folded = query.kana && DataStore.foldKana(query.kana);

    const searchReading = async (kana) => {
      const reading = DataStore.foldKana(kana);
      const idx = await DataStore.kanaIndex(DataStore.kanaBucket(reading));
      if (!idx || query.broken) return idx;
      matchReadings(idx, reading, !query.partial, japanese, { kana });
      if (!query.partial) await matchInflected(kana, japanese, { kana });
      // A one-kana query matches all over the dictionary; its results come with the index.
      if (reading.length === 1) Object.assign(previews, idx.p);
      return idx;
    };
    const searchReadings = async () => {
      if (!folded) return null;
      const [idx] = await Promise.all([query.kana, ...(query.others || [])].map(searchReading));
      return idx;
    };
    const searchHeadwords = async () => {
      if (query.headword) {
        const idx = await DataStore.kanjiIndex(DataStore.charBucket(query.headword));
        matchHeadwords(idx, query.headword, japanese);
        await matchInflected(query.headword, japanese);
      }
      if (query.literal) {
        for (const { gid, bonus } of await exactEntries(query.literal)) japanese.add(gid, SCORE.literal + bonus, 'ja');
      }
    };
    // Offline, one side may be available and the other not: show what there is.
    let failure = null;
    const attempt = (promise, fallback) => promise.catch((e) => {
      if (e.name === 'StaleDataError') throw e;
      failure = e;
      return fallback;
    });
    const nothing = { matched: 0, previews: {} };
    const [kanaIdx, , en] = await Promise.all([
      attempt(searchReadings(), null),
      attempt(searchHeadwords(), null),
      query.english && opts.english ? attempt(matchEnglish(query.english, english), nothing) : nothing,
    ]);

    // "dog" is not an unfinished ど...: when the letters don't fully convert
    // but are an English word, it's an English word.
    const isEnglish = en.matched && (query.partial || query.broken);
    const all = hitList();
    const merge = (hits, source, penalty) => { for (const h of hits) all.add(h.gid, h.score + penalty, source, h); };
    if (!isEnglish) merge(japanese.top(LIMIT), 'ja', query.doubtful && en.isWord ? SCORE.doubtful : 0);
    merge(english.top(LIMIT), 'en', 0);

    let hits = all.top(LIMIT);
    if (!hits.length && kanaIdx) {
      matchFuzzy(kanaIdx, folded, all);
      hits = all.top(20);
    }

    Object.assign(previews, en.previews);
    const results = (await Promise.all(hits.map((h) => attempt(resolve(h, previews), null)))).filter(Boolean);
    if (failure && !results.length) throw failure;
    if (en.phrase) {
      const phrase = ` ${en.phrase} `;
      for (const r of results) {
        const glosses = r.gloss.split('; ').map((g) => ` ${normalizePhrase(g)} `);
        if (glosses.includes(phrase)) r.score += SCORE.phrase * 1.5;
        else if (glosses.some((g) => g.includes(phrase))) r.score += SCORE.phrase;
      }
      results.sort((a, b) => b.score - a.score);
    }
    // Typed in katakana or with a long vowel mark: then a word written like that
    // is meant, クラス and not 暮らす, シール (shi-ru) and not 強いる.
    const written = query.katakana || (/ー/.test(query.kana) && query.kana);
    if (written) {
      for (const r of results) if ([r.reading, KanaConvert.toHiraganaChars(r.reading)].includes(written)) r.score += SCORE.primary;
      results.sort((a, b) => b.score - a.score);
    }
    // Typed in kanji: then that is the spelling to show.
    if (query.headword) for (const r of results) r.kanaFirst = false;
    const read = hits.find((h) => h.kana) || query; // which of the possible readings gave results
    return {
      results,
      kana: query.english && query.kana && !isEnglish && !(query.broken && !results.length) ? read.kana : null,
      incomplete: !!failure,
      correction: results.length && results[0].fuzzy ? results[0].matchedReading || results[0].reading : null,
    };
  }

  return { search, parseQuery, fuzzyPrefixDistance, intersectPostings, previewOf, displayForms };
});
