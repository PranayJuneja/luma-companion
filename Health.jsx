import React from "react";
import { format, parseISO } from "date-fns";
import {
  TriangleAlert,
  Stethoscope,
  Printer,
  Info,
  Phone,
  RotateCcw,
} from "lucide-react";
import { chronological, days, move, length, median, intervals, today } from "./cycle-model.mjs";
import {
  ovulation,
  phaseFor,
  phaseLabel,
  personalHistory,
  EXPLAINERS,
  DISCLAIMER,
} from "./prediction/phases.mjs";
import {
  visibleFlags,
  dismissFlag,
  snoozeFlag,
  closeUrgent,
  RULES,
} from "./safety.mjs";
import { NOT_ADVICE, EMERGENCY } from "./safety-rules.mjs";
import "./health.css";

const fmt = (d, f = "d MMM") => format(parseISO(d), f);
const range = (a, b) =>
  a === b
    ? fmt(a, "EEE d MMM")
    : a.slice(0, 7) === b.slice(0, 7)
      ? fmt(a, "d") + "–" + fmt(b, "d MMM")
      : fmt(a) + " – " + fmt(b);
export const PHASE_COLORS = {
  Menstruation: "#d9837f",
  Follicular: "#7fc4b0",
  "Fertile window": "#e9bd5f",
  Ovulation: "#d99a32",
  Luteal: "#86a9d4",
  Premenstrual: "#a28dcb",
  "Between periods": "#a9c3c4",
};

/** Phase information shared by Today and Calendar. */
export function usePhase(db, f) {
  const ov = ovulation(db, f);
  const last = chronological(db.periods).at(-1);
  const now = f.today || today();
  const ph = f.pmf && last ? phaseFor(db, f, now, ov) : null;
  return { ov, ph, last, now };
}

