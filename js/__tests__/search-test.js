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
  parses('タベル', { kana: 'たべる', katakana: 'タベル' });
  parses('たｂ', { kana: 'た' }); // mid-composition in an IME
  parses('食b', { headword: '食' });
  parses('Ｔシャツ', { headword: 'Tシャツ' });
  parses('  ', {});
  // punctuation around the text, as copied from a page
  parses('食べた。', { headword: '食べた', literal: '食べた。' });
  parses('「タベル」', { kana: 'たべる', katakana: 'タベル', literal: '「タベル」' });
  ok('what?', parseQuery('what?', table).english === 'what');
  ok('eat (food)', parseQuery('eat (food)', table).english === 'eat food');
  ok('a typed long vowel mark stays', parseQuery('ko-hi-', table).kana === 'こーひー');
  // a macron is a long vowel; for ō there are two spellings
  parses('kōhī', { english: 'kohi', kana: 'こうひい', partial: false, others: ['こおひい'] });
  parses('ryokō', { english: 'ryoko', kana: 'りょこう', partial: false, others: ['りょこお'] });
  ok('romaji off: Latin letters are only English', !parseQuery('taberu', null).kana);

  // --- [query, expected first result] ---
  for (const [q, first] of [
    ['taberu', '食べる'], ['食べる', '食べる'], ['たべる', '食べる'], ['𠮟る', '叱る'],
    ['terebi', 'テレビ'], ['koohii', '珈琲'], ['ko-hi-', '珈琲'], ['コーヒー', '珈琲'], ['sofa', 'ソファ'], // katakana words
    ['tsuzuku', '続く'], ['shimbun', '新聞'], ['matcha', '抹茶'], // Hepburn spellings
    ['tabemashita', '食べる'], ['食べました', '食べる'], ['食べたかった', '食べる'], ['行けなかった', '行く'], // inflected
    ['勉強しています', '勉強'], ['きれいな', '綺麗'], ['来なかった', '来る'],
    ['食べた。', '食べる'], ['「食べる」', '食べる'], ['こんにちは！', '今日は'], ['what?', '何'], ['"dog"', '犬'], // punctuation
    ['C++', 'Ｃ＋＋'], ['C#', 'Ｃ＃'], ['君の名は。', '君の名は。'], ['100%', '１００％'], ['○×ゲーム', '○×ゲーム'], // part of the word itself
    ['obāsan', 'お祖母さん'], ['ōkii', '大きい'], ['kōhī', '珈琲'], ['kyō', '今日'], ['Tōkyō', '東京'], // macrons
    ['human', '人的'], ['site', 'サイト'], ['size', 'サイズ'], ['pa-ti-', 'パーティー'], // English and loanwords, not ふまん, して, しぜ, ぱーちー
    ['クラス', 'クラス'], ['くらす', '暮らす'], ['タイ', '鯛'], ['「シャベル」', 'シャベル'], ['shi-ru', 'シール'], ['ミズ', 'ミズ'], ['ネコ', '猫'], // katakana typed
    ['ai', '愛'], ['ito', '糸'], ['ban', '番'], ['の', 'の'], ['to', 'と'], ['は', 'は'], // nouns that are also suffixes; particles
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

  // --- everyday words come before others with the same reading ---
  {
    const expected = {
      いる: '居る', ある: '有る', かける: '掛ける', いく: '行く', くる: '来る', みる: '見る', おく: '置く', やる: '遣る', つく: '付く 着く',
      とる: '取る', かう: '買う', きる: '切る 着る', はし: '橋 箸', あめ: '雨', かみ: '紙 神 髪', はな: '花', とし: '年', きく: '聞く',
      こと: '事', もの: '物 者', ため: '為', とき: '時', よう: '様', なに: '何', いつ: '何時', うち: '家 内', よい: '良い', いえ: '家',
      なる: '成る', する: '為る', これ: '此れ', だれ: '誰', ひ: '日 火', て: '手', め: '目', き: '木 気', かえる: '帰る', あう: '会う',
      よむ: '読む', かく: '書く', のむ: '飲む', はなす: '話す', まつ: '待つ', たつ: '立つ', あける: '開ける', しめる: '閉める', はく: '履く 吐く',
      ひく: '引く 弾く', あつい: '暑い 熱い', はやい: '早い 速い', さく: '咲く', ふる: '降る', なく: '泣く', しる: '知る', しぬ: '死ぬ',
      せんせい: '先生', かんじ: '漢字 感じ', こうこう: '高校', きかい: '機会 機械', いし: '石 医師 意思', くも: '雲', あさ: '朝', よる: '夜',
      ほん: '本', やま: '山', かわ: '川', そら: '空', ふゆ: '冬', なつ: '夏', あき: '秋', はる: '春', みせ: '店', えき: '駅', くるま: '車',
      みち: '道', そと: '外', なか: '中', した: '下', うえ: '上', まえ: '前', あと: '後', ひだり: '左', みぎ: '右', はは: '母', ちち: '父',
      あね: '姉', あに: '兄',
    };
    const wrong = [];
    for (const [q, words] of Object.entries(expected)) {
      const first = show((await run(q))[0]);
      if (!words.split(' ').includes(first)) wrong.push(`${q}: ${first}`);
    }
    ok(`at most 6 of ${Object.keys(expected).length} readings lead to an unexpected word: ${wrong.join(', ')}`, wrong.length <= 6);
  }
  // ... or the same spelling
  for (const [q, reading] of [['人', 'ひと'], ['入る', 'はいる'], ['私', 'わたし'], ['月', 'つき'], ['日', 'ひ'], ['前', 'まえ'], ['降る', 'ふる'],
    ['語', 'ご'], ['詩', 'し'], ['風', 'かぜ'], ['金', 'かね'], ['米', 'こめ'], ['彼', 'かれ'], ['下手', 'へた'], ['正面', 'しょうめん']]) {
    const [r] = await run(q);
    ok(`${q}: first is ${reading}, got ${r.kanji} ${r.reading}`, r.kanji === q && r.reading === reading);
  }

  // --- romaji as typed on a Japanese keyboard ---
  for (const [q, words] of Object.entries({
    syasin: '写真', tukue: '机', hutari: '二人', titi: '父', situmon: '質問', sinbun: '新聞', isya: '医者', zisyo: '辞書', huyu: '冬',
    tunami: '津波', hune: '船', mati: '町', uti: '家 内', iti: '一', siro: '城 白', otya: 'お茶', tyuugoku: '中国', tyotto: '一寸',
    zyuu: '十 銃', jyanai: 'じゃない', kutu: '靴', natu: '夏', tukuru: '作る', zitensya: '自転車', densya: '電車', kaisya: '会社',
    tomodati: '友達', susi: '寿司', tikatetu: '地下鉄', oisii: '美味しい', matimasita: '待つ', tuzuku: '続く', tudukeru: '続ける',
  })) {
    const top = (await run(q)).slice(0, 5).map(show);
    ok(`${q}: finds ${words} in the top 5, got ${top}`, words.split(' ').some((w) => top.includes(w)));
  }
  ok('titi is shown as read: ちち', (await search('titi', { romaji: true, english: true })).kana === 'ちち');

  // --- inflected forms of everyday speech and textbooks ---
  for (const [forms, word] of [
    ['食べちゃった 食べとく 食べなければならない 食べなければなりません 食べないでください 食べなくてもいい 食べたがる 食べん 食べぬ 食べれる 食べ過ぎた 食べたことがある', '食べる'],
    ['高そう 高かったです 高くありません 高くないです', '高い'], ['寒くなる 寒くなった', '寒い'], ['静かじゃありません 静かではない', '静か'],
    ['行っちゃう 行かされた 行きませんか 行かなければならない いかなきゃ', '行く'], ['飲んじゃった 飲んでおります', '飲む'],
    ['書かされる', '書く'], ['見れる', '見る'], ['起きれない', '起きる'], ['楽しそう', '楽しい'], ['読みたいです', '読む'], ['来れる', '来る'],
    ['しちゃった', '為る'], ['勉強しちゃった 勉強せずに', '勉強'],
  ]) {
    for (const q of forms.split(' ')) {
      const [r] = await run(q);
      ok(`${q}: form of ${word}, got ${r && show(r)}`, r && show(r) === word && r.inflection);
    }
  }
  for (const [q, first] of [['きん', '金'], ['あさ', '朝'], ['みかん', '蜜柑'], ['きけん', '危険'], ['たかさ', '高さ'], ['けいさん', '計算'], ['使い方', '使い方']]) {
    ok(`${q} is a word, not an inflected one`, show((await run(q))[0]) === first);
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
    const first = async (q) => { const [x] = await run(q); return `${x.kanji} ${x.reading} ${x.kanaFirst}`; };
    ok('usually written in kana: これ first', await first('これ') === '此れ これ true' && await first('kore') === '此れ これ true');
    ok('also in English results', await first('coffee') === '珈琲 コーヒー true');
    ok('but not when the kanji was typed', await first('此れ') === '此れ これ false');
    ok('usually written in kanji', await first('たべる') === '食べる たべる false');
  }

  // Previews embedded in the indexes must equal what the full entry gives.
  {
    let checked = 0, different = 0;
    for (const file of ['english/wat_', 'english/eat_', 'kana/た', 'kana/し']) {
      const idx = JSON.parse(fs.readFileSync(path.join(ROOT, `data/index/${file}.json`), 'utf8'));
      for (const [gid, [seq, kanji, reading, gloss, pos, common, kanaFirst]] of Object.entries(idx.p)) {
        const p = require('../search.js').previewOf(await DataStore.entryByGid(Number(gid)));
        checked++;
        if (p.seq !== seq || p.kanji !== (kanji || null) || p.reading !== reading || p.pos !== (pos || null)
          || p.common !== !!common || p.kanaFirst !== !!kanaFirst || !p.gloss.startsWith(gloss.replace(/…$/, ''))) different++;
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
