const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { splitOf, listed } = require('../components.js');
const { kanjivgFilename } = require('../data-loader.js');

let pass = 0, fail = 0;
function ok(desc, fn) {
  try { fn(); pass++; } catch (e) { fail++; console.error(`FAIL: ${desc}\n  ${e.message}`); }
}

ok('ranges and lists of strokes', () => assert.deepStrictEqual(splitOf('倉')[1], { label: '戸', strokes: [3, 4, 5, 7] }));
ok('kanji KanjiVG splits itself are not listed', () => assert.strictEqual(splitOf('諮'), null));

// A stroke left out would stay uncolored, one listed twice would get the wrong color.
for (const char of listed()) {
  ok(`${char}: every stroke is in exactly one component`, () => {
    const svg = fs.readFileSync(path.join(__dirname, '../../data/kanjivg', kanjivgFilename(char)), 'utf8');
    const count = svg.match(/<path\b/g).length;
    const strokes = splitOf(char).flatMap((part) => part.strokes).sort((a, b) => a - b);
    assert.deepStrictEqual(strokes, Array.from({ length: count }, (_, i) => i + 1));
  });
  ok(`${char}: two to six components`, () => {
    const n = splitOf(char).length;
    assert.ok(n >= 2 && n <= 6, `${n} components`);
  });
}

console.log(`components: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
