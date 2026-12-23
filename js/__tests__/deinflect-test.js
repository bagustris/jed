const { deinflect } = require('../deinflect.js');
const { conjugate } = require('../conjugation.js');

let pass = 0, fail = 0;
function ok(desc, cond) {
  if (cond) pass++;
  else { fail++; console.error(`FAIL: ${desc}`); }
}
const finds = (word, dict, pos) => deinflect(word).some((c) => c.word === dict && c.pos === pos);

// Round trip: everything the conjugator produces leads back to where it started.
for (const [reading, kanji, pos] of [
  ['たべる', '食べる', 'v1'], ['くれる', '呉れる', 'v1-s'], ['かく', '書く', 'v5k'], ['いく', '行く', 'v5k-s'],
  ['およぐ', '泳ぐ', 'v5g'], ['はなす', '話す', 'v5s'], ['まつ', '待つ', 'v5t'], ['しぬ', '死ぬ', 'v5n'],
  ['あそぶ', '遊ぶ', 'v5b'], ['のむ', '飲む', 'v5m'], ['わかる', '分かる', 'v5r'], ['くださる', '下さる', 'v5aru'],
  ['ある', '有る', 'v5r-i'], ['かう', '買う', 'v5u'], ['とう', '問う', 'v5u-s'], ['くる', '来る', 'vk'],
  ['する', null, 'vs-i'], ['あいする', '愛する', 'vs-s'], ['せっする', '接する', 'vs-s'],
  ['たかい', '高い', 'adj-i'], ['いい', '良い', 'adj-ix'], ['しずか', '静か', 'adj-na'],
]) {
  for (const f of conjugate(reading, kanji, [pos])) {
    if (f.id === 'dict') continue;
    if (f.kana === 'くれ') continue; // no ending left to recognize it by
    ok(`${f.kana} -> ${reading}`, finds(f.kana, reading, pos));
  }
}

ok('noun + する: 勉強する -> 勉強', finds('勉強する', '勉強', 'vs'));
ok('noun + する: 勉強しました -> 勉強', finds('勉強しました', '勉強', 'vs'));
ok('kanji of 来る: 来なかった', finds('来なかった', '来る', 'vk'));
ok('continuations: 食べている', finds('食べている', '食べる', 'v1'));
ok('continuations: 飲みたくない', finds('飲みたくない', '飲む', 'v5m'));
ok('forms of forms: 書かせられました', finds('書かせられました', '書く', 'v5k'));
ok('な-adjective before a noun: 静かな', finds('静かな', '静か', 'adj-na'));
ok('dictionary form of a noun gives nothing', deinflect('本').length === 0);

console.log(`deinflect: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
