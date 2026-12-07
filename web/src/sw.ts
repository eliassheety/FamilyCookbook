/// <reference lib="webworker" />
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { clientsClaim } from 'workbox-core';
import { set } from 'idb-keyval';
import { SHARE_KEY, inferAudioMime, isPdfFile, type SharedPayload } from './lib/shareInbox';

declare const self: ServiceWorkerGlobalScope;

self.skipWaiting();
clientsClaim();

// ── Android Web Share Target: POST /share-target ──
// Registered before workbox routes so it wins. Stashes everything in IndexedDB
// and sends the user to the import page, which picks it up.
self.addEventListener('fetch', (event: FetchEvent) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share-target') return;
  event.respondWith(
    (async () => {
      try {
        const form = await event.request.formData();
        // Materialise the bytes now: File handles of the share POST can't be read later from IndexedDB on some phones.
        const rawImages = form.getAll('images').filter((f): f is File => f instanceof File && f.size > 0);
        const rawPdfs = [
          ...form.getAll('pdfs').filter((f): f is File => f instanceof File && f.size > 0),
          ...rawImages.filter((f) => isPdfFile(f.type, f.name)),
        ];
        const files = await Promise.all(
          rawImages
            .filter((f) => !isPdfFile(f.type, f.name))
            .map(async (f) => new Blob([await f.arrayBuffer()], { type: f.type || (/\.(heic|heif)$/i.test(f.name) ? 'image/heic' : '') })),
        );
        const pdfFiles = await Promise.all(
          rawPdfs.map(async (f) => new Blob([await f.arrayBuffer()], { type: 'application/pdf' })),
        );
        const audioFiles = await Promise.all(
          form
            .getAll('audio')
            .filter((f): f is File => f instanceof File && f.size > 0)
            .map(async (f) => new Blob([await f.arrayBuffer()], { type: inferAudioMime(f.type, f.name) })),
        );
        const str = (k: string) => {
          const v = form.get(k);
          return typeof v === 'string' && v.trim() ? v.trim() : undefined;
        };
        const payload: SharedPayload = {
          title: str('title'),
          text: str('text'),
          url: str('url'),
          files,
          ...(pdfFiles.length ? { pdfFiles } : {}),
          ...(audioFiles.length ? { audioFiles } : {}),
          at: Date.now(),
        };
        await set(SHARE_KEY, payload);
      } catch (e) {
        console.error('share-target failed', e);
      }
      return Response.redirect('/import?shared=1', 303);
    })(),
  );
});

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// App shell for all navigations (SPA), except Firebase-reserved and API paths.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/__\//, /^\/api\//] }));

// Firebase config so the app can start offline.
registerRoute(({ url }) => url.pathname === '/__/firebase/init.json', new NetworkFirst({ cacheName: 'firebase-config', networkTimeoutSeconds: 3 }));

// Recipe photos from Cloud Storage: download URLs carry a token and never change for a given file version.
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    (url.hostname === 'firebasestorage.googleapis.com' || (url.hostname.endsWith('.firebasestorage.app') && url.pathname.includes('/o/'))),
  new CacheFirst({
    cacheName: 'recipe-photos',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 400, maxAgeSeconds: 60 * 24 * 3600, purgeOnQuotaError: true }),
    ],
  }),
);
