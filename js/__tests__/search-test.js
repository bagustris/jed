// Runs the real search over the real data/, with fetch() reading from disk.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
let requested = [];
let offline = false;
global.fetch = async (url) => {
  requested.push(url);
  if (offline) throw new TypeError('offline');
  const file = path.join(ROOT, url);
  if (!fs.existsSync(file)) return { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(file, 'utf8')) };
};
const { search, parseQuery, fuzzyPrefixDistance } = require('../search.js');
const DataStore = require('../data-loader.js');
const KanaConvert = require('../kana-convert.js');

let pass = 0, fail = 0;
function ok(desc, cond) {
  if (cond) pass++;
  else { fail++; console.error(`FAIL: ${desc}`); }
}
const run = async (q, opts) => (await search(q, { romaji: true, english: true, ...opts })).results;
const show = (r) => r.kanji || r.reading;

async function main() {
  const table = await KanaConvert.load();

  // --- parseQuery ---
  const parses = (raw, expected) => {
    const got = parseQuery(raw, table);
    ok(`parseQuery(${raw}) = ${JSON.stringify(got)}`, JSON.stringify(got) === JSON.stringify(expected));
  };
  parses('taberu', { english: 'taberu', kana: 'たべる', partial: false });
  parses('tab', { english: 'tab', kana: 'た', partial: true });
  parses('gaksei', { english: 'gaksei', kana: 'がkせい', broken: true });
  ok('accents are ignored', parseQuery('Café', table).english === 'cafe');
  parses('zzq', { english: 'zzq' });
  parses('食べる', { headword: '食べる' });
  parses('タベル', { kana: 'たべる' });
  parses('たｂ', { kana: 'た' }); // mid-composition in an IME
  parses('食b', { headword: '食' });
  parses('Ｔシャツ', { headword: 'Tシャツ' });
  parses('  ', {});
  ok('romaji off: Latin letters are only English', !parseQuery('taberu', null).kana);

  // --- [query, expected first result] ---
  for (const [q, first] of [
    ['taberu', '食べる'], ['食べる', '食べる'], ['たべる', '食べる'], ['𠮟る', '叱る'],
    ['terebi', 'テレビ'], ['koohii', '珈琲'], ['ko-hi-', '珈琲'], ['コーヒー', '珈琲'], ['sofa', 'ソファ'], // katakana words
    ['tsuzuku', '続く'], ['shimbun', '新聞'], ['matcha', '抹茶'], // Hepburn spellings
    ['tabemashita', '食べる'], ['食べました', '食べる'], ['食べたかった', '食べる'], ['行けなかった', '行く'], // inflected
    ['勉強しています', '勉強'], ['きれいな', '綺麗'], ['来なかった', '来る'],
    ['勉強する', '勉強'], ['結婚する', '結婚'], ['コピーする', 'コピー'], ['benkyousuru', '勉強'], // listed as nouns
    ['water', '水'], ['eat', '食べる'], ['to eat', '食べる'], ['dog', '犬'], ['book', '本'], // English
    ['ice cream', 'アイスクリーム'], ['washing machine', '洗濯機'], ['x-ray', 'レントゲン'], ['x ray', 'レントゲン'],
    ['father in law', '義父'],
    ['gaksei', '学生'], ['shogakko', '小学校'], // typos
  ]) {
    const results = await run(q);
    ok(`${q}: first result is ${first}, got ${results.slice(0, 3).map(show)}`, results.length && show(results[0]) === first);
  }

  // --- [query, expected somewhere near the top] ---
  for (const [q, wanted] of [
    ['sun', '太陽'], ['sun', '寸'], ['hate', '憎む'], ['hate', '果て'], // both a romaji word and an English one
    ['plan', '計画'], ['look for', '探す'], ['of course', '勿論'],
    ['part time job', 'アルバイト'], ['part-time job', 'アルバイト'], ['look after', '世話を焼く'], ['constructor', 'コンストラクタ'],
    ['した', '為る'], ['かって', '買う'], ['きた', '来る'], ['ice crea', 'アイスクリーム'],
  ]) {
    const results = await run(q);
    ok(`${q}: finds ${wanted} in the top 15, got ${results.slice(0, 15).map(show)}`, results.slice(0, 15).some((r) => show(r) === wanted));
  }

  // --- details of a result ---
  {
    const [r] = await run('myounichi');
    ok('secondary reading: 明日 found via みょうにち', r.kanji === '明日' && r.matchedReading === 'みょうにち');
    const kyou = await run('今日');
    ok('entries sharing a spelling are all found', ['きょう', 'こんにちは'].every((k) => kyou.some((x) => x.reading === k)));
    ok('inflection is reported', (await run('食べました'))[0].inflection === 'Polite past');
    ok('uninflected match has none', (await run('食べる'))[0].inflection === null);
    ok('English-only results are marked', (await run('water'))[0].englishOnly);
    ok('Japanese results are not', !(await run('taberu'))[0].englishOnly);
    ok('typo correction is reported', (await search('gaksei', { romaji: true, english: true })).correction === 'がくせい');
    ok('no duplicates (食べるラー油 has two matching spellings)', await run('食べる').then((rs) => new Set(rs.map((x) => x.seq)).size === rs.length));
    ok('english: false', (await run('water', { english: false })).every((x) => !x.englishOnly));
    ok('nothing found', (await run('zzq')).length === 0);
  }

  // Previews embedded in the indexes must equal what the full entry gives.
  {
    let checked = 0, different = 0;
    for (const file of ['english/wat_', 'english/eat_', 'kana/た', 'kana/し']) {
      const idx = JSON.parse(fs.readFileSync(path.join(ROOT, `data/index/${file}.json`), 'utf8'));
      for (const [gid, [seq, kanji, reading, gloss, pos, common]] of Object.entries(idx.p)) {
        const p = require('../search.js').previewOf(await DataStore.entryByGid(Number(gid)));
        checked++;
        if (p.seq !== seq || p.kanji !== (kanji || null) || p.reading !== reading || p.pos !== (pos || null)
          || p.common !== !!common || !p.gloss.startsWith(gloss.replace(/…$/, ''))) different++;
      }
    }
    ok(`embedded previews match their entries (${different} of ${checked} differ)`, checked > 100 && !different);
  }

  // Old bookmarks/notepad items identify a word by seq.
  ok('entryBySeq finds 食べる', (await DataStore.entryBySeq('1358280')).entry.k[0].t === '食べる');
  ok('entryBySeq: unknown id', await DataStore.entryBySeq('42') === null);

  // --- the point of the data layout: a search stays small ---
  for (const [q, maxFiles, maxKB] of [['dog', 4, 250], ['taberu', 4, 300], ['食べました', 4, 150], ['た', 8, 400]]) {
    for (const k of Object.keys(require.cache)) if (/data-loader|search\.js/.test(k)) delete require.cache[k];
    requested = [];
    await require('../search.js').search(q, { romaji: true, english: true });
    const files = requested.filter((u) => fs.existsSync(path.join(ROOT, u)));
    const kb = files.reduce((sum, u) => sum + fs.statSync(path.join(ROOT, u)).size, 0) / 1000;
    ok(`${q}: ${files.length} files (max ${maxFiles}), ${kb.toFixed(0)} KB uncompressed (max ${maxKB})`, files.length <= maxFiles && kb <= maxKB);
  }

  // A failed fetch is an error, not "no results", and isn't remembered.
  {
    offline = true;
    let failed = false;
    await run('ぬま').catch(() => { failed = true; });
    offline = false;
    ok('offline search rejects', failed);
    ok('and works again afterwards', (await run('ぬま'))[0].reading === 'ぬま');
  }

  // --- fuzzyPrefixDistance ---
  ok('prefix is distance 0', fuzzyPrefixDistance('がくせ', 'がくせい', 2) === 0);
  ok('leftover letter counts half', fuzzyPrefixDistance('がkせい', 'がくせい', 2) === 0.5);
  ok('missing kana', fuzzyPrefixDistance('しょがっこ', 'しょうがっこう', 2) === 1);
  ok('beyond the limit', fuzzyPrefixDistance('あいう', 'かきく', 1) === 2);

  // --- only part of the data reachable (offline) ---
  {
    const online = global.fetch;
    global.fetch = async (url) => { if (url.includes('index/english')) throw new TypeError('offline'); return online(url); };
    const partial = await search('zutto', { romaji: true, english: true });
    ok('Japanese results survive a failed English lookup', partial.results.length > 0 && partial.incomplete);
    global.fetch = online;
    ok('complete otherwise', !(await search('zutto', { romaji: true, english: true })).incomplete);
  }

  // --- data from another release than the page ---
  {
    globalThis.JED_WORDS_BUILD = 'something-else';
    let error = null;
    await run('ねこ').catch((e) => { error = e; });
    ok('mixing data releases is refused', error && error.name === 'StaleDataError');
    globalThis.JED_WORDS_BUILD = /JED_WORDS_BUILD = '(\w+)'/.exec(fs.readFileSync(path.join(ROOT, 'js/data-version.js'), 'utf8'))[1];
    ok('the stamped build matches the data', (await run('ねこ')).length > 0 && (await run('猫')).length > 0 && (await run('cat')).length > 0);
    delete globalThis.JED_WORDS_BUILD;
  }

  // Syntax/APIs that keep the whole script from working in Safari < 16.4.
  for (const file of fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js'))) {
    ok(`${file}: no regex lookbehind or Object.hasOwn(`, !/\(\?<[=!]|Object\.hasOwn\(/.test(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8')));
  }

  console.log(`search: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