function polar(r, a) {
  const t = ((a - 90) * Math.PI) / 180;
  return [60 + r * Math.cos(t), 60 + r * Math.sin(t)];
}
function arc(r, a0, a1) {
  const [x0, y0] = polar(r, a0),
    [x1, y1] = polar(r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function PhaseArc({ db, f, ov, last, now }) {
  const total = Math.max(days(f.mid, last.start), days(now, last.start) + 1, 10);
  const segs = [];
  for (let o = 0; o < total; o++) {
    const p = phaseFor(db, f, move(last.start, o), ov);
    const key = p.phase + (p.recorded ? "*" : "");
    if (segs.at(-1)?.key === key) segs.at(-1).to = o + 1;
    else segs.push({ key, phase: p.phase, recorded: p.recorded, from: o, to: o + 1 });
  }
  const at = (days(now, last.start) + 0.5) / total;
  const [mx, my] = polar(48, Math.min(at, 0.999) * 360);
  return (
    <svg className="phaseArc" viewBox="0 0 120 120" role="img" aria-label="Cycle phase ring">
      <circle cx="60" cy="60" r="48" className="track" />
      {segs.map((s) => (
        <path
          key={s.from}
          d={arc(48, (s.from / total) * 360 + 1, (s.to / total) * 360 - 1)}
          stroke={PHASE_COLORS[s.phase]}
          className={s.recorded ? "recorded" : "estimated"}
        />
      ))}
      <circle cx={mx} cy={my} r="6.5" className="marker" />
      <text x="60" y="56" className="big">
        {days(now, last.start) + 1}
      </text>
      <text x="60" y="74" className="small">
        cycle day
      </text>
    </svg>
  );
}

export function PhaseCard({ db, f }) {
  const { ov, ph, last, now } = usePhase(db, f);
  if (f.stage === "paused")
    return (
      <section className="card hl-phase">
        <h2>Cycle phase</h2>
        <p>{f.reason}</p>
      </section>
    );
  if (!ph || !f.mid)
    return (
      <section className="card hl-phase">
        <h2>Cycle phase</h2>
        <p>
          {last
            ? "Phases appear once Luma can estimate your next period."
            : "Log a period to see where you are in your cycle."}
        </p>
      </section>
    );
  const history = personalHistory(db, ph.phase);
  return (
    <section className="card hl-phase">
      <div className="hl-phaseTop">
        <PhaseArc db={db} f={f} ov={ov} last={last} now={now} />
        <div>
          <span className="eyebrow">Today</span>
          <h2>{phaseLabel(ph)}</h2>
          <p className="hl-certainty">
            {ph.certainty === "recorded"
              ? "From your log."
              : ph.certainty === "likely"
                ? "Estimated from your cycle history."
                : "Estimated. Your timing varies, so this could be either."}
          </p>
        </div>
      </div>
      <p>{EXPLAINERS[ph.phase]}</p>
      {history && (
        <p>
          {history.text} <span className="muted">This shows a pattern, not a cause.</span>
        </p>
      )}
      {ov.status === "shown" && ov.fertileRange && (
        <div className="hl-fertile">
          <b>Estimated fertile window</b> {range(...ov.fertileRange)} · ovulation estimated{" "}
          {range(...ov.window)}
          <p>{DISCLAIMER}</p>
        </div>
      )}
      {ov.status === "withheld" && <p className="muted">{ov.reason}</p>}
      <details>
        <summary>All phases</summary>
        {Object.entries(EXPLAINERS)
          .filter(([k]) => ov.status !== "hidden" || !["Fertile window", "Ovulation"].includes(k))
          .map(([k, v]) => (
            <p key={k}>
              <i className="hl-dot" style={{ background: PHASE_COLORS[k] }} />
              <b>{k}.</b> {v}
            </p>
          ))}
        <p className="muted">Hormone notes describe general patterns, not measured levels.</p>
      </details>
    </section>
  );
}

export function NextPeriodCard({ f, open, compact }) {
  const d = f.durationEst;
  return (
    <section className={"card hl-next " + (compact ? "compact" : "")}>
      <div className="cy-line">
        <h2>Next period</h2>
        {f.confidence && f.mid && (
          <span className={"hl-chip " + f.confidence}>
            {f.confidence[0].toUpperCase() + f.confidence.slice(1)} confidence
          </span>
        )}
      </div>
      {f.mid ? (
        <>
          <dl className="hl-dates">
            <dt>Best estimate</dt>
            <dd>{fmt(f.mid, "EEE d MMM")}</dd>
            <dt>Likely</dt>
            <dd>{range(...f.p50)}</dd>
            <dt>Possibly</dt>
            <dd>
              {range(f.early, f.late)} <span className="muted">(80%)</span>
            </dd>
          </dl>
          {f.later && <p className="hl-note">Later than your usual range.</p>}
        </>
      ) : null}
      <p>{f.why || f.reason}</p>
      {d && f.stage !== "paused" && (
        <p className="muted">
          {d.prior ? "Periods typically last" : "Your periods usually last"} about {d.mid} days ({d.lo}–{d.hi}).
          {f.ongoing && !f.ongoing.approx
            ? " Estimated last day around " + fmt(move(f.ongoing.start, d.mid - 1)) + "."
            : ""}
        </p>
      )}
      {open && (
        <button onClick={() => open("period", f.ongoing || today())}>
          {f.ongoing ? "Edit current period" : "Log period"}
        </button>
      )}
    </section>
  );
}

function Sources({ rule }) {
  return (
    <details>
      <summary>Sources</summary>
      {rule.sources.map((s) => (
        <p key={s.name}>
          {s.url ? (
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.name}
            </a>
          ) : (
            s.name
          )}
          {s.verified ? "" : " (not yet verified)"}
        </p>
      ))}
      <p className="muted">Thresholds are awaiting clinical review.</p>
    </details>
  );
}

/** Prominent "seek care" alerts. Shown on every page. */
export function UrgentAlerts({ db, save }) {
  const flags = visibleFlags(db).filter((x) => x.tier === "urgent");
  return flags.map((flag) => {
    const rule = RULES[flag.ruleId];
    return (
      <section className="card hl-urgent" role="alert" key={flag.ruleId}>
        <div className="cardTitle">
          <span className="tile">
            <TriangleAlert />
          </span>
          <h2>Seek care promptly: {rule.title.toLowerCase()}</h2>
        </div>
        <p>
          <b>What you logged:</b> {flag.evidence.text}
        </p>
        <p>
          <b>Why it matters:</b> {rule.why}
        </p>
        <p>
          <b>What to do:</b> {rule.action}
        </p>
        <p className="hl-emergency">
          <Phone size={17} /> {EMERGENCY}
        </p>
        <Sources rule={rule} />
        <div className="cy-line">
          <span className="muted">{NOT_ADVICE}</span>
          <button onClick={() => save({ safetyFlags: closeUrgent(db.safetyFlags, flag.ruleId) })}>
            Close
          </button>
        </div>
      </section>
    );
  });
}

/** Calm "worth discussing with a doctor" cards. */
export function DiscussCards({ db, save }) {
  const flags = visibleFlags(db).filter((x) => x.tier === "discuss");
  const lastStart = chronological(db.periods).at(-1)?.start;
  return flags.map((flag) => {
    const rule = RULES[flag.ruleId];
    return (
      <section className="card hl-discuss" key={flag.ruleId}>
        <div className="cardTitle">
          <span className="tile">
            <Stethoscope />
          </span>
          <div>
            <span className="eyebrow">Worth discussing with a doctor</span>
            <h2>{rule.title}</h2>
          </div>
        </div>
        <p>
          <b>What Luma noticed:</b> {flag.evidence.text}
        </p>
        <p>
          <b>Why it matters:</b> {rule.why}
        </p>
        <p>
          <b>What you can do:</b> {rule.action}
        </p>
        {rule.productAssumption && (
          <p className="muted">This compares you with your own history. It isn't a clinical rule.</p>
        )}
        <Sources rule={rule} />
        <div className="row">
          {lastStart && (
            <button onClick={() => save({ safetyFlags: snoozeFlag(db.safetyFlags, flag.ruleId, lastStart) })}>
              Remind me next cycle
            </button>
          )}
          <button className="ghost" onClick={() => save({ safetyFlags: dismissFlag(db.safetyFlags, flag.ruleId) })}>
            Dismiss
          </button>
        </div>
        <p className="muted">{NOT_ADVICE}</p>
      </section>
    );
  });
}

/** Normalised past forecasts (v2 forecastLog and v1 estimates). */
function pastForecasts(db) {
  const v2 = (db.forecastLog || []).map((e) => ({
    basedOn: e.basedOn,
    issued: e.issued,
    mid: e.best || e.mode,
    early: e.q10,
    late: e.q90,
    model: e.model,
  }));
  const v1 = (db.estimates || []).map((e) => ({
    basedOn: e.start,
    issued: format(new Date(e.created), "yyyy-MM-dd"),
    mid: e.mid,
    early: e.early,
    late: e.late,
    model: "v1",
  }));
  return [...v1, ...v2];
}

export function accuracy(db, n = 6) {
  const ps = chronological(db.periods).filter((p) => !p.approx);
  const all = pastForecasts(db);
  const rows = [];
  for (let i = 1; i < ps.length; i++) {
    const prev = ps[i - 1],
      p = ps[i];
    // The first forecast issued after the previous start: a fair "before" view.
    const f = all
      .filter((e) => e.basedOn === prev.start && e.issued < p.start && e.mid)
      .sort((a, b) => a.issued.localeCompare(b.issued))[0];
    if (!f) continue;
    rows.push({
      start: p.start,
      mid: f.mid,
      off: days(p.start, f.mid),
      inside: f.early <= p.start && p.start <= f.late,
      model: f.model,
    });
  }
  return rows.slice(-n);
}

export function AccuracyCard({ db }) {
  const rows = accuracy(db);
  return (
    <div className="card">
      <h3>Prediction accuracy</h3>
      {rows.length ? (
        <>
          <p>
            Last {rows.length} {rows.length === 1 ? "prediction" : "predictions"}: on average{" "}
            {(rows.reduce((s, r) => s + Math.abs(r.off), 0) / rows.length).toFixed(1)} days off.{" "}
            {rows.filter((r) => r.inside).length} of {rows.length} started inside the predicted range.
          </p>
          {rows.map((r) => (
            <div className="cy-line" key={r.start}>
              <span>{fmt(r.start)}</span>
              <span className="muted">estimated {fmt(r.mid)}</span>
              <b>
                {r.off === 0 ? "on the day" : Math.abs(r.off) + (r.off > 0 ? " d later" : " d earlier")}
                {r.inside ? " ✓" : ""}
              </b>
            </div>
          ))}
        </>
      ) : (
        <p>Accuracy appears here once a period starts after an estimate was made.</p>
      )}
    </div>
  );
}

export function HealthNotes({ db, save, open }) {
  const flags = db.safetyFlags || [];
  const status = (f) =>
    f.status === "resolved"
      ? "Resolved " + fmt(f.resolvedOn)
      : f.status === "dismissed"
        ? "Dismissed"
        : f.current
          ? "Active"
          : "Not seen recently";
  return (
    <div className="card">
      <h3>Health notes</h3>
      {flags.length ? (
        flags.map((f) => (
          <div className="cy-entry" key={f.ruleId + f.firstSeen}>
            <b>{RULES[f.ruleId]?.title || f.ruleId}</b>
            <p>
              {status(f)} · first noticed {fmt(f.firstSeen)}
              {f.lastSeen !== f.firstSeen ? " · last " + fmt(f.lastSeen) : ""}
            </p>
            <p>{f.evidence?.text}</p>
            {f.status === "dismissed" && (
              <button
                onClick={() =>
                  save({
                    safetyFlags: flags.map((x) => (x === f ? { ...x, status: "active", snoozedUntil: null } : x)),
                  })
                }
              >
                <RotateCcw size={16} /> Show again
              </button>
            )}
          </div>
        ))
      ) : (
        <p>No health notes. Luma checks your recorded data for patterns worth discussing with a doctor.</p>
      )}
      <button className="primary" onClick={() => open("doctor")}>
        <Stethoscope size={17} /> Doctor visit summary
      </button>
      <p className="muted">{NOT_ADVICE}</p>
    </div>
  );
}

const FLOW_RANK = ["Spotting", "Light", "Moderate", "Heavy", "Very heavy"];

export function DoctorSummary({ db, close }) {
  const all = chronological(db.periods);
  const spans = intervals(all);
  const recent = all.slice(-12);
  const rows = recent.map((p) => {
    const i = all.indexOf(p);
    const to = p.end || (p.ongoing ? today() : move(p.start, 4));
    const logs = Object.entries(db.logs || {})
      .filter(([d]) => d >= p.start && d <= to)
      .map(([, l]) => l);
    const flows = logs.map((l) => l.flow).filter(Boolean);
    const peak = flows.sort((a, b) => FLOW_RANK.indexOf(b) - FLOW_RANK.indexOf(a))[0];
    const extras = [...new Set(logs.flatMap((l) => l.extras || []))];
    const pain = logs.some((l) => l.severity === "Severe" || l.impact === "Missed activities");
    return {
      start: p.start,
      approx: p.approx,
      cycle: spans[i] ?? null,
      duration: length(p),
      peak: peak || "—",
      notes: [...extras, pain && "severe pain or missed activities"].filter(Boolean).join(", ") || "—",
    };
  });
  const since = recent[0]?.start || "0000";
  const logs = Object.entries(db.logs || {}).filter(([d]) => d >= since);
  const counts = {};
  for (const [, l] of logs)
    for (const s of l.symptoms || []) {
      counts[s] ??= { days: 0, severe: 0 };
      counts[s].days++;
      if (l.severity === "Severe") counts[s].severe++;
    }
  const top = Object.entries(counts)
    .sort((a, b) => b[1].days - a[1].days)
    .slice(0, 8);
  const lens = rows.map((r) => r.cycle).filter(Boolean);
  const durs = rows.map((r) => r.duration).filter(Boolean);
  const flags = (db.safetyFlags || []).filter((f) => f.status !== "resolved" || f.resolvedOn >= since);
  return (
    <div className="cy hl-doctor">
      <h2 className="noprint">Doctor visit summary</h2>
      <button className="primary noprint" onClick={() => window.print()}>
        <Printer size={17} /> Print or save as PDF
      </button>
      <h2 className="printonly">Menstrual cycle summary</h2>
      <p>
        Recorded by the patient in Luma. Generated {fmt(today(), "d MMMM yyyy")}. Dates are as logged; estimates are
        not measurements.
      </p>
      {!!db.settings?.conditions?.length && (
        <p>
          <b>Noted context:</b> {db.settings.conditions.join(", ")}
        </p>
      )}
      <h3>Overview (last {rows.length} periods)</h3>
      <p>
        {lens.length
          ? `Cycle length median ${median(lens)} days (range ${Math.min(...lens)}–${Math.max(...lens)}, ${lens.length} cycles). `
          : "No complete cycles recorded. "}
        {durs.length ? `Bleeding duration median ${median(durs)} days (range ${Math.min(...durs)}–${Math.max(...durs)}).` : ""}
      </p>
      <table className="hl-table">
        <thead>
          <tr>
            <th>Start</th>
            <th>Cycle length</th>
            <th>Days bled</th>
            <th>Heaviest flow</th>
            <th>Notes</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.start}>
              <td>
                {fmt(r.start, "d MMM yyyy")}
                {r.approx ? " (approx.)" : ""}
              </td>
              <td>{r.cycle ? r.cycle + " d" : "—"}</td>
              <td>{r.duration ? r.duration + " d" : "—"}</td>
              <td>{r.peak}</td>
              <td>{r.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Most logged symptoms</h3>
      {top.length ? (
        <table className="hl-table">
          <thead>
            <tr>
              <th>Symptom</th>
              <th>Days logged</th>
              <th>Days rated severe</th>
            </tr>
          </thead>
          <tbody>
            {top.map(([s, c]) => (
              <tr key={s}>
                <td>{s}</td>
                <td>{c.days}</td>
                <td>
                  {c.severe} ({Math.round((100 * c.severe) / c.days)}%)
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No symptoms logged in this period.</p>
      )}
      <h3>Health notes from Luma</h3>
      {flags.length ? (
        flags.map((f) => (
          <p key={f.ruleId + f.firstSeen}>
            <b>{RULES[f.ruleId]?.title}</b> ({f.status}, first noticed {fmt(f.firstSeen)}): {f.evidence?.text}
          </p>
        ))
      ) : (
        <p>None.</p>
      )}
      <p className="muted">
        Health notes are based on simple thresholds applied to self-recorded data and are awaiting clinical review.{" "}
        {NOT_ADVICE}
      </p>
      <button className="noprint" onClick={close}>
        Close
      </button>
    </div>
  );
}

export function FertilityNote() {
  return (
    <p className="muted">
      <Info size={15} /> {DISCLAIMER}
    </p>
  );
}
