// 퀵샷 AR 오프라인 캐시 — 항상 최신본 우선, 오프라인이면 캐시
const C = 'quickshot-v1';
const FILES = ['./', 'index.html', 'css/quick.css', 'icon.svg', 'manifest.webmanifest', 'js/quick.js', 'js/ar.js', 'js/detector.js', 'js/models.js', 'js/audio.js', 'js/gunsfx.js',
  'lib/three.module.js', 'lib/RoundedBoxGeometry.js', 'lib/tf.min.js', 'lib/coco-ssd.min.js', 'lib/mqtt.min.js', 'lib/model/model.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (new URL(e.request.url).origin !== location.origin || e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request)));
});
