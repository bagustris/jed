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
      'ください', 'しまう', 'しまった', 'みる', 'みた', 'おく', 'くれる', 'もらう', 'は', 'も', 'から']],
    ['masu', 'ます', ['たい', 'たかった', 'たくない', 'たくて', 'ながら', 'なさい', 'ましょう', 'すぎる', 'すぎた',
      'そう', 'やすい', 'にくい', 'に']],
    ['nai', 'ない', ['なければ', 'なくて', 'ないで', 'なきゃ', 'なくちゃ', 'ず', 'ずに']],
    ['ta', '', ['り']],
    ['da', 'だ', ['な']],
  ];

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
        // Only differs from the headword for nouns: 勉強する is listed as 勉強.
        const label = f.id === 'dict' ? `〜${text}` : prefix + f.en;
        add(text, ending, pos, label);
        for (const [id, drop, tails] of CONTINUATIONS) {
          if (f.id !== id || !text.endsWith(drop)) continue;
          const base = text.slice(0, text.length - drop.length);
          for (const tail of tails) add(base + tail, ending, pos, `${prefix}〜${id === 'te' ? text.slice(-1) : ''}${tail}`);
        }
        if (!prefix && VERBAL.includes(f.id)) {
          addForms(Conjugator.conjugate(f[spelling], null, ['v1']), 'kana', ending, pos, `${f.en}, `);
        }
      }
    }

    for (const [pos, kanaEnding, kanjiEnding] of CLASSES) {
      const forms = Conjugator.conjugate(STEM + kanaEnding, STEM + (kanjiEnding || kanaEnding), [pos]);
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
