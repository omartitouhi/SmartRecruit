/*
 * FE-UI-03: shows a clear page when the application is opened without network. Nothing else is cached here: API answers
 * always come from the server, so they are never out of date, and the browser already keeps the hashed assets.
 * Change the name when offline.html changes.
 */
const CACHE = 'smartrecruit-offline-1';
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(new Request(OFFLINE, { cache: 'reload' }))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

/* BE-NOTIF-03: the message of an in-app notification, and the page it opens. */
self.addEventListener('push', (event) => {
  const { message, link } = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification('SmartRecruit', { body: message ?? '', icon: '/icons/icon-192.png', data: { link } }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.link ?? '/', self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then(async ([page]) => {
      if (!page) return self.clients.openWindow(url);
      await page.focus();
      return page.navigate(url);
    }),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()));
});
