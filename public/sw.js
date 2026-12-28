const CACHE = 'the-mafias-v1';
const FILES = [
  '/', '/manifest.json',
  '/assets/hero.jpg', '/assets/sleep.jpg', '/assets/mafia.jpg',
  '/assets/friend_zone.jpg', '/assets/doctor.jpg', '/assets/martian.jpg',
  '/assets/slay.jpg', '/assets/cubic.jpg', '/assets/timmy.jpg',
  '/assets/spiritual_eye.jpg', '/assets/vengeful.jpg'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('fetch', e => {
  if (e.request.url.includes('/socket.io/')) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
