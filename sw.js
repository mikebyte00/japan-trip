// Offline: app shell cached up front, trip.json network-first, map files saved on demand.
// CI stamps the commit in here, so each deploy installs a complete fresh shell (pages.yml).
const SHELL = 'shell-v2';
const TILES = 'tiles-v1';
const SHELL_FILES = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/map.js', 'js/card.js', 'js/trip.js',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/pmtiles.js', 'vendor/basemaps.js',
  'tiles/areas.json', 'data/trip.json', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'diary.html', 'diary/charmander.png', 'diary/eevee.png', 'diary/chansey.png', 'diary/flag.png', 'diary/tv.png', 'diary/sun.png', 'diary/books.png', 'diary/hearts.png', 'fonts/caveat-latin-600-normal.woff2',
  'fonts/kaisei-decol-latin-700-normal.woff2', 'fonts/zen-kaku-gothic-new-latin-400-normal.woff2', 'fonts/zen-kaku-gothic-new-latin-700-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => ![SHELL, TILES].includes(k)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.endsWith('.pmtiles')) e.respondWith(tile(e.request));
  else if (e.request.method !== 'GET') return;
  else if (url.pathname.endsWith('/data/trip.json')) e.respondWith(networkFirst(e.request));
  else e.respondWith(cacheFirst(e.request));
});

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  // A weak signal must not hang or blank the app: give up after 3 s and use the saved copy.
  try {
    const res = await fetch(req, { cache: 'no-cache', signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      cache.put(req, res.clone());
      return res;
    }
    return (await cache.match(req)) ?? res;
  } catch {
    return (await cache.match(req)) ?? Response.error();
  }
}

// Shell, glyphs and sprites: cache first. Updates arrive as a whole new SHELL cache,
// never file by file, so the JS modules always match each other.
async function cacheFirst(req) {
  // Any cache: glyphs and sprites saved by "Save for offline" live in TILES.
  const hit = await caches.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
  return res;
}

// PMTiles are read with Range requests; answer them by slicing the saved whole file.
async function tile(req) {
  const hit = await (await caches.open(TILES)).match(req.url, { ignoreMethod: true, ignoreSearch: true });
  if (!hit) return fetch(req);
  const blob = await hit.blob();
  if (req.method === 'HEAD') return new Response(null, { headers: { 'Content-Length': blob.size } });
  const m = /bytes=(\d+)-(\d*)/.exec(req.headers.get('Range') ?? '');
  if (!m) return new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } });
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), blob.size - 1) : blob.size - 1;
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Range': `bytes ${start}-${end}/${blob.size}`,
      'Content-Length': end - start + 1,
      'Content-Type': 'application/octet-stream',
    },
  });
}
