/* 여행 지도 서비스워커
   - 같은 출처의 파일은 네트워크 우선(업데이트 반영), 실패 시 캐시
   - places.json · shopping.json 은 비서가 담아 둔 장소·살 것 목록 — 캐시에만 남겨 두고(오프라인용)
     ?_t= 로 새로고침한 요청은 캐시에 쌓지 않는다
   - 지도 타일 · Nominatim · Photon 응답은 캐시하지 않음
*/
var CACHE = 'travel-map-v18';
var ASSETS = [
  './',
  './index.html',
  './style.css?v=1.1.15',
  './app.js?v=1.1.15',
  './manifest.webmanifest?v=1.1.15',
  './places.json',
  './shopping.json',
  './icon-192.png?v=1.1.15',
  './icon-512.png?v=1.1.15',
  './icon-64.png?v=1.1.15',
  './apple-touch-icon.png?v=1.1.15'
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

  // 비서 장소 목록은 열 때마다 ?_t=시각 으로 새로 받는다 — 캐시에 쌓이지 않게 통과시킨다
  var bust = url.searchParams && url.searchParams.has('_t');

  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'basic' && !bust) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./index.html');
        if (bust) return caches.match(url.pathname);   // 쿼리만 다른 캐시본
        return new Response('', { status: 504, statusText: 'offline' });
      });
    })
  );
});
