// CACHE_VERSION is stamped by scripts/bump-version.py on every release.
const CACHE_VERSION = 'jed-v2026-12-24.1';
importScripts('js/data-version.js'); // sets self.JED_DATA_VERSION

// Dictionary data has its own cache, named after the data it holds: an app
// release must not throw away what the user has already downloaded.
const DATA_CACHE = `jed-data-${self.JED_DATA_VERSION}`;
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

self.addEventListener('activate', (event) => {
  const keep = [CACHE_VERSION, DATA_CACHE];
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && !keep.includes(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Data URLs carry ?v=<data version> (js/data-loader.js), so what a URL returns
// never changes: once cached, the network isn't involved again.
async function cacheFirst(event) {
  const cache = await caches.open(DATA_CACHE);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  // Best effort, and not worth making the page wait for: storage may be full.
  if (response.ok) event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
  return response;
}

// Everything else: answer from cache, refresh the cache in the background.
async function staleWhileRevalidate(event) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(event.request);
  const network = fetch(event.request)
    .then((response) => {
      if (response.ok) event.waitUntil(cache.put(event.request, response.clone()).catch(() => {}));
      return response;
    })
    .catch(() => null);
  event.waitUntil(network); // outlives the response when that came from cache
  return cached || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // The browser's own update detection must always see the real sw.js.
  if (url.pathname.endsWith('/sw.js')) return;

  const dataVersion = url.searchParams.get('v');
  if (dataVersion === self.JED_DATA_VERSION) event.respondWith(cacheFirst(event));
  // A page still running another release: don't cache what it gets.
  else if (!dataVersion) event.respondWith(staleWhileRevalidate(event));
});
