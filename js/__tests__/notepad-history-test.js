const fs = require('fs');
const path = require('path');
const Notepad = require('../notepad.js');
const ViewHistory = require('../history.js');

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, v),
  };
}

let pass = 0, fail = 0;
function ok(desc, cond) {
  if (cond) pass++;
  else { fail++; console.error(`FAIL: ${desc}`); }
}

// --- Notepad ---
{
  const np = Notepad.create(memStorage());
  ok('empty list initially', np.list().length === 0);
  const entry = { seq: '1358280', shard: 'た', kanji: '食べる', reading: 'たべる', gloss: 'to eat' };
  np.save(entry, ['verb', 'food']);
  ok('saved entry appears', np.list().length === 1);
  ok('isSaved true', np.isSaved('1358280', 'た'));
  ok('isSaved false for other entry', !np.isSaved('999', 'あ'));
  np.addTag('1358280', 'た', 'jlpt-n5');
  ok('tag added', np.list()[0].tags.includes('jlpt-n5'));
  ok('allTags includes all three', np.allTags().length === 3);
  np.removeTag('1358280', 'た', 'food');
  ok('tag removed', !np.list()[0].tags.includes('food'));
  ok('byTag finds it', np.byTag('verb').length === 1);
  ok('byTag misses unrelated', np.byTag('nonexistent').length === 0);
  ok('still saved when a data update files the word elsewhere', np.isSaved('1358280', 'だ'));
  np.remove('1358280', 'た');
  ok('removed', np.list().length === 0);
}

// --- History ---
{
  const h = ViewHistory.create(memStorage(), 3);
  h.record({ kind: 'word', seq: '1', shard: 'あ', kanji: '愛', reading: 'あい', gloss: 'love' });
  h.record({ kind: 'kanji', char: '食' });
  h.record({ kind: 'word', seq: '2', shard: 'か', kanji: '海', reading: 'うみ', gloss: 'sea' });
  ok('3 entries, most recent first', h.list().length === 3 && h.list()[0].kind === 'word' && h.list()[0].seq === '2');
  h.record({ kind: 'word', seq: '1', shard: 'あ', kanji: '愛', reading: 'あい', gloss: 'love' });
  ok('revisit moves to front without duplicating', h.list().length === 3 && h.list()[0].seq === '1');
  h.record({ kind: 'word', seq: '3', shard: 'さ', kanji: '桜', reading: 'さくら', gloss: 'cherry blossom' });
  ok('cap enforced at max=3', h.list().length === 3);
  h.clear();
  ok('clear empties', h.list().length === 0);
}

// --- full or blocked storage ---
{
  const word = { seq: '1358280', shard: 'た', kanji: '食べる', reading: 'たべる', gloss: 'to eat' };
  const full = memStorage();
  const np = Notepad.create(full);
  ok('saving reports success', np.save(word, ['verb']) === true && np.addTag('1358280', 'た', 'food') === true);
  full.setItem = () => { throw new Error('QuotaExceededError'); };
  ok('and failure', !np.save({ ...word, seq: '1' }, []) && !np.addTag('1358280', 'た', 'x') && !np.removeTag('1358280', 'た', 'verb') && !np.remove('1358280', 'た'));
  ok('which leaves the notepad as it was', np.list().length === 1 && np.list()[0].tags.join() === 'verb,food');

  const refusing = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  const h = ViewHistory.create(refusing);
  let threw = false;
  try { h.record({ kind: 'kanji', char: '食' }); } catch (e) { threw = true; }
  ok('history.record survives a full storage', !threw);
  try { h.clear(); } catch (e) { threw = true; }
  ok('and so does history.clear', !threw);
  const s = require('../settings.js').create(refusing);
  s.set({ theme: 'dark' });
  ok('settings keep working for the session', s.get().theme === 'dark' && s.get().romajiInput === true);
}

// --- a browser that blocks storage throws as soon as it is looked at ---
{
  const window = { get localStorage() { throw new Error('SecurityError'); } };
  const loaded = ['notepad', 'history', 'settings'].map((name) => {
    const self = {};
    try { new Function('module', 'self', 'window', fs.readFileSync(path.join(__dirname, `../${name}.js`), 'utf8'))(undefined, self, window); } catch (e) { return null; }
    return Object.values(self)[0];
  });
  ok('the modules still load', loaded.every(Boolean));
  if (loaded.every(Boolean)) {
    const [np, h, s] = loaded.map((m) => m.create());
    ok('and are empty', np.list().length === 0 && h.list().length === 0);
    s.set({ theme: 'dark' });
    ok('settings last for the session', s.get().theme === 'dark');
  }
}

console.log(`notepad+history: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
