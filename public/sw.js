importScripts("/offline.js");
function lookup(token) {
  return new Promise((resolve) => {
    const req = indexedDB.open("luma-notifications");
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("state")) {
        db.close();
        resolve(null);
        return;
      }
      const read = db.transaction("state").objectStore("state").get("jobs");
      read.onerror = () => resolve(null);
      read.onsuccess = () =>
        resolve(read.result?.find((j) => j.token === token));
      db.close();
    };
  });
}
self.addEventListener("push", (event) =>
  event.waitUntil(
    (async () => {
      const token = event.data.json().token;
      const job = await lookup(token);
      if (!job || Date.now() > job.at + 300000) return;
      const options = {
        body: job.body,
        icon: "/192.png",
        tag: token,
        data: { token },
        actions: job.actions,
      };
      try {
        await self.registration.showNotification(job.title, options);
      } catch {
        delete options.actions;
        await self.registration.showNotification(job.title, options);
      }
    })(),
  ),
);
self.addEventListener("notificationclick", (event) =>
  event.waitUntil(
    (async () => {
      event.notification.close();
      const job = await lookup(event.notification.data?.token);
      const action = job?.actions?.some((a) => a.action === event.action)
        ? event.action
        : "open";
      const id = job?.id || "";
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const app = windows.find((c) => new URL(c.url).pathname === "/");
      if (app) {
        app.postMessage({ action, id });
        await app.focus();
      } else
        await self.clients.openWindow(
          "/?" + new URLSearchParams({ action, id }),
        );
    })(),
  ),
);
