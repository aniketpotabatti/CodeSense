// The production build supplies the exact set of public assets for this release.
const prefix = "codesense-shell-";
const cacheName = prefix + "CACHE_VERSION";
const paths = new Set(["ASSET_LIST"]);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...paths].map(path => new Request(path, {
      credentials: "omit", cache: "reload", redirect: "error",
    })));
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.search || !paths.has(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    if (url.pathname === "/") {
      try { return await fetch(request); } catch {
        const shell = await cache.match("/");
        return shell || Response.error();
      }
    }
    return (await cache.match(url.pathname)) || fetch(request);
  })());
});
