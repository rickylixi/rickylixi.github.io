const ASSET_MANIFEST = {
  "styles": "/stylesheets/styles.min.css",
  "hash": "4dde519dfd"
};
const HASH = ASSET_MANIFEST?.hash || "v1";
const STATIC_CACHE = `rickylixi-static-${HASH}`;
const RUNTIME_CACHE = `rickylixi-runtime-${HASH}`;
const PAGE_CACHE = `rickylixi-pages-${HASH}`;

const CORE_ASSETS = [
  "/",
  "/stylesheets/styles.min.css",
  "/assets/js/theme.js",
  "/manifest.json",
  "/offline.html",
  "/404.html",
];

function sameOrigin(url) {
  return url.origin === self.location.origin;
}

async function trimCache(name, limit) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  while (keys.length > limit) {
    await cache.delete(keys.shift());
  }
}

function putInCache(request, response, event, name, limit) {
  if (!response?.ok) return;

  event.waitUntil(
    caches.open(name).then(async (cache) => {
      await cache.put(request, response.clone());
      await trimCache(name, limit);
    }).catch(() => undefined),
  );
}

async function networkFirst(request, event) {
  try {
    const response = await fetch(request);
    putInCache(request, response, event, PAGE_CACHE, 10);
    return response;
  } catch {
    return (await caches.match(request))
      || (await caches.match("/"))
      || (await caches.match("/offline.html"));
  }
}

async function staleWhileRevalidate(request, event) {
  const cached = await caches.match(request);
  const network = fetch(request).then((response) => {
    putInCache(request, response, event, RUNTIME_CACHE, 30);
    return response;
  }).catch(() => undefined);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }

  return (await network) || caches.match("/offline.html") || Response.error();
}

async function cacheFirst(request, event) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    putInCache(request, response, event, RUNTIME_CACHE, 30);
    return response;
  } catch {
    return (await caches.match("/offline.html")) || Response.error();
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => Promise.allSettled(CORE_ASSETS.map((url) =>
        fetch(url, { cache: "no-cache" }).then((response) => {
          if (response.ok) return cache.put(url, response.clone());
        }),
      )))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names
        .filter((name) => name.startsWith("rickylixi-")
          && name !== STATIC_CACHE
          && name !== RUNTIME_CACHE
          && name !== PAGE_CACHE)
        .map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET" || !sameOrigin(url)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, event));
  } else if (
    url.pathname.startsWith("/stylesheets/")
    || url.pathname.startsWith("/assets/")
    || url.pathname.startsWith("/image/")
    || url.pathname.startsWith("/javascripts/")
  ) {
    event.respondWith(staleWhileRevalidate(request, event));
  } else {
    event.respondWith(cacheFirst(request, event));
  }
});
