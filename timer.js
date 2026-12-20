import { format, addDays, parseISO } from "date-fns";
export const hour = 3600000;
export const iso = (d) => format(d, "yyyy-MM-dd");
export const local = (d) => format(d, "yyyy-MM-dd'T'HH:mm");
// Never throw while rendering: a damaged timestamp shows as "—".
export const time = (d) =>
  Number.isFinite(+d) && d !== null ? format(d, "h:mm a") : "—";
export const lengthText = (ms) => {
  const n = Math.floor(Math.abs(ms) / 60000);
  return (n >= 60 ? Math.floor(n / 60) + "h " : "") + (n % 60) + "m";
};
export const defaults = {
  conditions: [],
  prefs: {},
  leads: [3],
  at: "09:00",
  bed: "22:30",
  wake: "07:00",
  snooze: 10,
  overnight: true,
};
export function createSession(p, start) {
  const limit = p.type === "Tampon" ? Math.min(+p.limit || 8, 8) : +p.limit;
  const max = limit ? start + limit * hour : null;
  // Missing or invalid check interval falls back to 4 hours (the app default).
  const hours = +p.hours > 0 ? +p.hours : 4;
  return {
    id: crypto.randomUUID(),
    ...p,
    hours,
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    start,
    max,
    due: Math.min(start + hours * hour, max ?? Infinity),
  };
}
export function sleepAt(s, now) {
  const bed = +parseISO(iso(now) + "T" + s.bed);
  return now >= bed || now < +parseISO(iso(now) + "T" + s.wake);
}
// Period reminders count back from the start of the 80% range by default, or
// from the best estimate. Existing users keep their old "early" choice.
export const anchorOf = (s) =>
  s.reminders?.anchor || (s.early === false ? "mostLikely" : "rangeStart");
export function schedule(s, p, f, now) {
  const jobs = [];
  function add(id, at, body, product = false) {
    if (!at || at <= now) return;
    const detailed = s.details;
    const actions =
      detailed && product
        ? [
            { action: "change", title: "Changed now" },
            ...(p.max && at + s.snooze * 60000 >= p.max
              ? []
              : [{ action: "snooze", title: "Snooze" }]),
          ]
        : [{ action: "open", title: "Open" }];
    jobs.push({
      id,
      at,
      title: "Luma",
      body: detailed ? body : "Time to check in",
      actions,
    });
  }
  if (p && !p.paused) {
    if (p.due !== p.max && (!s.sleep || s.overnight || !sleepAt(s, p.due)))
      add(p.id, p.due, "Check your product", true);
    if (p.max) add(p.id + "-limit", p.max, "Wear limit reached. Remove now.");
  }
  if (s.sleep)
    for (let i = 0; i <= 7; i++) {
      const d = iso(addDays(now, i));
      add(
        "bed" + d,
        +parseISO(d + "T" + s.bed) - 15 * 60000,
        "Check before bed",
      );
      add("wake" + d, +parseISO(d + "T" + s.wake), "Morning check-in");
    }
  if (f.mid && !f.ongoing)
    for (const lead of s.leads) {
      const d = iso(
        addDays(parseISO(anchorOf(s) === "rangeStart" ? f.early : f.mid), -lead),
      );
      let at = +parseISO(d + "T" + s.at);
      if (s.sleep && sleepAt(s, at))
        at = +parseISO(
          iso(addDays(at, timeOf(at) >= s.bed ? 1 : 0)) + "T" + s.wake,
        );
      add("cycle" + d, at, "Review your period estimate");
    }
  return jobs;
}
const timeOf = (d) => format(d, "HH:mm");
