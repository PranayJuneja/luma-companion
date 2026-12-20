import React, { useState } from "react";
import {
  format,
  parseISO,
  startOfWeek,
  startOfMonth,
  addMonths,
  eachDayOfInterval,
  endOfWeek,
  endOfMonth,
} from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  Plus,
  PencilLine,
} from "lucide-react";
import { forecastV2 as forecast } from "./prediction/engine.mjs";
import { phaseFor, EXPLAINERS, DISCLAIMER } from "./prediction/phases.mjs";
import {
  NextPeriodCard,
  AccuracyCard,
  HealthNotes,
  usePhase,
  PHASE_COLORS,
} from "./Health";
import {
  iso,
  today,
  days,
  move,
  length,
  chronological,
  median,
  intervals,
} from "./cycle-model.mjs";
import "./cycle.css";
export { forecast };
const fmt = (d, f = "d MMM yyyy") => format(parseISO(d), f);
const groups = {
  Physical: [
    "Cramps",
    "Bloating",
    "Headache",
    "Back pain",
    "Fatigue",
    "Pelvic pain",
    "Migraine",
    "Breast tenderness",
    "Nausea",
    "Dizziness",
    "Acne",
    "Constipation",
    "Diarrhoea",
    "Discharge",
    "Irritation",
    "Fever",
    "Vomiting",
    "Rash",
    "Fainting",
  ],
  Mood: [
    "Mood changes",
    "Irritability",
    "Anxiety",
    "Low mood",
    "Sensitivity",
    "Poor focus",
    "Low motivation",
    "Stress",
    "Mental fatigue",
  ],
  Lifestyle: [
    "Poor sleep",
    "Low energy",
    "Exercise",
    "Cravings",
    "Appetite change",
    "Libido change",
    "Medication",
    "Illness",
  ],
};
export const symptoms = Object.values(groups).flat();
export const flows = ["Spotting", "Light", "Moderate", "Heavy", "Very heavy"];
const toggle = (list, x) =>
  list.includes(x) ? list.filter((y) => y !== x) : [...list, x];
const blank = { symptoms: [], extras: [], flow: "", notes: "" };
const summary = (l) =>
  [
    l.flow,
    ...(l.symptoms || []),
    l.none && "No symptoms",
    l.severity,
    l.impact,
    ...(l.extras || []),
    l.ml && l.ml + " mL",
    l.count && l.count + " products",
    l.sleep && l.sleep + " h sleep",
    l.notes,
  ]
    .filter(Boolean)
    .join(" · ");
const periodLabel = (p) =>
  (p.approx ? "Around " : "") +
  fmt(p.start) +
  (p.approx && p.startUpper ? " to " + fmt(p.startUpper) : "") +
  (p.startTime ? " " + p.startTime : "") +
  " – " +
  (p.ongoing
    ? "ongoing"
    : p.end
      ? (p.endApprox ? "around " : "") +
        fmt(p.end) +
        (p.endApprox && p.endUpper ? " to " + fmt(p.endUpper) : "") +
        (p.endTime ? " " + p.endTime : "")
      : "end unknown");
