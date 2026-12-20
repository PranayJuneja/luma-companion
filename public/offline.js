if (typeof files !== "undefined") {
  self.addEventListener("install", (e) =>
    e.waitUntil(
      caches
        .open(CACHE)
        .then((c) => c.addAll(files))
        .then(() => self.skipWaiting()),
    ),
  );
  self.addEventListener("activate", (e) =>
    e.waitUntil(
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((x) => x.startsWith("luma-") && x !== CACHE)
              .map((x) => caches.delete(x)),
          ),
        )
        .then(() => self.clients.claim()),
    ),
  );
  self.addEventListener("fetch", (e) => {
    const u = new URL(e.request.url);
    if (u.origin === location.origin && files.includes(u.pathname))
      e.respondWith(
        caches
          .open(CACHE)
          .then((c) => c.match(u.pathname))
          .then((r) => r || fetch(e.request)),
      );
  });
}
