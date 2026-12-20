import { ConvexHttpClient } from "convex/browser";
import { createStore, get, set, update } from "idb-keyval";
import { api } from "./convex/_generated/api.js";

const url = import.meta.env.VITE_CONVEX_URL;
const publicKey = import.meta.env.VITE_VAPID_PUBLIC;
const client = url && new ConvexHttpClient(url);
let store;
const storage = () => (store ??= createStore("luma-notifications", "state"));
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
const supported = () =>
  window.isSecureContext &&
  "Notification" in window &&
  "serviceWorker" in navigator &&
  "PushManager" in window;
const ready = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error("Reopen Luma and retry notifications.")),
        8000,
      ),
    ),
  ]);
export async function pushStatus() {
  if (!supported() || !client || !publicKey) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (
    Notification.permission !== "granted" ||
    !(await get("secret", storage()))
  )
    return "disabled";
  return (
    (await navigator.serviceWorker.getRegistration())?.pushManager
      .getSubscription()
      .then((sub) => (sub ? "enabled" : "disabled")) ?? "disabled"
  );
}
export async function enablePush() {
  if (!supported())
    throw new Error(
      "Use HTTPS. On iPhone, add Luma to your Home Screen and open it there.",
    );
  if (!client || !publicKey) throw new Error("Push service is not configured.");
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error("Allow notifications in your browser or device settings.");
  const reg = await ready();
  if (!(await reg.pushManager.getSubscription()))
    await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey,
    });
  await update("secret", (old) => old || random(), storage());
  await syncPush([]);
  return "enabled";
}
let queue = Promise.resolve();
function serialize(task) {
  const run = () =>
    navigator.locks ? navigator.locks.request("luma-scheduling", task) : task();
  queue = queue.then(run, run);
  return queue;
}
async function publish(jobs, disable = false) {
  const secret = await get("secret", storage());
  if (!secret) {
    if (disable) return;
    throw new Error("Enable notifications first.");
  }
  const reg = await ready();
  const subscription = await reg.pushManager.getSubscription();
  if (!disable && !subscription)
    throw new Error("Re-enable notifications on this device.");
  const { endpoint, keys } = subscription?.toJSON() || {};
  const old = (await get("jobs", storage())) || [];
  const now = Date.now();
  const next = jobs
    .filter((j) => j.at > now)
    .map((j) => ({
      ...j,
      token: old.find((o) => o.id === j.id && o.at === j.at)?.token || random(),
    }));
  const recent = old.filter(
    (o) =>
      o.at <= now && o.at > now - 300000 && !next.some((n) => n.id === o.id),
  );
  const test = old.find((j) => j.id === "test" && j.at > now);
  if (!disable && test && !next.some((j) => j.id === "test")) next.push(test);
  await set("jobs", disable ? [] : [...next, ...recent], storage());
  let revision;
  await update(
    "revision",
    (v) => (revision = Math.max(now, (v || 0) + 1)),
    storage(),
  );
  if (disable) await subscription?.unsubscribe();
  try {
    await client.mutation(api.push.replace, {
      secret,
      revision,
      sub: disable ? null : { endpoint, keys },
      jobs: next.map(({ token, at }) => ({ token, at })),
    });
  } catch {
    throw new Error(
      "Alerts pending sync. Reconnect and retry. Previous reminders may still arrive.",
    );
  }
  if (disable) await set("secret", null, storage());
}
export function syncPush(jobs) {
  return serialize(() => publish(jobs));
}
export function disablePush() {
  return serialize(() => publish([], true));
}
export function testPush() {
  return serialize(async () => {
    const jobs = (await get("jobs", storage())) || [];
    await publish([
      ...jobs.filter((j) => j.id !== "test"),
      {
        id: "test",
        at: Date.now() + 30000,
        title: "Luma",
        body: "Your test reminder arrived.",
        actions: [],
      },
    ]);
  });
}

