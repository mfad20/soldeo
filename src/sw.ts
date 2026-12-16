/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute, setCatchHandler } from 'workbox-routing';
import { NetworkOnly } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope;

// Seule la coque de l'application est mise en cache. Les données (API Supabase, Edge Functions)
// passent toujours par le réseau : aucun solde ni montant n'est conservé par le service worker.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

registerRoute(({ url }) => /^\/(rest|auth|functions|storage|realtime)\/v1\//.test(url.pathname), new NetworkOnly());
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

setCatchHandler(async ({ request }) => {
  if (request.destination === 'document') {
    const cached = await caches.match('/offline.html', { ignoreSearch: true });
    if (cached) return cached;
  }
  return Response.error();
});

self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting();
});

interface PushPayload { title?: string; body?: string; url?: string; tag?: string }

self.addEventListener('push', (event) => {
  let data: PushPayload;
  try { data = (event.data?.json() ?? {}) as PushPayload; } catch { data = { body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(data.title ?? 'Soldeo', {
    body: data.body ?? '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: data.tag,
    data: { url: data.url && data.url.startsWith('/') ? data.url : '/app/notifications' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url: string }).url;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) { await c.navigate(url); return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});
