import { format, parseISO, addDays, differenceInCalendarDays } from "date-fns";
export const iso = (d) => format(d, "yyyy-MM-dd");
export const today = () => iso(new Date());
export const move = (date, by) => iso(addDays(parseISO(date), by));
export const days = (a, b) =>
  differenceInCalendarDays(parseISO(a), parseISO(b));
export const chronological = (periods) =>
  [...periods].sort((a, b) => a.start.localeCompare(b.start));
export const length = (p) =>
  p.end && !p.endApprox ? days(p.end, p.start) + 1 : null;
export const median = (arr) => {
  const a = [...arr].sort((x, y) => x - y);
  return a.length
    ? (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2
    : null;
};
export function intervals(periods) {
  return periods
    .slice(1)
    .map((p, i) =>
      p.approx || periods[i].approx || p.gap
        ? null
        : days(p.start, periods[i].start),
    );
}
export function forecast(db, now = today()) {
  const all = chronological(db.periods);
  const last = all.at(-1);
  const flags = db.settings?.conditions?.join(" ") || "";
  const periods = all.filter(
    (p) => !db.settings?.baseline || p.start >= db.settings.baseline,
  );
  const spans = intervals(periods);
  const sample = spans.filter(Boolean).slice(-6);
  const n = sample.length;
  const durations = periods
    .filter((p) => !p.approx)
    .map(length)
    .filter(Boolean)
    .slice(-6);
  const ongoing = last?.ongoing ? last : null;
  const res = {
    day: last && !last.approx ? days(now, last.start) + 1 : null,
    mid: null,
    early: null,
    late: null,
    reason: "",
    ongoing,
    sample,
    duration: durations.length >= 3 ? Math.round(median(durations)) : null,
  };
  const stop = (reason) => ({ ...res, reason });
  if (/hormon|contracept/i.test(flags))
    return stop("Estimates paused during hormonal contraception.");
  if (!last) return stop("Log your first period to begin tracking.");
  if (last.approx)
    return stop(
      "Your latest start is approximate. Estimates need a confirmed start.",
    );
  if (last.gap)
    return stop("A possible missing period makes this estimate unreliable.");
  const skipped = spans.length - spans.filter(Boolean).length;
  if (n < 3)
    return stop(
      "Estimates need 3 completed cycles. You have " +
        n +
        "." +
        (skipped ? " Skipped " + skipped + " uncertain intervals." : ""),
    );
  const lo = Math.min(...sample),
    hi = Math.max(...sample);
  if (hi - lo > 14)
    return stop(
      "Cycles range from " +
        lo +
        " to " +
        hi +
        " days. Timing varies too much to predict.",
    );
  const center = Math.round(median(sample));
  const errors = periods
    .filter(
      (p, i) =>
        p.predicted && spans[i - 1] && p.basedOn === periods[i - 1].start,
    )
    .map((p) => Math.abs(days(p.start, p.predicted)))
    .slice(-6);
  const pad = Math.max(2, Math.ceil(median(errors)));
  const late = move(last.start, Math.max(hi, center + pad));
  if (now > late)
    return {
      ...stop("The last estimate has passed. Did another period begin?"),
      check: true,
    };
  return {
    ...res,
    early: move(last.start, Math.min(lo, center - pad)),
    late,
    mid: move(last.start, center),
    reason:
      (n < 6 || skipped || /irregular|pcos/i.test(flags)
        ? "Limited history or variable timing. "
        : "") +
      "Based on " +
      n +
      " cycles of " +
      lo +
      "–" +
      hi +
      " days, centered on the median (" +
      center +
      " days). " +
      (skipped ? skipped + " uncertain intervals excluded. " : "") +
      "At least " +
      pad +
      " days either side for uncertainty. Timing can fall outside this range.",
  };
}
