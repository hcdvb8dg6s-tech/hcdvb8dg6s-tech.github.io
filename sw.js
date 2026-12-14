/* 여행 지도 서비스워커
   - 같은 출처의 파일은 네트워크 우선(업데이트 반영), 실패 시 캐시
   - 지도 타일 · Nominatim · Photon 응답은 캐시하지 않음
*/
var CACHE = 'travel-map-v13';
var ASSETS = [
  './',
  './index.html',
  './style.css?v=1.1.10',
  './app.js?v=1.1.10',
  './manifest.webmanifest?v=1.1.10',
  './icon-192.png?v=1.1.10',
  './icon-512.png?v=1.1.10',
  './icon-64.png?v=1.1.10',
  './apple-touch-icon.png?v=1.1.10'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(ASSETS).catch(function () {});
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;  // 타일·지오코딩은 건드리지 않음

  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic') {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return new Response('', { status: 504, statusText: 'offline' });
      });
    })
  );
});
