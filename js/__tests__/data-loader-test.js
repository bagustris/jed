// Verifies that the JS key functions agree with tools/_common.py, by checking
// that real generated files hold what the JS side expects to find in them.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const D = require('../data-loader.js');

const DATA = path.join(__dirname, '../../data');
const readJSON = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8'));
let pass = 0, fail = 0;
function ok(desc, cond) {
  if (cond) pass++;
  else { fail++; console.error(`FAIL: ${desc}`); }
}

// foldKana / kanaBucket
for (const [input, expected] of [
  ['コーヒー', 'こおひい'], ['タベル', 'たべる'], ['つづく', 'つずく'], ['はなぢ', 'はなじ'],
  ['きをつける', 'きおつける'], ['イー・シー', 'いいしい'], ['ｶﾀｶﾅ', 'かたかな'], ['ヴァ', 'ゔぁ'],
]) ok(`foldKana(${input}) = ${expected}, got ${D.foldKana(input)}`, D.foldKana(input) === expected);
assert.strictEqual(D.kanaBucket('タ'), 'た'); // katakana folds to hiragana
assert.strictEqual(D.kanaBucket('ゃ'), 'や'); // small kana folds to base row
assert.strictEqual(D.kanaBucket('ー'), '_other');

// Every reading of every entry must be indexed under the key JS computes.
{
  const kana = {}, seqs = {};
  let missingReading = 0, wrongSeq = 0, gid = 0;
  for (const file of fs.readdirSync(path.join(DATA, 'entries')).sort()) {
    const chunk = readJSON(`entries/${file}`).e;

    for (const entry of chunk) {
      for (const r of entry.r) {
        const bucket = D.kanaBucket(r.t);
        if (!kana[bucket]) {
          const idx = readJSON(`index/kana/${bucket}.json`);
          kana[bucket] = new Set(idx.r.map((reading, i) => `${reading} ${idx.g[i]}`));
        }
        const folded = D.foldKana(r.t);
        if (folded && !kana[bucket].has(`${folded} ${gid}`)) missingReading++;
      }
      const b = D.seqBucket(entry.id);
      seqs[b] = seqs[b] || readJSON(`index/seq/${b}.json`).s;
      if (seqs[b][entry.id] !== gid) wrongSeq++;
      gid++;
    }
  }
  ok(`${gid} entries found`, gid > 200000);
  ok(`every reading is indexed (${missingReading} missing)`, missingReading === 0);
  ok(`every seq maps to its gid (${wrongSeq} wrong)`, wrongSeq === 0);
}

// Every key in a bucketed directory must be in the bucket JS would look in.
for (const [dir, bucketOf] of [
  ['kanji', D.charBucket], ['kanji-words', D.charBucket],
  ['sentences/kanji', D.charBucket], ['sentences/word', D.seqBucket],
]) {
  const misplaced = fs.readdirSync(path.join(DATA, dir)).flatMap((file) => (
    Object.keys(readJSON(`${dir}/${file}`)).filter((key) => `${bucketOf(key)}.json` !== file)));
  ok(`data/${dir}: all keys in the expected bucket (${misplaced.length} misplaced)`, misplaced.length === 0);
}
{
  const misplaced = fs.readdirSync(path.join(DATA, 'index/english')).flatMap((file) => (
    Object.keys(readJSON(`index/english/${file}`).t).filter((token) => `${D.englishBucket(token)}.json` !== file)));
  ok(`data/index/english: all tokens in the expected bucket (${misplaced.length} misplaced)`, misplaced.length === 0);
}

{
  const misplaced = fs.readdirSync(path.join(DATA, 'index/kanji')).flatMap((file) => (
    Object.keys(readJSON(`index/kanji/${file}`).h).filter((word) => `${D.charBucket(word)}.json` !== file)));
  ok(`data/index/kanji: all spellings in the expected bucket (${misplaced.length} misplaced)`, misplaced.length === 0);
}

// The example words of a kanji: the ones a learner should know first.
{
  const words = Object.assign({}, ...fs.readdirSync(path.join(DATA, 'kanji-words')).map((file) => readJSON(`kanji-words/${file}`)));
  for (const [kanji, expected] of [
    ['学', '学校 学生 大学'], ['電', '電車 電話 電気'], ['来', '来る 来年 来週'], ['食', '食べる 食事'], ['山', '山 火山'], ['水', '水 水泳'], ['日', '日 日本 今日'],
    ['語', '語 日本語 英語'], ['女', '女 女の子 彼女'], ['数', '数 数える 数学'], ['風', '風 台風'],
  ]) {
    const listed = words[kanji].map((w) => w.k);
    ok(`example words of ${kanji} include ${expected}, got ${listed}`, expected.split(' ').every((w) => listed.includes(w)));
  }
  const common = new Map(), hidden = [];
  for (const file of fs.readdirSync(path.join(DATA, 'entries'))) {
    for (const e of readJSON(`entries/${file}`).e) {
      const main = e.k.find((k) => !(k.tg || []).includes('sK'));
      if (main) common.set(`${main.t} ${e.id}`, [...e.k, ...e.r].some((f) => f.c));
      if (main && common.get(`${main.t} ${e.id}`)) common.set(main.t, true);
    }
  }
  for (const w of Object.values(words).flat()) if (common.has(w.k) && !common.get(`${w.k} ${w.seq}`)) hidden.push(w.k);
  ok(`no uncommon word stands in for a common one with the same spelling (${hidden.slice(0, 5)})`, hidden.length === 0);
}

assert.strictEqual(D.englishBucket('eat'), 'eat_');
assert.strictEqual(D.englishBucket('go'), 'go__');
assert.strictEqual(D.englishBucket('x-ray'), 'x_r_');

// Windows can't check out files with these names, whatever the extension.
{
  const reserved = fs.readdirSync(DATA, { recursive: true }).filter((f) => /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(path.basename(f).split('.')[0]));
  ok(`no file names reserved on Windows (${reserved})`, reserved.length === 0);
}
assert.strictEqual(D.charBucket('𠮟'), '9f'); // supplementary plane: whole code point, not a surrogate half
assert.strictEqual(D.kanjivgFilename('食'), '098df.svg');
ok('kanjivg svg for 食 exists', fs.existsSync(path.join(DATA, 'kanjivg/098df.svg')));

// The version in data URLs must describe the data actually there, or users
// keep getting cached old files. Mirrors data_hash() in tools/_common.py.
{
  const files = fs.readdirSync(DATA, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => path.relative(DATA, path.join(e.parentPath, e.name)).split(path.sep).join('/'));
  files.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const hash = crypto.createHash('sha256');
  for (const f of files) hash.update(`${f}\0`).update(fs.readFileSync(path.join(DATA, f)));
  const stamped = /JED_DATA_VERSION = '(\w+)'/.exec(fs.readFileSync(path.join(DATA, '../js/data-version.js'), 'utf8'))[1];
  ok('js/data-version.js matches data/ (run any tools/build script, or tools/_words.py, to restamp)',
    hash.digest('hex').slice(0, 12) === stamped);
}

console.log(`data-loader: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
