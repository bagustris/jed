// Runs the real sw.js against a fake CacheStorage and server.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '../..');
const ORIGIN = 'https://example.org/jed/';
const source = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const CORE = eval(/CORE_ASSETS = (\[[^\]]*\])/.exec(source)[1]);

let pass = 0, fail = 0;
function ok(desc, cond) {
  if (cond) pass++;
  else { fail++; console.error(`FAIL: ${desc}`); }
}

const href = (request) => new URL(request.url || request, ORIGIN).href;

let server = null; // url -> body, null when offline
let requested = [];
async function fetchFake(request) {
  requested.push(href(request));
  if (!server) throw new TypeError('offline');
  const body = server(href(request));
  return new Response(body === undefined ? 'not found' : body, { status: body === undefined ? 404 : 200 });
}

class FakeCache {
  constructor() { this.files = new Map(); }
  async keys() { return [...this.files.keys()]; }
  find(request, { ignoreSearch } = {}) {
    const plain = (url) => (ignoreSearch ? url.split('?')[0] : url);
    return [...this.files.keys()].find((url) => plain(url) === plain(href(request)));
  }
  async match(request, options) { return this.files.get(this.find(request, options))?.clone(); }
  async put(request, response) { this.files.set(href(request), response); }
  async delete(request, options) { return this.files.delete(this.find(request, options)); }
  async addAll(requests) {
    const responses = await Promise.all(requests.map(fetchFake));
    if (responses.some((r) => !r.ok)) throw new TypeError('addAll failed');
    requests.forEach((r, i) => this.files.set(href(r), responses[i]));
  }
}
let stores = new Map();
const caches = {
  open: async (name) => { if (!stores.has(name)) stores.set(name, new FakeCache()); return stores.get(name); },
  keys: async () => [...stores.keys()],
  delete: async (name) => stores.delete(name),
};

// A service worker of the given release.
function worker(release, dataVersion, build) {
  const handlers = {};
  const self = {
    addEventListener: (type, handler) => { handlers[type] = handler; }, skipWaiting() {}, clients: { claim() {} },
    location: new URL(ORIGIN), JED_DATA_VERSION: dataVersion, JED_WORDS_BUILD: build,
  };
  const FakeRequest = function (url) { this.url = href(url); };
  vm.runInNewContext(source.replace(/CACHE_VERSION = '.*'/, `CACHE_VERSION = 'jed-v${release}'`),
    { self, caches, fetch: fetchFake, importScripts() {}, URL, Request: FakeRequest, Response, Promise });
  const dispatch = async (type, extra) => {
    const waiting = [];
    let response;
    handlers[type]({ ...extra, waitUntil: (p) => waiting.push(p), respondWith: (p) => { response = p; } });
    const answer = await response;
    await Promise.all(waiting);
    return answer;
  };
  return {
    install: async () => { await dispatch('install'); await dispatch('activate'); },
    get: async (url) => (await dispatch('fetch', { request: { url: href(url), method: 'GET' } })).text(),
  };
}
const failed = (promise) => promise.then(() => false, () => true);
// Every shell file says which release it is from; data files say their version and build.
const site = (release, build) => (url) => {
  const file = url.slice(ORIGIN.length).split('?')[0];
  return CORE.map((f) => (f === '.' ? '' : f)).includes(file) ? release : JSON.stringify({ b: build, release });
};

async function main() {
  ok('every script in index.html is precached', [...fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/<script src="([^"]+)"/g)].every(([, src]) => CORE.includes(src)));
  ok('every precached file exists', CORE.every((f) => fs.existsSync(path.join(ROOT, f))));

  // --- an update that fails must not touch the installed release ---
  server = site('1', 'b1');
  const first = worker('1', 'd1', 'b1');
  await caches.open('kanji-drill-v1'); // another app on this origin
  await first.install();
  server = (url) => (url.endsWith('js/app.js') ? undefined : site('2', 'b1')(url));
  ok('a failed download fails the installation', await failed(worker('2', 'd1', 'b1').install()));
  server = site('2', 'b1');
  requested = [];
  const shell = await Promise.all(CORE.map((f) => first.get(f)));
  ok('the old release stays complete, without a file of the new one', shell.every((body) => body === '1'));
  ok('and is not requested again', requested.length === 0);
  server = null;
  ok('it also works offline', await first.get('js/app.js') === '1');

  // --- a data release keeps what was downloaded ---
  server = site('1', 'b1');
  await first.get('data/entries/000.json?v=d1');
  await first.get('data/kanji/00.json?v=d1');
  await first.get('data/kanji/01.json?v=d1');
  server = site('3', 'b1');
  const third = worker('3', 'd3', 'b1');
  await third.install();
  ok('the old shell is deleted, other apps are left alone', !stores.has('jed-v1') && stores.has('jed-v3') && stores.has('kanji-drill-v1'));
  server = null;
  ok('offline: words looked up before the update', JSON.parse(await third.get('data/entries/000.json?v=d3')).release === '1');
  ok('offline: a file never downloaded', await failed(third.get('data/entries/001.json?v=d3')));
  server = site('3', 'b1');
  ok('online: the new version', JSON.parse(await third.get('data/entries/000.json?v=d3')).release === '3');
  ok('which replaces the old copy', (await stores.get('jed-data-d1').keys()).length === 2);
  server = null;
  ok('and is there offline', JSON.parse(await third.get('data/entries/000.json?v=d3')).release === '3');

  // --- unless the words are numbered differently ---
  server = site('4', 'b2');
  const fourth = worker('4', 'd4', 'b2');
  await fourth.install();
  server = null;
  ok('word files of another build are not used', await failed(fourth.get('data/entries/000.json?v=d4')));
  ok('kanji files are', JSON.parse(await fourth.get('data/kanji/00.json?v=d4')).release === '1');
  server = site('4', 'b2');
  await fourth.get('data/kanji/00.json?v=d4');
  await fourth.get('data/kanji/01.json?v=d4');
  await worker('5', 'd4', 'b2').install();
  ok('an old data cache goes when it is empty', !stores.has('jed-data-d1') && stores.has('jed-data-d3') && stores.has('jed-data-d4'));

  console.log(`sw: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
