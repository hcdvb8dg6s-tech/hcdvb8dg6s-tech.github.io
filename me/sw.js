/* 나에 대한 기록 서비스워커 (/me/ 전용 · scope: /me/)
   - 같은 출처의 파일은 네트워크 우선(업데이트 반영), 실패 시 캐시
   - /me/ 바깥(루트의 여행 지도 등) 요청은 건드리지 않음
   - 캐시 정리는 이 앱의 my-archive- 접두사 캐시만
*/
var CACHE = 'my-archive-v1';
var ASSETS = [
  './',
  './index.html',
  './style.css?v=1.0.0',
  './app.js?v=1.0.0',
  './manifest.webmanifest?v=1.0.0',
  './icon-192.png?v=1.0.0',
  './icon-512.png?v=1.0.0',
  './icon-64.png?v=1.0.0',
  './apple-touch-icon.png?v=1.0.0'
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
      return Promise.all(keys.filter(function (k) {
        return k !== CACHE && k.indexOf('my-archive-') === 0;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;            // GitHub API 등 바깥 요청은 그대로
  if (url.pathname.indexOf('/me/') !== 0) return;             // /me/ 밖은 내 일이 아님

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
