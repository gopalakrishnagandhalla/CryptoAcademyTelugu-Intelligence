// Offline shell: pages and assets come from cache when the network is down; market data is always fetched live.
const CACHE = 'cat-v26';
const SHELL = ['index.html', 'tools.html', 'gate.html', 'futures.html', 'market.html', 'scanners.html', 'smc.html', 'coin.html', 'calculators.html', 'lab.html', 'record.html', 'journal.html', 'risk.html', 'assets/style.css', 'assets/bitget.js', 'assets/engine.js', 'assets/analysis.js', 'assets/scanners.js', 'assets/smc.js', 'assets/chart.js', 'assets/i18n.js', 'assets/core.js', 'assets/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // revalidate with the server (cheap 304) so a new deploy shows at once, not after the 10-minute HTTP cache
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request, {ignoreSearch: true})));
});