function Chips({ choices, active, change }) {
  return (
    <div className="cy-chips">
      {choices.map((c) => (
        <button
          type="button"
          key={c}
          aria-pressed={
            Array.isArray(active) ? active.includes(c) : active === c
          }
          onClick={() =>
            change(
              Array.isArray(active) ? toggle(active, c) : active === c ? "" : c,
            )
          }
        >
          {c}
        </button>
      ))}
    </div>
  );
}
export function Log({ db, save, close, arg }) {
  const [date, setDate] = useState(typeof arg === "string" ? arg : today());
  const [l, set] = useState({ ...blank, ...db.logs[date] });
  const [custom, add] = useState("");
  const [pins, pin] = useState(
    db.settings.favorites || groups.Physical.slice(0, 5),
  );
  const [hidden, hide] = useState(db.settings.hiddenGroups || []);
  const update = (patch) => set({ ...l, ...patch });
  const known = [
    ...new Set([
      ...Object.values(db.logs).flatMap((v) => v.symptoms || []),
      ...l.symptoms,
    ]),
  ].filter((v) => !symptoms.includes(v));
  const select = (arr) =>
    update({
      symptoms: arr,
      none: false,
      ...(!arr.length ? { severity: "", impact: "" } : {}),
    });
  const customAdd = () => {
    const s = custom.trim();
    if (s && !l.symptoms?.includes(s)) select([...l.symptoms, s]);
    add("");
  };
  return (
    <form
      className="cy"
      onSubmit={(e) => {
        e.preventDefault();
        if (!summary(l)) {
          save({
            settings: { ...db.settings, favorites: pins, hiddenGroups: hidden },
          });
          close();
          return;
        }
        const old = db.logs[date];
        const next = {
          ...l,
          updated: Date.now(),
          revisions: old
            ? [...(old.revisions || []), { ...old, revisions: undefined }]
            : [],
        };
        save({
          logs: { ...db.logs, [date]: next },
          settings: { ...db.settings, favorites: pins, hiddenGroups: hidden },
        });
        close();
      }}
    >
      <h2>Daily log</h2>
      <label>
        Date
        <input
          type="date"
          required
          value={date}
          max={today()}
          onChange={(e) => {
            const d = e.target.value;
            setDate(d);
            set({ ...blank, ...db.logs[d] });
          }}
        />
      </label>
      <h3>Flow</h3>
      <Chips
        choices={flows}
        active={l.flow}
        change={(flow) => update({ flow })}
      />
      <p>Flow alone won’t start a period.</p>
      <details>
        <summary>Flow details</summary>
        <Chips
          choices={[
            "Clots",
            "Large clots",
            "Leakage",
            "Overnight leakage",
            "Saturated",
            "Early change",
          ]}
          active={l.extras}
          change={(extras) => update({ extras })}
        />
        <p>Large clots: bigger than about 2.5 cm.</p>
        <div className="cy-grid">
          {[
            ["ml", "Cup volume (mL)"],
            ["count", "Manual product count"],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min="0"
                step={key === "ml" ? ".1" : "1"}
                value={l[key] || ""}
                onChange={(e) => update({ [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </details>
      <h3>Symptoms</h3>
      <Chips
        choices={[...new Set([...pins, ...known, ...l.symptoms])]}
        active={l.symptoms}
        change={select}
      />
      {Object.entries(groups)
        .filter(([key]) => !hidden.includes(key))
        .map(([key, items]) => (
          <details key={key}>
            <summary>{key}</summary>
            <Chips
              choices={items.filter((s) => !pins.includes(s))}
              active={l.symptoms}
              change={select}
            />
          </details>
        ))}
      <div className="cy-line">
        <input
          placeholder="Add your own symptom"
          aria-label="Custom symptom"
          value={custom}
          onChange={(e) => add(e.target.value)}
          maxLength={64}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              customAdd();
            }
          }}
        />
        <button type="button" aria-label="Add symptom" onClick={customAdd}>
          <Plus size={18} />
        </button>
      </div>
      {l.symptoms.length ? (
        <>
          <h3>Overall severity</h3>
          <Chips
            choices={["Mild", "Moderate", "Severe"]}
            active={l.severity}
            change={(severity) => update({ severity })}
          />
          <h3>Daily impact</h3>
          <Chips
            choices={["No impact", "Slowed me down", "Missed activities"]}
            active={l.impact}
            change={(impact) => update({ impact })}
          />
        </>
      ) : (
        <label>
          <input
            type="checkbox"
            checked={!!l.none}
            onChange={() => update({ none: !l.none })}
          />{" "}
          No symptoms today
        </label>
      )}
      <details>
        <summary>Customize symptoms</summary>
        <h3>Pin favorites</h3>
        <Chips choices={[...symptoms, ...known]} active={pins} change={pin} />
        <h3>Hide groups</h3>
        <Chips choices={Object.keys(groups)} active={hidden} change={hide} />
      </details>
      <label>
        Sleep (hours)
        <input
          type="number"
          min="0"
          max="24"
          step=".1"
          value={l.sleep || ""}
          onChange={(e) => update({ sleep: e.target.value })}
        />
      </label>
      <label>
        Notes
        <textarea
          rows={2}
          value={l.notes}
          onChange={(e) => update({ notes: e.target.value })}
          placeholder="Anything else you noticed?"
        />
      </label>
      <button
        className="primary cy-submit"
        disabled={
          !summary(l) &&
          JSON.stringify([pins, hidden]) ===
            JSON.stringify([
              db.settings.favorites || groups.Physical.slice(0, 5),
              db.settings.hiddenGroups || [],
            ])
        }
      >
        <Check size={17} /> {summary(l) ? "Save log" : "Save preferences"}
      </button>
    </form>
  );
}
export function Period({ arg, save, db, close }) {
  const old = arg?.id ? arg : null;
  const start = typeof arg === "string" ? arg : today();
  const [p, set] = useState(
    old || {
      start,
      end: "",
      ongoing: start === today(),
      gap:
        !!db.uncertain &&
        db.uncertain === chronological(db.periods).at(-1)?.id &&
        start > chronological(db.periods).at(-1)?.start,
    },
  );
  const update = (v) => set({ ...p, ...v });
  const other = db.periods.find(
    (q) =>
      q.id !== p.id &&
      q.start <=
        (p.ongoing
          ? today()
          : (p.endApprox && p.endUpper) ||
            p.end ||
            (p.approx && p.startUpper) ||
            p.start) &&
      p.start <=
        (q.ongoing
          ? today()
          : (q.endApprox && q.endUpper) ||
            q.end ||
            (q.approx && q.startUpper) ||
            q.start),
  );
  const future = ["start", "end"].some(
    (k) =>
      p[k] &&
      p[k + "Time"] &&
      parseISO(p[k] + "T" + p[k + "Time"]) > new Date(),
  );
  const error = other
    ? "Overlaps " +
      periodLabel(other) +
      ". Adjust the dates or edit that entry in History."
    : future
      ? "Choose a time that has already passed."
      : p.end === p.start && p.endTime && p.startTime && p.startTime > p.endTime
        ? "End time must follow start time."
        : "";
  function submit(e) {
    e.preventDefault();
    if (error) return;
    const fc = forecast(db),
      last = chronological(db.periods).at(-1);
    const next = {
      ...p,
      startZone:
        p.startZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      id: p.id || crypto.randomUUID(),
      updated: Date.now(),
      revisions: old
        ? [...(old.revisions || []), { ...old, revisions: undefined }]
        : [],
    };
    const logged = db.forecastLog?.findLast(
      (v) => v.basedOn === last?.start && v.issued < p.start,
    );
    const saved = logged
      ? { ...logged, mid: logged.best, early: logged.q10, late: logged.q90 }
      : db.estimates?.findLast(
          (v) => v.start === last?.start && iso(v.created) < p.start,
        );
    if (!old && saved && p.start > last.start) {
      next.predicted = saved.mid;
      next.basedOn = last.start;
      next.estimate = saved;
    } else if (!old && fc.mid && p.start === today() && p.start > last.start) {
      next.predicted = fc.mid;
      next.basedOn = last.start;
      next.estimate = {
        mid: fc.mid,
        early: fc.early,
        late: fc.late,
        reason: fc.reason,
        model: fc.model,
      };
    }
    save({ periods: [...db.periods.filter((q) => q.id !== next.id), next] });
    close();
  }
  return (
    <form className="cy" onSubmit={submit}>
      <h2>{old ? "Edit period" : "Log period"}</h2>
      {old?.ongoing && p.ongoing && (
        <button
          type="button"
          onClick={() => update({ ongoing: false, end: today() })}
        >
          End period today
        </button>
      )}
      {["start", "end"].map((k) =>
        k === "end" && p.ongoing ? null : (
          <React.Fragment key={k}>
            <div className="cy-grid">
              <label>
                {k === "start" ? "Start date" : "End (optional)"}
                <input
                  type="date"
                  value={p[k] || ""}
                  required={k === "start"}
                  max={today()}
                  min={k === "end" ? p.start : undefined}
                  onChange={(e) =>
                    update({
                      [k]: e.target.value,
                      ...(!e.target.value
                        ? {
                            [k + "Time"]: "",
                            [k === "start" ? "approx" : "endApprox"]: false,
                          }
                        : {}),
                    })
                  }
                />
              </label>
              <label>
                Time (optional)
                <input
                  type="time"
                  value={p[k + "Time"] || ""}
                  disabled={!p[k]}
                  onChange={(e) => update({ [k + "Time"]: e.target.value })}
                />
              </label>
            </div>
            <label>
              <input
                type="checkbox"
                disabled={!p[k]}
                checked={!!p[k === "start" ? "approx" : "endApprox"]}
                onChange={(e) =>
                  update({
                    [k === "start" ? "approx" : "endApprox"]: e.target.checked,
                  })
                }
              />{" "}
              Approximate {k} date
            </label>
            {p[k === "start" ? "approx" : "endApprox"] && (
              <label>
                Latest possible {k} (optional)
                <input
                  type="date"
                  min={p[k]}
                  max={k === "start" && p.end ? p.end : today()}
                  value={p[k + "Upper"] || ""}
                  onChange={(e) => update({ [k + "Upper"]: e.target.value })}
                />
              </label>
            )}
            {k === "start" && (
              <label>
                <input
                  type="checkbox"
                  checked={p.ongoing}
                  onChange={(e) =>
                    update({
                      ongoing: e.target.checked,
                      end: "",
                      endTime: "",
                      endApprox: false,
                    })
                  }
                />{" "}
                Still bleeding
              </label>
            )}
          </React.Fragment>
        ),
      )}
      <label>
        <input
          type="checkbox"
          checked={!!p.gap}
          onChange={(e) => update({ gap: e.target.checked })}
        />{" "}
        I may have missed a period before this one
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary cy-submit" disabled={!!error}>
        <Check size={17} /> Save period
      </button>
    </form>
  );
}
const periodOn = (db, d) =>
  db.periods.find(
    (p) =>
      p.start <= d &&
      d <=
        (p.ongoing
          ? today()
          : (p.endApprox && p.endUpper) ||
            p.end ||
            (p.approx && p.startUpper) ||
            p.start),
  );
function Forecast({ db, open }) {
  return <NextPeriodCard f={forecast(db)} open={open} />;
}
export function Calendar({ db, open }) {
  const [d, pick] = useState(today);
  const month = parseISO(d),
    f = forecast(db),
    p = periodOn(db, d);
  const grid = eachDayOfInterval({
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 1 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 1 }),
  });
  const predicted = (x) => !!f.mid && f.early <= x && x <= f.late;
  const { ov, last } = usePhase(db, f);
  const showFertile = ov.status === "shown";
  const maxP = f.pmf ? Math.max(...f.pmf.probs) : 1;
  const startChance = (x) =>
    f.pmf && x >= f.pmf.from ? f.pmf.probs[days(x, f.pmf.from)] || 0 : 0;
  const phaseOn = (x) =>
    f.mid && last && x >= last.start && x < f.late
      ? phaseFor(db, f, x, ov)
      : null;
  const fertileDay = (x) => showFertile && ov.fertileDays.includes(x);
  const ovulationDay = (x) =>
    showFertile && ov.core[0] <= x && x <= ov.core[1];
  const selectedPhase = phaseOn(d);
  return (
    <div className="cy cy-panes">
      <div className="card">
        <div className="cy-line">
          <button
            aria-label="Previous month"
            onClick={() => pick(iso(addMonths(month, -1)))}
          >
            <ChevronLeft size={18} />
          </button>
          <h2>{fmt(d, "MMMM yyyy")}</h2>
          <button
            aria-label="Next month"
            onClick={() => pick(iso(addMonths(month, 1)))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
        <div className="cy-calendar">
          {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((s) => (
            <b key={s}>{s}</b>
          ))}
          {grid.map((date) => {
            const x = iso(date),
              item = periodOn(db, x);
            const kind = item
              ? item.approx || item.endApprox
                ? "approximate"
                : "period"
              : predicted(x)
                ? "estimate"
                : ovulationDay(x)
                  ? "ovulation"
                  : fertileDay(x)
                    ? "fertile"
                    : "";
            const ph = !item && phaseOn(x);
            return (
              <button
                key={x}
                aria-label={[
                  fmt(x),
                  kind === "estimate"
                    ? "predicted period"
                    : kind === "fertile"
                      ? "estimated fertile window"
                      : kind === "ovulation"
                        ? "estimated ovulation"
                        : kind,
                  ph && ph.phase + " (estimated)",
                  db.logs[x] && "daily log",
                ]
                  .filter(Boolean)
                  .join(", ")}
                aria-pressed={x === d}
                className={[
                  kind,
                  ph ? "phase" : "",
                  db.logs[x] ? "logged" : "",
                  month.getMonth() !== date.getMonth() ? "outside" : "",
                  x === today() ? "now" : "",
                ].join(" ")}
                style={{
                  ...(ph ? { "--phase": PHASE_COLORS[ph.phase] } : {}),
                  ...(kind === "estimate"
                    ? { "--p": startChance(x) / maxP }
                    : {}),
                }}
                onClick={() => pick(x)}
              >
                {date.getDate()}
              </button>
            );
          })}
        </div>
        <div className="cy-legend">
          {[
            ["period", "Recorded period"],
            ["approximate", "Approximate"],
            ["estimate", "Predicted start (darker = more likely)"],
            ...(showFertile
              ? [
                  ["fertile", "Estimated fertile window"],
                  ["ovulation", "Most likely ovulation days (estimated)"],
                ]
              : []),
            ["phase", "Estimated phase"],
            ["logged", "Logged"],
          ].map(([c, label]) => (
            <span key={c}>
              <i className={c} />
              {label}
            </span>
          ))}
        </div>
        {showFertile && <p>{DISCLAIMER}</p>}
        <button onClick={() => pick(today())}>Today</button>
      </div>
      <div className="cy-column">
        <div className="card">
          <h3>{fmt(d, "EEEE, d MMM")}</h3>
          <p>
            {p
              ? periodLabel(p)
              : predicted(d)
                ? "Possible period start · about " +
                  Math.max(1, Math.round(startChance(d) * 100)) +
                  "% chance it starts on this day"
                : d <= today() && !db.logs[d]
                  ? "Nothing logged for this day."
                  : ""}
          </p>
          {selectedPhase && !p && (
            <p>
              <b>
                {selectedPhase.phase}
                {selectedPhase.certainty === "recorded" ? "" : " (estimated)"}
              </b>
              {" · "}
              {EXPLAINERS[selectedPhase.phase]}
            </p>
          )}
          {db.logs[d] && <p>{summary(db.logs[d])}</p>}
          {d <= today() && (
            <div className="cy-chips">
              <button className="primary" onClick={() => open("log", d)}>
                {db.logs[d] ? "Edit log" : "Add log"}
              </button>
              <button onClick={() => open("period", p || d)}>
                {p ? "Edit period" : "Log period"}
              </button>
            </div>
          )}
        </div>
        <Forecast db={db} open={open} />
      </div>
    </div>
  );
}
export function History({ db, open }) {
  const [range, set] = useState("All");
  const since =
    range === "All" ? "" : iso(addMonths(new Date(), -parseInt(range)));
  const periods = chronological(db.periods);
  const spans = intervals(periods);
  const events = [
    ...periods.map((p, i) => ({
      d: p.start,
      title: "Period",
      body:
        periodLabel(p) +
        (length(p) && !p.approx ? " · " + length(p) + (length(p)===1?" day":" days") : "") +
        (p.estimate
          ? " · Previous estimate " +
            fmt(p.estimate.early, "d MMM") +
            " – " +
            fmt(p.estimate.late)
          : "") +
        (spans[i]
          ? " · " + spans[i] + " day cycle"
          : i < periods.length - 1
            ? " · Uncertain cycle"
            : ""),
      action: () => open("period", p),
      prior: p.revisions?.map(periodLabel),
      until: p.ongoing ? today() : p.end,
    })),
    ...Object.entries(db.logs).map(([d, l]) => ({
      d,
      title: "Daily log",
      body: summary(l),
      action: () => open("log", d),
      prior: l.revisions?.map(summary),
    })),
    ...db.sessions.map((s) => ({
      d: iso(new Date(s.start)),
      title: s.name || s.type,
      body: [
        format(new Date(s.start), "p") +
          " – " +
          (s.stopped
            ? "End unknown"
            : s.end
              ? format(new Date(s.end), "d MMM p")
              : "In use"),
        s.size,
        s.saturation && s.saturation + " saturation",
        ...["Leakage", "Overnight leak", "Irritation", "Discomfort"].filter(
          (k) => s[k],
        ),
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  ]
    .filter((v) => (v.until || v.d) >= since)
    .sort((a, b) => b.d.localeCompare(a.d));
  return (
    <div className="cy card">
      <div className="cy-line">
        <h2>Timeline</h2>
        <button className="primary" onClick={() => open("period", today())}>
          <Plus size={17} /> Period
        </button>
      </div>
      <Chips
        choices={["1 month", "3 months", "6 months", "12 months", "All"]}
        active={range}
        change={(v) => set(v || "All")}
      />
      {!events.length && (
        <p>
          No entries in this range. Add a past period or log how you’re feeling
          today.
        </p>
      )}
      {events.map(({ d, title, body, action, prior }, i) => (
        <div className="cy-entry" key={i}>
          {events[i - 1]?.d !== d && <strong>{fmt(d)}</strong>}
          <div className="cy-line">
            <div>
              <b>{title}</b>
              <p>{body}</p>
              {!!prior?.length && (
                <details>
                  <summary>Previous entries ({prior.length})</summary>
                  {prior.map((v, j) => (
                    <p key={j}>{v}</p>
                  ))}
                </details>
              )}
            </div>
            {action && (
              <button aria-label={"Edit " + title + " " + d} onClick={action}>
                <PencilLine size={17} />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
export function Insights({ db, open, save }) {
  const all = chronological(db.periods),
    spans = intervals(all),
    a = spans.filter(Boolean),
    n = a.length;
  const changes = spans.flatMap((v, i) =>
    v && spans[i - 1] ? [Math.abs(v - spans[i - 1])] : [],
  );
  const stats = n
    ? [
        ["Mean", (a.reduce((s, v) => s + v, 0) / n).toFixed(1)],
        ["Median", median(a)],
        ["Shortest", Math.min(...a)],
        ["Longest", Math.max(...a)],
        ["Range", Math.max(...a) - Math.min(...a)],
        [
          "Mean change",
          changes.length
            ? (changes.reduce((s, v) => s + v, 0) / changes.length).toFixed(1)
            : "—",
        ],
      ]
    : [];
  const cycles = all.filter((p) => !p.approx);
  const usage = {};
  for (const s of db.sessions) {
    if (!s.end || s.stopped || s.end <= s.start) continue;
    const d = iso(new Date(s.start)),
      p = periodOn(db, d);
    if (!p || p.approx || p.endApprox) continue;
    const key = (s.name || s.type) + " · Day " + (days(d, p.start) + 1);
    const group = (usage[key] ??= { values: [], periods: new Set(), leaks: 0 });
    group.values.push((s.end - s.start) / 60000);
    group.periods.add(p.id);
    if (s.Leakage || s["Overnight leak"]) group.leaks++;
  }
  const logs = cycles.map((p) =>
    Array.from({ length: 7 }, (_, i) => db.logs[move(p.start, -1 - i)]).filter(
      Boolean,
    ),
  );
  const names = [...new Set(logs.flat(1).flatMap((l) => l.symptoms || []))];
  return (
    <div className="cy cy-panes">
      <div className="cy-column">
        <Forecast db={db} open={open} />
        <AccuracyCard db={db} />
        <HealthNotes db={db} save={save} open={open} />
        <div className="card">
          <h3>Before your period</h3>
          {names.length ? (
            names.map((s) => {
              const seen = logs.filter((ls) =>
                ls.some((l) => l.symptoms?.includes(s)),
              ).length;
              const answered = logs.filter((ls) =>
                ls.some((l) => l.none || l.symptoms?.includes(s)),
              ).length;
              return (
                <p key={s}>
                  <b>{s}</b> in {seen} of {answered} logged weeks before a
                  period. {cycles.length - answered} unanswered.{" "}
                  {answered < 3 ? "Preliminary." : ""}
                </p>
              );
            })
          ) : (
            <p>
              Log symptoms during the week before your period to see patterns
              here.
            </p>
          )}
          <p>
            Only explicit symptom or symptom-free entries count. This summary
            can’t explain causes.
          </p>
        </div>
        {Object.keys(usage).length > 0 && (
          <div className="card">
            <h3>Product use</h3>
            {Object.entries(usage).map(([label, g]) => (
              <p key={label}>
                <b>{label}</b>
                <br />
                {Math.round(median(g.values))} min median use ·{" "}
                {g.values.length} completed · {g.leaks} leaks logged ·{" "}
                {g.periods.size} {g.periods.size === 1 ? "period" : "periods"}{" "}
                {g.periods.size < 3 ? "(preliminary)" : ""}
              </p>
            ))}
            <p>
              Use times cannot measure blood loss or indicate safe wear limits.
            </p>
          </div>
        )}
      </div>
      <div className="card">
        <h3>Cycle lengths</h3>
        <p>
          {n} completed {n===1?"cycle":"cycles"} · {spans.length - n} uncertain intervals excluded
        </p>
        {!!n ? (
          <>
            <div className="cy-grid">
              {stats.map(([s, v]) => (
                <div className="cy-stat" key={s}>
                  {s}
                  <br />
                  <b>{v} days</b>
                </div>
              ))}
            </div>
            <h3>Recent cycles</h3>
            {spans
              .map((v, i) => (
                <div className="cy-line" key={i}>
                  {fmt(all[i].start, "d MMM")}
                  <i
                    className="cy-bar"
                    style={{ width: ((v || 0) / Math.max(...a)) * 50 + "%" }}
                  />
                  {v ? v + " days" : "Uncertain"}
                </div>
              ))
              .slice(-6)}
          </>
        ) : (
          <p>Add two confirmed period starts to see your first cycle length.</p>
        )}
      </div>
    </div>
  );
}

