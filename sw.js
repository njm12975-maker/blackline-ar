// 오프라인 캐시 (AI 모델 가중치와 시그널링 서버는 온라인 필요)
const C = 'blackline-v10';
const FILES = ['./', 'index.html', 'css/style.css', 'manifest.webmanifest', 'icon.svg',
  'js/main.js', 'js/ar.js', 'js/audio.js', 'js/data.js', 'js/detector.js', 'js/enemies.js', 'js/gun.js', 'js/hud.js', 'js/models.js', 'js/modes.js', 'js/net.js', 'js/scene.js', 'js/xr.js', 'js/gunsfx.js', 'js/music.js', 'lib/RoundedBoxGeometry.js',
  'lib/three.module.js', 'lib/tf.min.js', 'lib/coco-ssd.min.js', 'lib/mqtt.min.js', 'lib/model/model.json'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  // 항상 서버에 최신본 확인(no-cache) → 업데이트가 바로 반영됨, 오프라인이면 캐시 사용
  const req = e.request;
  const net = req.mode === 'navigate' ? fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(new Request(req, { cache: 'no-cache' }));
  e.respondWith(net.then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});
