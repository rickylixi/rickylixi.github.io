const VERSION = "5fe2e78ab2";
const STATIC = `rickylixi-static-${VERSION}`;
const RUNTIME = `rickylixi-runtime-${VERSION}`;
const PAGES = `rickylixi-pages-${VERSION}`;
const CORE = ["/", "/offline.html", "/404.html", "/stylesheets/styles.min.css", "/assets/js/site.js"];

self.addEventListener("install", event => {
  // Install a complete offline shell before replacing the previous worker.
  event.waitUntil(caches.open(STATIC)
    .then(cache => cache.addAll(CORE.map(url => new Request(url, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names
      .filter(name => name.startsWith("rickylixi-") && ![STATIC, RUNTIME, PAGES].includes(name))
      .map(name => caches.delete(name))))
    .then(() => self.clients.claim()));
});

async function store(name, request, copy, limit) {
  const cache = await caches.open(name);
  await cache.put(request, copy);
  if (!limit) return;
  const keys = await cache.keys();
  if (keys.length > limit) {
    await Promise.all(keys.slice(0, keys.length - limit).map(key => cache.delete(key)));
  }
}

async function refresh(event, name, limit) {
  const response = await fetch(event.request);
  if (response.ok) {
    // Clone before returning the body to the browser. Cache failures are non-fatal.
    event.waitUntil(store(name, event.request, response.clone(), limit).catch(() => {}));
  }
  return response;
}

async function navigate(event) {
  try {
    return await refresh(event, PAGES, 10);
  } catch {
    // Prefer the most recently visited homepage over the installation snapshot.
    return await caches.match(event.request, { cacheName: PAGES })
      || await caches.match(event.request, { cacheName: STATIC })
      || caches.match("/offline.html", { cacheName: STATIC });
  }
}

async function asset(event, versioned) {
  const name = versioned ? STATIC : RUNTIME;
  const cached = await caches.match(event.request, { cacheName: name });
  if (!cached) return refresh(event, name, versioned ? 0 : 30);
  if (!versioned) event.waitUntil(refresh(event, name, 30).catch(() => {}));
  return cached;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  const { origin, pathname, search } = new URL(request.url);
  if (request.method !== "GET" || origin !== self.location.origin || request.headers.has("range")) return;
  if (/\.(?:pdf|xml)$/i.test(pathname) || ["/robots.txt", "/manifest.json"].includes(pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(navigate(event));
  } else if (/^\/(?:stylesheets|assets|image)\//.test(pathname)) {
    // Only build-hashed URLs can skip revalidation. Keep arbitrary queries bounded.
    const versioned = !search && (pathname === "/stylesheets/styles.min.css" || /^\/assets\/js\/[^/]+\.js$/.test(pathname));
    event.respondWith(asset(event, versioned));
  }
});
