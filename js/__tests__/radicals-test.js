const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { groupByStroke, intersectKanji, combinable, label, pickable } = require('../radicals.js');

const radicals = JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/radicals.json'), 'utf8'));

let pass = 0, fail = 0;
function ok(desc, cond) {
  if (cond) pass++;
  else { fail++; console.error(`FAIL: ${desc}`); }
}

const groups = groupByStroke(radicals);
ok('groups sorted ascending by stroke count', [...groups.keys()].every((k, i, arr) => i === 0 || arr[i - 1] < k));
ok('1-stroke group contains 一', (groups.get(1) || []).some((r) => r.char === '一'));

ok('single radical returns its full kanji list', intersectKanji(radicals, ['水']).length > 0);
ok('empty selection returns []', intersectKanji(radicals, []).length === 0);
ok('unknown radical char returns []', intersectKanji(radicals, ['€']).length === 0);

// 語 (word/language) should contain both 言 (speech) and 五 (five) radicals
const withGon = intersectKanji(radicals, ['言']);
ok('言 radical set contains 語', withGon.includes('語'));
const both = intersectKanji(radicals, ['言', '五']);
ok('intersection of 言+五 is a subset of 言 alone', both.every((k) => withGon.includes(k)));
ok('intersection of 言+五 contains 語', both.includes('語'));

// combinable: exactly the radicals that leave at least one kanji
{
  const usable = combinable(radicals, ['言', '五']);
  ok('combinable agrees with intersectKanji', radicals.every((r) => (
    usable.has(r.char) === radicals.some((x) => x.char === r.char && x.kanji.some((k) => both.includes(k))))));
  ok('nothing selected: only radicals without any kanji are left out', !combinable(radicals, []).has(radicals.find((r) => !r.kanji.length).char));
}

// What the picker shows: 氵 for the 汁 that RADKFILE files its kanji under.
{
  const shown = pickable(radicals);
  const water = shown.find((r) => r.label === '氵');
  ok('氵 finds 海', water && intersectKanji(radicals, [water.char]).includes('海') && water.title === 'water (さんずい)');
  ok('every stand-in has kanji of its own to stand for', shown.filter((r) => r.label !== r.char).length === 22);
  ok('no radical is dead', shown.every((r) => r.kanji.length));
  ok('no label occurs twice', new Set(shown.map((r) => r.label)).size === shown.length);
  ok('nothing with kanji is left out', new Set(shown.map((r) => r.char)).size === new Set(radicals.filter((r) => r.kanji.length).map((r) => r.char)).size);
  ok('label', label('汁') === '氵' && label('言') === '言');
}

// Every radical chip on a kanji page links into the picker, so must exist there.
{
  const dir = path.join(__dirname, '../../data/kanji');
  const known = new Set(radicals.map((r) => r.char));
  const kanji = fs.readdirSync(dir).flatMap((f) => Object.entries(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
  const missing = new Set(kanji.flatMap(([, k]) => k.radicals).filter((r) => !known.has(r)));
  ok(`all kanji components are in the picker (missing: ${[...missing]})`, missing.size === 0);
  const bare = kanji.filter(([, k]) => k.jouyo && !k.radicals.length).map(([char]) => char);
  ok(`every jōyō kanji has radicals (missing: ${bare})`, bare.length === 0);
  for (const char of ['剝', '𠮟']) {
    const own = kanji.find(([c]) => c === char)[1].radicals;
    ok(`the picker finds ${char} by its radicals`, own.length > 0 && intersectKanji(radicals, own).includes(char));
  }
}

console.log(`radicals: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
