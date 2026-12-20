import React, { useState } from "react";
import { enablePush, disablePush, testPush } from "./push";
import { anchorOf } from "./timer";
export function Preferences({ db, save, status, refresh, close, arg }) {
  const [s, set] = useState(db.settings);
  const [note, msg] = useState("");
  const [busy, wait] = useState(false);
  const update = (k, v) => set({ ...s, [k]: v });
  const toggle = (k, label) => (
    <label className="switchrow">
      <input
        type="checkbox"
        checked={!!s[k]}
        onChange={() => update(k, !s[k])}
      />
      {label}
    </label>
  );
  const clock = (k, label) => (
    <label>
      {label}
      <input
        required
        type="time"
        value={s[k]}
        onChange={(e) => update(k, e.target.value)}
      />
    </label>
  );
  const list = (k, values) => (
    <div className="chips">
      {values.map((x) => (
        <button
          type="button"
          key={x}
          className={"chip " + (s[k].includes(x) ? "selected" : "")}
          aria-pressed={s[k].includes(x)}
          onClick={() =>
            update(
              k,
              s[k].includes(x) ? s[k].filter((v) => x !== v) : [...s[k], x],
            )
          }
        >
          {k === "leads" ? (x ? x + "d before" : "On the day") : x}
        </button>
      ))}
    </div>
  );
  async function run(fn) {
    wait(true);
    try {
      await fn();
      await refresh();
      msg(
        fn === testPush
          ? "Scheduled. Close Luma now and look for a notification in 30 seconds."
          : "Notification status updated.",
      );
    } catch (e) {
      msg(e.message);
    } finally {
      wait(false);
    }
  }
  const nested = (k, sub, v) => update(k, { ...(s[k] || {}), [sub]: v });
  const safety = s.safety || {};
  const insights = (
    <>
      <h3>Cycle insights</h3>
      <label className="switchrow">
        <input
          type="checkbox"
          checked={s.fertility?.visible !== false}
          onChange={(e) => nested("fertility", "visible", e.target.checked)}
        />
        Show fertility information (estimated fertile window and ovulation)
      </label>
      <span className="muted">
        Calendar estimates can't confirm ovulation. They aren't contraception
        and can't identify "safe days".
      </span>
      <h3>Health notes</h3>
      <label className="switchrow">
        <input
          type="checkbox"
          checked={safety.discuss !== false}
          onChange={(e) => nested("safety", "discuss", e.target.checked)}
        />
        Show "worth discussing with a doctor" cards
      </label>
      <label className="switchrow">
        <input
          type="checkbox"
          checked={safety.urgent !== false}
          onChange={(e) => {
            if (
              !e.target.checked &&
              !window.confirm(
                "Turn off \"seek care promptly\" alerts? Luma will no longer warn you about possible toxic shock symptoms while using a tampon, cup or disc.",
              )
            )
              return;
            nested("safety", "urgent", e.target.checked);
          }}
        />
        Show "seek care promptly" alerts
      </label>
    </>
  );
  const profile = (
    <>
      {insights}
      <h3>Cycle context</h3>
      <span className="muted">Optional · only saved on this browser</span>
      {list("conditions", [
        "Irregular cycles",
        "PCOS",
        "Suspected PCOS",
        "Endometriosis",
        "Thyroid condition",
        "Hormonal contraception",
        "Pregnant",
        "Breastfeeding",
        "Other",
        "Unsure",
      ])}
    </>
  );
  const invalid = s.sleep && s.bed <= s.wake;
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        save({ settings: s });
        close();
      }}
    >
      <h2>{arg === "profile" ? "Settings" : "Reminders"}</h2>
      {arg === "profile" && profile}
      <h3>Notifications · {status}</h3>
      <div className="row">
        <button
          type="button"
          disabled={busy}
          onClick={() => run(status === "enabled" ? disablePush : enablePush)}
        >
          {status === "enabled"
            ? "Disable notifications"
            : "Enable notifications"}
        </button>
        {status === "enabled" && (
          <button type="button" disabled={busy} onClick={() => run(testPush)}>
            Test in 30 seconds
          </button>
        )}
      </div>
      {note && <span role="status">{note}</span>}
      <span className="muted">
        On iPhone, add Luma to your Home Screen first and open it there. If
        blocked, allow notifications in site settings. Delivery depends on
        connectivity and device settings. Use a separate alarm for time-critical
        checks.
      </span>
      {toggle("details", "Show details and quick actions on lock screen")}
      <div className="muted">
        Preview · Luma — {s.details ? "Check your product" : "Time to check in"}
      </div>
      <label>
        Snooze
        <select
          value={s.snooze}
          onChange={(e) => update("snooze", +e.target.value)}
        >
          {[5, 10, 15].map((x) => (
            <option key={x} value={x}>
              {x} minutes
            </option>
          ))}
        </select>
      </label>
      <h3>Period reminders</h3>
      {list("leads", [7, 3, 1, 0])}
      <label>
        Count reminders from
        <select
          value={anchorOf(s)}
          onChange={(e) => nested("reminders", "anchor", e.target.value)}
        >
          <option value="rangeStart">Start of the likely range (earlier)</option>
          <option value="mostLikely">Best estimate</option>
        </select>
      </label>
      {clock("at", "Remind me at")}
      <h3>Sleep</h3>
      {toggle("sleep", "Check 15 minutes before bed and at wake-up")}
      {s.sleep && (
        <>
          <div className="row">
            {clock("bed", "Bedtime")}
            {clock("wake", "Wake-up")}
          </div>
          {invalid && (
            <span className="warning">
              Choose an evening bedtime and a morning wake-up.
            </span>
          )}
          {toggle("overnight", "Keep product checks during sleep")}
          <span className="muted">
            Sleep reminders refresh for the next week each time you open Luma.
            Wear limits still apply overnight. Routine period alerts move to
            wake-up.
          </span>
          {!s.overnight && (
            <div className="warning">
              Routine checks during sleep will be skipped. Plan changes before
              bed.
            </div>
          )}
        </>
      )}
      {arg !== "profile" && profile}
      <button className="primary" disabled={invalid}>
        Save settings
      </button>
      <details>
        <summary>About Luma & getting help</summary>
        <p>
          Records live in this browser. Clearing its storage loses them. When
          enabled, push subscriptions and reminder timing sync with Convex.
          Forecasts are estimates, tested on synthetic data but not yet on
          real-world data. Never use them for
          contraception.
        </p>
        <p>
          Talk with a clinician about heavy, irregular or unexpected bleeding.
          Seek urgent help for severe or worsening pelvic pain that painkillers
          haven't relieved. If you experience sudden fever, dizziness, vomiting
          or a sunburn-like rash while using a tampon, remove it and seek
          immediate medical attention.
        </p>
        <a href="https://www.fda.gov/medical-devices/menstrual-product-options-facts-and-safe-use/tampons">
          FDA guidance
        </a>{" "}
        · <a href="https://www.nhs.uk/symptoms/period-pain/">NHS guidance</a>
      </details>
    </form>
  );
}

