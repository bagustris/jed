// CACHE_VERSION is stamped by scripts/bump-version.py on every release.
const CACHE_VERSION = 'jed-v2026-12-30.1';
importScripts('js/data-version.js'); // sets self.JED_DATA_VERSION

// Dictionary data has its own cache, named after the data it holds: an app
// release must not throw away what the user has already downloaded.
const DATA_PREFIX = 'jed-data-';
const DATA_CACHE = DATA_PREFIX + self.JED_DATA_VERSION;
// Every app on this origin shares CacheStorage: only ever delete our own caches.
const CACHE_PREFIX = 'jed-';

// Only the app shell + the two small tables needed immediately (romaji-kana
// conversion, radical picker) are precached. The rest of data/ is well over
// 100 MB and is cached as it gets used -- never list it here.
const CORE_ASSETS = [
  '.',
  'index.html',
  'style.css',
  'manifest.json',
  'CHANGELOG.md',
  'js/data-version.js',
  'js/kana-convert.js',
  'js/data-loader.js',
  'js/conjugation.js',
  'js/deinflect.js',
  'js/search.js',
  'js/radicals.js',
  'js/components.js',
  'js/notepad.js',
  'js/history.js',
  'js/settings.js',
  'js/app.js',
  'data/kana-romaji.json',
  'data/radicals.json',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the HTTP cache so a new release never precaches
  // stale copies of its own files.
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE_ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
  );
  self.skipWaiting();
});

// Newest first: the caches of earlier data versions.
async function olderDataCaches() {
  const names = await caches.keys();
  return names.filter((name) => name.startsWith(DATA_PREFIX) && name !== DATA_CACHE).reverse();
}

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(CACHE_PREFIX) && !name.startsWith(DATA_PREFIX) && name !== CACHE_VERSION) await caches.delete(name);
    }
    // Older data stays as the offline copy until it has been fetched again.
    for (const name of await olderDataCaches()) {
      if (!(await (await caches.open(name)).keys()).length) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// The copy of a data file from before the last data release, for use offline.
// Word files of another build number the words differently, so those are no use.
async function olderCopy(request) {
  for (const name of await olderDataCaches()) {
    const copy = await (await caches.open(name)).match(request, { ignoreSearch: true });
    if (!copy) continue;
    if (!/\/data\/(entries|index)\//.test(request.url)) return copy;
    if ((await copy.clone().json()).b === self.JED_WORDS_BUILD) return copy;
  }
  return null;
}

async function storeData(request, response) {
  await (await caches.open(DATA_CACHE)).put(request, response);
  for (const name of await olderDataCaches()) await (await caches.open(name)).delete(request, { ignoreSearch: true });
}

// Data URLs carry ?v=<data version> (js/data-loader.js), so what a URL returns
// never changes: once cached, the network isn't involved again.
async function dataFile(event) {
  const cached = await (await caches.open(DATA_CACHE)).match(event.request);
  if (cached) return cached;
  let response;
  try {
    response = await fetch(event.request);
  } catch (e) {
    const older = await olderCopy(event.request);
    if (older) return older;
    throw e;
  }
  // Best effort, and not worth making the page wait for: storage may be full.
  if (response.ok) event.waitUntil(storeData(event.request, response.clone()).catch(() => {}));
  return response;
}

// Everything else belongs to one release, like the cache it is in. Refreshing
// single files here could mix two releases: a new app.js without the module it
// needs, if the update as a whole failed.
async function shellFile(event) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok) event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
  return response;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // The browser's own update detection must always see the real sw.js.
  if (url.pathname.endsWith('/sw.js')) return;

  const dataVersion = url.searchParams.get('v');
  if (dataVersion === self.JED_DATA_VERSION) event.respondWith(dataFile(event));
  // A page still running another release: don't cache what it gets.
  else if (!dataVersion) event.respondWith(shellFile(event));
});
