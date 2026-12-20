import React, { useState } from "react";
import {
  Timer,
  MoreHorizontal,
  ArrowRight,
  Check,
  Ellipsis,
} from "lucide-react";
import { hour, local, time, lengthText, createSession, sleepAt } from "./timer";
const types = [
  "Pad",
  "Tampon",
  "Cup",
  "Disc",
  "Period underwear",
  "Reusable pad",
  "Other",
];
function Glyph({ type }) {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 32 32"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {type === "Pad" ? (
        <g transform="rotate(32 16 16)">
          <rect x="10" y="2" width="12" height="28" rx="6" />
          <path d="M10 11Q2 16 10 21M22 11Q30 16 22 21M16 9v14" />
        </g>
      ) : type === "Tampon" ? (
        <g transform="rotate(30 16 16)">
          <rect x="11" y="2" width="9" height="19" rx="4" />
          <path d="M15.5 21q-1 11 7 7M15.5 8v8" />
        </g>
      ) : type === "Cup" ? (
        <>
          <rect x="5" y="4" width="22" height="4" rx="2" />
          <path d="M7 8Q8 24 14 24V29H18V24Q24 24 25 8M12 12l1 5" />
        </>
      ) : (
        <path strokeWidth="3" d="M7 16h.1M16 16h.1M25 16h.1" />
      )}
    </svg>
  );
}
export function Product({ p, now, open, replace, snooze, settings: s }) {
  const hard = p?.max && p.max <= now;
  const left = p?.due - now;
  return (
    <section className="card product">
      <div className="cardTitle">
        <span className="tile">
          <Timer />
        </span>
        <h2>{p ? p.name || p.type : "Product timer"}</h2>
        <button
          className="icon"
          aria-label={p ? "Manage product" : "Product options"}
          onClick={() => open("product", p ? "manage" : "More")}
        >
          {p ? <MoreHorizontal /> : <ArrowRight />}
        </button>
      </div>
      {!p ? (
        <>
          <p>Choose a product to start a change reminder.</p>
          <div className="pickers">
            {["Pad", "Tampon", "Cup", "More"].map((t) => (
              <button
                className="pick"
                key={t}
                onClick={() => open("product", t)}
              >
                <Glyph type={t} />
                <span>{t}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="timeBig" role="timer">
            {hard ? "Remove now" : lengthText(left > 0 ? left + 59999 : left)}{" "}
            <small>
              {hard ? "Limit reached" : left > 0 ? "left" : "overdue"}
            </small>
          </div>
          <progress
            max="1"
            value={Math.min(1, (now - p.start) / (p.due - p.start))}
          />
          <p>
            Started {time(p.start)} · Used {lengthText(now - p.start)}
            <br />
            Check at {time(p.due)}
            {p.max ? " · Limit " + time(p.max) : ""}
          </p>
          {hard && p.type === "Tampon" && (
            <div className="warning">
              Never wear a tampon beyond eight hours. If sudden fever, vomiting,
              dizziness or a sunburn-like rash occurs, remove it and seek
              immediate medical attention.
            </div>
          )}
          {p.paused && <p className="warning">Checks paused</p>}
          {s.sleep && p.max && sleepAt(s, p.max) && (
            <p className="warning">
              Wear limit falls during sleep. Plan removal before then.
            </p>
          )}
          <div className="row">
            <button className="primary" onClick={() => replace()}>
              <Check size={17} /> Changed now
            </button>
            <button onClick={() => open("product", "manage")}>More</button>
            {left <= 0 &&
              !p.paused &&
              !hard &&
              (!p.max || now + s.snooze * 60000 < p.max) && (
                <button onClick={snooze}>Snooze {s.snooze}m</button>
              )}
          </div>
        </>
      )}
    </section>
  );
}
export function Editor({ arg, p, replace, settings: s, save, db, close }) {
  const [mode, setMode] = useState(arg === "manage" ? "manage" : "new");
  const [type, choose] = useState(
    arg === "More" ? "Disc" : arg === "manage" ? p?.type : arg,
  );
  const [stamp, stampSet] = useState("");
  const [prefs, set] = useState(s.prefs[type] || { hours: 4 });
  const [extra, detail] = useState({});
  const change = (k) => (e) => set({ ...prefs, [k]: e.target.value });
  const start = stamp ? +new Date(stamp) : Date.now();
  const last = db.sessions.at(-1);
  const invalid =
    start > Date.now() || start < (p?.start || last?.end || last?.start || 0);
  const limit =
    type === "Tampon" ? Math.min(+prefs.limit || 8, 8) : +prefs.limit;
  const bad = limit && +prefs.hours > limit;
  function finish(e) {
    e.preventDefault();
    if (invalid) return;
    if (mode === "new") replace(start, { ...prefs, type }, extra);
    else replace(start, mode === "earlier" ? undefined : null, extra);
  }
  return (
    <form className="stack" onSubmit={finish}>
      <h2>
        {mode === "new"
          ? p
            ? "Switch product"
            : "Start product timer"
          : mode === "manage"
            ? "Manage timer"
            : mode === "earlier"
              ? "Changed earlier"
              : "Remove product"}
      </h2>
      {mode === "manage" ? (
        <>
          <button type="button" onClick={() => setMode("earlier")}>
            Changed earlier
          </button>
          <button type="button" onClick={() => setMode("new")}>
            Switch product
          </button>
          <button type="button" onClick={() => setMode("remove")}>
            Remove product
          </button>
          <button
            type="button"
            onClick={() => {
              save({
                sessions: [
                  ...db.sessions.slice(0, -1),
                  { ...p, paused: !p.paused },
                ],
              });
              close();
            }}
          >
            {p.paused ? "Resume reminders" : "Pause reminders including limits"}
          </button>
          <button
            type="button"
            onClick={() => replace(null, null, { stopped: true })}
          >
            Stop tracking without recording removal
          </button>
        </>
      ) : (
        <>
          {mode === "new" && (
            <>
              <label>
                Product
                <select
                  value={type}
                  onChange={(e) => {
                    choose(e.target.value);
                    set(s.prefs[e.target.value] || { hours: 4 });
                  }}
                >
                  {types.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              {type === "Other" && (
                <label>
                  Product name
                  <input
                    required
                    value={prefs.name || ""}
                    onChange={change("name")}
                  />
                </label>
              )}
              <label>
                Check after
                <select value={prefs.hours} onChange={change("hours")}>
                  {[
                    0.5,
                    1,
                    2,
                    3,
                    4,
                    5,
                    6,
                    ...(type === "Tampon" ? [7, 8] : []),
                  ].map((n) => (
                    <option key={n} value={n}>
                      {n === 0.5 ? "30 minutes" : n + " h"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Manufacturer limit in hours (optional)
                <input
                  type="number"
                  step=".5"
                  min=".5"
                  max={type === "Tampon" ? 8 : 24}
                  value={prefs.limit || ""}
                  onChange={change("limit")}
                  placeholder={
                    type === "Tampon"
                      ? "8 hours maximum"
                      : "Check the product label"
                  }
                />
              </label>
              <label>
                Size or absorbency (optional)
                <input onChange={change("size")} value={prefs.size || ""} />
              </label>
              <div className="muted">
                {type === "Tampon"
                  ? "Change every 4–8 hours. Never exceed 8 hours."
                  : type.includes("ad")
                    ? "Change every few hours or sooner for heavy flow."
                    : "Follow the label. Without a limit only a check is scheduled."}{" "}
                Reminders may be delayed.
              </div>
              {!!bad && (
                <div className="warning">
                  Choose a check within the label limit.
                </div>
              )}
            </>
          )}
          <label>
            {mode === "remove" ? "Removed" : "Applied"} at · leave blank for now
            <input
              type="datetime-local"
              required={mode === "earlier"}
              value={stamp}
              max={local(Date.now())}
              onChange={(e) => stampSet(e.target.value)}
            />
          </label>
          {invalid && (
            <span className="warning">
              Choose a time after your previous entry and no later than now.
            </span>
          )}
          {p && (
            <details>
              <summary>Previous product details</summary>
              <label>
                Saturation
                <select
                  onChange={(e) =>
                    detail({ ...extra, saturation: e.target.value })
                  }
                >
                  <option></option>
                  <option>Low</option>
                  <option>Half</option>
                  <option>Full</option>
                </select>
              </label>
              {["Leakage", "Overnight leak", "Irritation", "Discomfort"].map(
                (x) => (
                  <label key={x}>
                    <input
                      type="checkbox"
                      checked={!!extra[x]}
                      onChange={() => detail({ ...extra, [x]: !extra[x] })}
                    />
                    {x}
                  </label>
                ),
              )}
            </details>
          )}
          <button
            className="primary"
            disabled={invalid || !!(mode === "new" && bad)}
          >
            {mode === "new"
              ? p
                ? "Switch now"
                : "Start timer"
              : mode === "remove"
                ? "Record removal"
                : "Save change"}
          </button>
        </>
      )}
    </form>
  );
}
