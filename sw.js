// Permite instalar o site e usá-lo sem internet. Só guarda o próprio site e o SQLite,
// nunca os ficheiros que anexas.
const CACHE = 'juntar-v23';
const SQLJS = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.13.0/';
const FILES = [
  './', 'style.css?v=23', 'i18n.js?v=23', 'zip.js?v=23', 'merge.js?v=23', 'backup.js?v=23', 'app.js?v=23', 'pwa.js?v=23',
  'app.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  SQLJS + 'sql-wasm.js', SQLJS + 'sql-wasm.wasm',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  const library = request.url.startsWith(SQLJS);
  if (request.method !== 'GET' || (url.origin !== self.location.origin && !library)) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // A biblioteca nunca muda (a versão está no endereço); o site vem da internet
    // sempre que possível, para as atualizações chegarem.
    const saved = () => cache.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (library) return (await saved()) || fetch(request);
    try {
      const response = await fetch(request);
      if (response.ok && request.mode !== 'navigate') await cache.put(request, response.clone());
      return response;
    } catch (err) {
      const copy = await saved();
      if (copy) return copy;
      throw err;
    }
  })());
});
