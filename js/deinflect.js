// Inflected form -> dictionary form (食べました -> 食べる), so a word can be
// looked up the way it appears in a text. The rules aren't written out here:
// they are derived by running js/conjugation.js on a placeholder verb of each
// class and reading off the endings, so the two can't disagree.
//
// deinflect() only proposes spellings; search.js checks each one against the
// dictionary, including that the entry really has the required part of speech.
// Works in browser (window.Deinflector) and Node (require, for tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./conjugation.js'));
  else root.Deinflector = factory(root.Conjugator);
})(typeof self !== 'undefined' ? self : this, function (Conjugator) {
  'use strict';

  // [part of speech, dictionary ending in kana, same with kanji if it differs]
  const CLASSES = [
    ['v1', 'る'], ['v1-s', 'る'], ['v5k', 'く'], ['v5k-s', 'く'], ['v5g', 'ぐ'], ['v5s', 'す'], ['v5t', 'つ'],
    ['v5n', 'ぬ'], ['v5b', 'ぶ'], ['v5m', 'む'], ['v5r', 'る'], ['v5aru', 'る'], ['v5r-i', 'ある', '有る'],
    ['v5u', 'う'], ['v5u-s', 'う'], ['vk', 'くる', '来る'], ['vs-i', 'する'], ['vs-s', 'する'], ['vs-s', 'っする'], ['vs-s', 'んする'], ['vs', ''],
    ['adj-i', 'い'], ['adj-ix', 'いい', '良い'], ['adj-na', ''],
  ];

  // Common continuations of a form: [form id, ending to drop, what follows].
  const CONTINUATIONS = [
    ['te', '', ['いる', 'います', 'いた', 'いました', 'いない', 'いません', 'いて', 'る', 'ます', 'た', 'ない',
      'おります', 'ください', 'しまう', 'しまった', 'みる', 'みた', 'おく', 'くれる', 'もらう', 'は', 'も', 'から']],
    ['te', 'て', ['ちゃう', 'ちゃった', 'ちゃって', 'とく', 'といた', 'といて']],
    ['te', 'で', ['じゃう', 'じゃった', 'じゃって', 'どく', 'どいた', 'どいて']],
    ['masu', 'ます', ['たい', 'たいです', 'たかった', 'たくない', 'たくて', 'たがる', 'ながら', 'なさい', 'ましょう', 'ませんか',
      'すぎる', 'すぎた', 'すぎて', '過ぎる', '過ぎた', '過ぎて', 'そう', 'やすい', 'にくい', '方', 'かた', 'に']],
    ['nai', 'ない', ['なければ', 'なければならない', 'なければなりません', 'なければいけない', 'なければいけません', 'なくて',
      'なくてはいけない', 'なくてはいけません', 'なくてもいい', 'なくてもいいです', 'ないで', 'ないでください', 'ないと',
      'なきゃ', 'なくちゃ', 'ず', 'ずに', 'ん', 'ぬ']],
    ['ta', '', ['り', 'ことがある', 'ことがあります', 'ことがない', 'ことがありません']],
    ['kunai', 'くない', ['くないです', 'くありません', 'くなる', 'くなった', 'くなって', 'さ', 'そう', 'すぎる', 'すぎた']],
    ['katta', '', ['です']],
    ['da', 'だ', ['な']],
    ['janai', 'じゃない', ['じゃありません', 'ではない', 'ではありません']],
  ];
  // Colloquial short forms that the conjugation table doesn't list: 食べれる for
  // 食べられる, 書かされる for 書かせられる.
  const SHORTENED = [['potential', 'られる', 'れる', /^v[1k]$/], ['causativePassive', 'せられる', 'される', /^v5(?!s)/]];

  // These forms are ichidan verbs themselves: 食べられる -> 食べられなかった.
  const VERBAL = ['potential', 'passive', 'causative', 'causativePassive'];

  const STEM = '〇';

  // Map: inflected ending -> [{ ending: dictionary ending, pos, label }]
  function buildRules() {
    const rules = new Map();
    const add = (inflected, ending, pos, label) => {
      if (inflected === ending || !inflected) return;
      if (!rules.has(inflected)) rules.set(inflected, []);
      const same = rules.get(inflected).find((r) => r.ending === ending && r.pos === pos);
      if (!same) rules.get(inflected).push({ ending, pos, label });
      else if (!same.label.split(' / ').includes(label)) same.label += ` / ${label}`;
    };

    function addForms(forms, spelling, ending, pos, prefix) {
      for (const f of forms) {
        const text = f[spelling].slice(STEM.length);
        if (f.id === 'dict' && prefix) continue; // 食べられる itself: added as a form of 食べる
        // Only differs from the headword for nouns: 勉強する is listed as 勉強.
        const label = f.id === 'dict' ? `〜${text}` : prefix + f.en;
        add(text, ending, pos, label);
        for (const [id, drop, tails] of CONTINUATIONS) {
          if (f.id !== id || !text.endsWith(drop)) continue;
          const base = text.slice(0, text.length - drop.length);
          for (const tail of tails) {
            // する is irregular here: せず, not しず (and せん/せぬ look too much like other words).
            if (pos.startsWith('vs') && /^[んぬ]/.test(tail)) continue;
            const stem = pos.startsWith('vs') && tail.startsWith('ず') ? base.replace(/し$/, 'せ') : base;
            add(stem + tail, ending, pos, `${prefix}〜${id === 'te' && !drop ? text.slice(-1) : ''}${tail}`);
          }
        }
        if (!prefix && VERBAL.includes(f.id)) {
          addForms(Conjugator.conjugate(f[spelling], null, ['v1']), 'kana', ending, pos, `${f.en}, `);
        }
      }
    }

    for (const [pos, kanaEnding, kanjiEnding] of CLASSES) {
      const forms = Conjugator.conjugate(STEM + kanaEnding, STEM + (kanjiEnding || kanaEnding), [pos]);
      for (const [id, full, short, classes] of SHORTENED) {
        const form = classes.test(pos) && forms.find((f) => f.id === id);
        if (form) forms.push({ ...form, kana: form.kana.replace(full, short), kanji: form.kanji.replace(full, short) });
      }
      addForms(forms, 'kana', kanaEnding, pos, '');
      if (kanjiEnding) addForms(forms, 'kanji', kanjiEnding, pos, '');
    }
    return rules;
  }

  let rules = null;
  let longest = 0;

  // word -> [{ word, pos, label }], candidate dictionary forms.
  function deinflect(word) {
    if (!rules) {
      rules = buildRules();
      longest = Math.max(...[...rules.keys()].map((k) => k.length));
    }
    const out = [];
    // きん, いぬ, あさ: as short as this, it is a word of its own.
    if (word.length < 3 && /[んぬさ]$/.test(word)) return out;
    for (let n = Math.min(longest, word.length); n > 0; n--) {
      const stem = word.slice(0, word.length - n);
      for (const { ending, pos, label } of rules.get(word.slice(-n)) || []) {
        if (stem + ending) out.push({ word: stem + ending, pos, label });
      }
    }
    return out;
  }

  return { deinflect };
});
