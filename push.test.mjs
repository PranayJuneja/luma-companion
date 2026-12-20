import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

test("service worker resolves opaque push and only accepts current actions", async () => {
  const listeners = {},
    messages = [],
    notifications = [];
  const client = {
    url: "https://example.com/",
    postMessage: (m) => messages.push(m),
    focus: async () => {},
  };
  const self = {
    addEventListener: (name, fn) => (listeners[name] = fn),
    clients: { matchAll: async () => [client] },
    registration: {
      showNotification: async (title, opt) =>
        notifications.push({ title, ...opt }),
    },
  };
  const script = readFileSync(
    new URL("./public/sw.js", import.meta.url),
    "utf8",
  );
  const ctx = vm.createContext({
    self,
    importScripts: () => {},
    URL,
    URLSearchParams,
  });
  vm.runInContext(script, ctx);
  const job = {
    id: "sample",
    title: "Luma",
    body: "Check",
    at: Date.now(),
    actions: [{ action: "change", title: "Changed now" }],
  };
  ctx.lookup = async (token) => (token === "current" ? job : null);
  const dispatch = (name, event) =>
    new Promise((resolve, reject) =>
      listeners[name]({ ...event, waitUntil: (p) => p.then(resolve, reject) }),
    );
  for (const token of ["old", "current"])
    await dispatch("push", { data: { json: () => ({ token }) } });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].body, "Check");
  for (const action of ["change", "snooze"])
    await dispatch("notificationclick", {
      notification: { ...notifications[0], close() {} },
      action,
    });
  assert.equal(messages[0].action, "change");
  assert.equal(messages[0].id, "sample");
  assert.equal(messages[1].action, "open");
  assert.equal(listeners.notificationclose, undefined);
});
