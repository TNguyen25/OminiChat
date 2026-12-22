'use strict';
const VERSION = 'omnichat-v78';
const SHELL = ['/', '/tokens.css', '/fonts.css', '/app.css', '/app.js', '/features.js', '/icon-set.js', '/i18n.js', '/flags/gb.svg', '/flags/vn.svg', '/i18n-en.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Mạng trước, cache dự phòng (giúp mở được app khi mất mạng). Không bao giờ cache API.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || req.headers.has('range')) return;
  if (/^\/(api|public|webhook|oauth|ws|w)(\/|$)/.test(url.pathname)) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.status === 200) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/') : Response.error()))));
});

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { /* bỏ qua */ }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Đang mở app và nhìn thấy thì không cần thông báo hệ thống.
    if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(data.title || 'Tin nhắn mới', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.tag,
      renotify: true,
      data: { conversationId: data.conversationId },
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = e.notification.data?.conversationId;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.length) {
      const w = wins[0];
      await w.focus();
      if (id) w.postMessage({ type: 'open-conv', id });
    } else {
      await self.clients.openWindow(id ? `/chat/${id}` : '/');
    }
  })());
});
