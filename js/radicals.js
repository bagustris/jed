// Radical-picker logic: group data/radicals.json by stroke count for the
// picker grid, and intersect kanji sets across a multi-select for "find the
// kanji containing all of these radicals". Pure functions of the loaded
// radicals array -- no fetch, no DOM -- app.js wires this to DataStore/UI.
// Works in browser (window.RadicalPicker) and Node (require, for tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RadicalPicker = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // KRADFILE/RADKFILE write components that JIS X 0208 lacks as a kanji having
  // them: 汁 stands for 氵, 化 for 亻. The data keeps those characters, the user
  // sees [the component, its name, English, strokes].
  const STAND_INS = {
    化: ['亻', 'にんべん', 'person', 2], 个: ['𠆢', 'ひとやね', 'roof-shaped person', 2], 并: ['丷', '', 'two dots on top', 2],
    刈: ['刂', 'りっとう', 'knife', 2], 乞: ['𠂉', '', 'top of 気 and 毎', 2], 込: ['⻌', 'しんにょう', 'walk', 3],
    尚: ['⺌', '', 'small, on top', 3], 忙: ['忄', 'りっしんべん', 'heart', 3], 扎: ['扌', 'てへん', 'hand', 3],
    汁: ['氵', 'さんずい', 'water', 3], 犯: ['犭', 'けものへん', 'animal', 3], 艾: ['艹', 'くさかんむり', 'grass', 3],
    邦: ['⻏', 'おおざと', 'village, on the right', 3], 阡: ['⻖', 'こざとへん', 'hill, on the left', 3],
    老: ['耂', 'おいかんむり', 'old', 4], 杰: ['灬', 'れっか', 'fire', 4], 礼: ['礻', 'しめすへん', 'altar', 4],
    疔: ['疒', 'やまいだれ', 'illness', 5], 禹: ['禸', 'ぐうのあし', 'track', 5], 初: ['衤', 'ころもへん', 'clothes', 5],
    買: ['罒', 'よんかしら', 'net', 5], 滴: ['啇', '', 'right side of 適', 11],
  };

  // How to show a radical's .char.
  function label(char) {
    return STAND_INS[char] ? STAND_INS[char][0] : char;
  }

  // The radicals to offer, with what the picker shows of them. Leaves out those
  // without kanji (the data also lists 氵 itself, under which RADKFILE files
  // nothing) and repeated ones.
  function pickable(radicals) {
    const seen = new Set();
    return radicals.filter((r) => r.kanji.length && !seen.has(r.char) && seen.add(r.char)).map((r) => {
      const [shown, reading, name, strokes] = STAND_INS[r.char] || [r.char, r.readings.filter(Boolean).join(', '), r.name, r.strokes];
      return { ...r, label: shown, strokes, title: name && reading ? `${name} (${reading})` : name || reading };
    });
  }

  function groupByStroke(radicals) {
    const groups = new Map();
    for (const r of radicals) {
      if (!groups.has(r.strokes)) groups.set(r.strokes, []);
      groups.get(r.strokes).push(r);
    }
    return new Map([...groups.entries()].sort((a, b) => a[0] - b[0]));
  }

  function byChar(radicals) {
    const m = new Map();
    for (const r of radicals) m.set(r.char, r);
    return m;
  }

  // selectedChars: array of radical .char values. Returns sorted kanji
  // present in EVERY selected radical's kanji list (empty selection => []).
  function intersectKanji(radicals, selectedChars) {
    if (!selectedChars || selectedChars.length === 0) return [];
    const lookup = byChar(radicals);
    const sets = selectedChars
      .map((c) => lookup.get(c))
      .filter(Boolean)
      .map((r) => new Set(r.kanji));
    if (sets.length < selectedChars.length) return []; // an unknown radical char was selected
    sets.sort((a, b) => a.size - b.size); // intersect smallest-first for speed
    let result = sets[0];
    for (let i = 1; i < sets.length; i++) {
      result = new Set([...result].filter((k) => sets[i].has(k)));
      if (result.size === 0) break;
    }
    return [...result].sort();
  }

  // Radicals that share at least one kanji with the current selection, i.e.
  // can be added to it without ending up with nothing.
  function combinable(radicals, selectedChars) {
    const usable = radicals.filter((r) => r.kanji.length);
    if (!selectedChars.length) return new Set(usable.map((r) => r.char));
    const matches = new Set(intersectKanji(radicals, selectedChars));
    return new Set(usable.filter((r) => r.kanji.some((k) => matches.has(k))).map((r) => r.char));
  }

  return { label, pickable, groupByStroke, byChar, intersectKanji, combinable };
});
