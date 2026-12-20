import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { get, update } from "idb-keyval";
import { format, addDays, parseISO, differenceInCalendarDays } from "date-fns";
import {
  House,
  CalendarDays,
  CirclePlus,
  ChartNoAxesCombined,
  History as Clock,
  Settings,
  Bell,
  Plus,
  Orbit,
  Droplet,
  HeartPulse,
  ArrowRight,
  X,
  Smile,
  Cloud,
  Activity,
  Flower2,
  Zap,
  Moon,
} from "lucide-react";
import "./style.css";
import { Landscape, Logo } from "./Art";
import { Calendar, History, Insights, Log, Period, forecast } from "./Cycles";
import { Product, Editor } from "./Product";
import {
  PhaseCard,
  NextPeriodCard,
  UrgentAlerts,
  DiscussCards,
  DoctorSummary,
  usePhase,
} from "./Health";
import { phaseLabel } from "./prediction/phases.mjs";
import { logEntry } from "./prediction/engine.mjs";
import { evaluate, mergeFlags } from "./safety.mjs";
import { Preferences } from "./Preferences";
import { schedule, defaults, iso, createSession } from "./timer";
import { syncPush, pushStatus } from "./push";
import "./extras.css";
const key = "luma-v1";
const empty = {
  periods: [],
  logs: {},
  sessions: [],
  settings: defaults,
  forecastLog: [],
  safetyFlags: [],
  // Reserved for future BBT, LH, mucus and wearable data. No UI yet.
  observations: { bbt: [], lh: [], mucus: [], wearable: [] },
};
const channel = new BroadcastChannel(key);
const nav = {
  Today: House,
  Calendar: CalendarDays,
  Log: CirclePlus,
  Insights: ChartNoAxesCombined,
  History: Clock,
};
const views = { Calendar, History, Insights };
const sheets = {
  log: Log,
  period: Period,
  product: Editor,
  settings: Preferences,
  doctor: DoctorSummary,
};
const short = (d) => format(parseISO(d), "MMM d");
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js", {updateViaCache:"none"}).catch(console.error);
function App({ initial }) {
  const [db, setDB] = useState(initial),
    [page, go] = useState("Today"),
    [modal, show] = useState(null),
    [now, tick] = useState(Date.now()),
    [toast, tell] = useState(null),
    [status, state] = useState("checking"),
    [alert, warn] = useState(""),
    [attempt, retry] = useState(0);
  const timer = useRef(),
    dialog = useRef(),
    callback = useRef(),
    current = useRef(db);
  const today = iso(now),
    s = db.settings,
    f = forecast(db),
    last = db.sessions.at(-1),
    p = last && !last.end && !last.stopped ? last : null;
  function open(name, arg) {
    show({ name, arg });
  }
  function close() {
    show(null);
  }
  function notice(text, undo) {
    tell({ text, undo });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => tell(null), 5000);
  }
  function save(patch, undo, silent) {
    const old = current.current;
    // Leaving hormonal contraception, pregnancy or breastfeeding restarts the
    // cycle history used for estimates. Older records are kept, not changed.
    if (
      patch.settings &&
      ["Hormonal contraception", "Pregnant", "Breastfeeding"].some(
        (c) =>
          old.settings.conditions.includes(c) &&
          !patch.settings.conditions.includes(c),
      )
    )
      patch.settings.baseline = today;
    const next = { ...old, ...patch, revision: crypto.randomUUID() };
    if (patch.periods || patch.settings) {
      // forecastLog: one entry per issued forecast (model v2), kept for
      // accuracy tracking. The v1 `estimates` list is left untouched.
      const entry = logEntry(forecast(next), today);
      const previous = old.forecastLog?.at(-1);
      const same = (a, b) =>
        a &&
        b &&
        ["basedOn", "best", "q10", "q90", "confidence", "model"].every(
          (k) => a[k] === b[k],
        );
      if (entry && !same(entry, previous))
        next.forecastLog = [
          ...(old.forecastLog || []),
          { ...entry, created: Date.now(), revision: next.revision },
        ];
    }
    current.current = next;
    setDB(next);
    tell(null);
    update(key, (v) => {
      if (v?.revision !== old.revision) throw Error("Newer data detected");
      return next;
    })
      .then(() => {
        channel.postMessage("refresh");
        if (!silent) notice(
          "Saved",
          undo &&
            (() => {
              if (current.current === next) save(undo);
            }),
        );
      })
      .catch(async () => {
        current.current = (await get(key)) || empty;
        setDB(current.current);
        warn("Could not save. Check storage or newer changes in another tab.");
      });
  }
  function replace(at = Date.now(), pref, extra = {}) {
    const sessions = db.sessions.slice();
    if (p) sessions[sessions.length - 1] = { ...p, end: at, ...extra };
    // "Changed now" repeats the current product. Use its saved preferences,
    // falling back to the session's own settings if none are saved.
    const own = p && { hours: p.hours, limit: p.limit, name: p.name, size: p.size };
    const choice =
      pref === undefined && p ? { ...own, ...s.prefs[p.type], type: p.type } : pref;
    const patch = { sessions };
    if (choice) {
      sessions.push(createSession(choice, at));
      patch.settings = { ...s, prefs: { ...s.prefs, [choice.type]: choice } };
    }
    save(patch, { sessions: db.sessions, settings: s });
    tick(Date.now());
    close();
  }
  function snooze() {
    const due = Date.now() + s.snooze * 60000;
    if (!p || p.paused || (p.max && due >= p.max))
      return notice("Cannot snooze beyond the wear limit.");
    save({ sessions: [...db.sessions.slice(0, -1), { ...p, due }] });
  }
  async function refresh() {
    state(await pushStatus().catch(() => "unavailable"));
  }
  callback.current = ({ action, id }) => {
    go("Today");
    if (p && p.id === id && !p.paused) {
      if (action === "change" && Date.now() >= p.due) replace();
      else if (action === "snooze") snooze();
      else open("product", "manage");
    }
  };
  useEffect(() => {
    refresh();
    const query = new URLSearchParams(location.search);
    if (query.has("action")) {
      callback.current(Object.fromEntries(query));
      history.replaceState({}, "", "/");
    }
    const listener = (e) => callback.current(e.data);
    navigator.serviceWorker?.addEventListener("message", listener);
    channel.onmessage = async () => {
      const v = await get(key);
      if (v) {
        current.current = v;
        setDB(v);
        close();
        notice("Updated in another tab");
      }
    };
    const interval = setInterval(() => tick(Date.now()), 10000);
    const resume = () => {
      tick(Date.now());
      refresh();
      retry((v) => v + 1);
    };
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", resume);
      navigator.serviceWorker?.removeEventListener("message", listener);
    };
  }, []);
  useEffect(() => {
    if (status !== "enabled") return;
    let active = true;
    syncPush(schedule(s, p, f, Date.now()))
      .then(() => active && warn(""))
      .catch((e) => active && warn(e.message));
    return () => {
      active = false;
    };
  }, [db, status, today, attempt]);
  // Safety rules run on-device against recorded data. Merging never deletes
  // flags; it only updates when something changed (no "Saved" toast).
  useEffect(() => {
    const merged = mergeFlags(db, evaluate(db, now), now);
    const sig = (fl) =>
      JSON.stringify(
        (fl || []).map((x) => [
          x.ruleId,
          x.status,
          x.lastSeen,
          x.current,
          x.evidence?.key,
          x.resolvedOn,
        ]),
      );
    if (sig(merged) !== sig(db.safetyFlags))
      save({ safetyFlags: merged }, undefined, true);
  }, [db, now]);
  useEffect(() => {
    if (modal) {
      dialog.current.showModal();
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [modal]);
  const View = views[page],
    Sheet = sheets[modal?.name];
  const props = {
    db,
    save,
    open,
    close,
    arg: modal?.arg,
    p,
    replace,
    snooze,
    settings: s,
    status,
    refresh,
    now,
  };
  const log = db.logs[today] || { symptoms: [], extras: [] };
  function quick(x) {
    const before = log.symptoms;
    const symptoms = before.includes(x)
      ? before.filter((y) => y !== x)
      : [...before, x];
    save(
      {
        logs: {
          ...db.logs,
          [today]: {
            ...log,
            symptoms,
            ...(!symptoms.length ? { severity: "", impact: "" } : {}),
            none: false,
            updated: Date.now(),
            revisions: db.logs[today]
              ? [...(log.revisions || []), { ...log, revisions: undefined }]
              : [],
          },
        },
      },
      { logs: db.logs },
    );
  }
  const lastPeriod = db.periods
    .toSorted((a, b) => a.start.localeCompare(b.start))
    .at(-1);
  const { ph } = usePhase(db, f);
  const check =
    f.check &&
    (db.asked?.id !== lastPeriod?.id ||
      (db.asked?.answer === "Later" && db.asked.date !== today));
  const ordered = db.periods.toSorted((a, b) => a.start.localeCompare(b.start));
  const choices = s.favorites
    ? s.favorites
        .slice(0, 5)
        .map((x) => [
          x,
          {
            Cramps: Activity,
            Bloating: Cloud,
            Fatigue: Moon,
            Headache: Zap,
            "Mood changes": Smile,
          }[x] || Flower2,
        ])
    : [
        ["Cramps", Activity],
        ["Bloating", Cloud],
        ["Fatigue", Moon],
        ["Headache", Zap],
        ["Mood changes", Smile],
      ];
  const past = ordered
    .filter(
      (v, i) =>
        !v.approx &&
        !ordered[i + 1]?.approx &&
        v !== lastPeriod &&
        f.day &&
        iso(addDays(parseISO(v.start), f.day - 1)) < ordered[i + 1]?.start,
    )
    .map((v) => db.logs[iso(addDays(parseISO(v.start), f.day - 1))])
    .filter((x) => x && (x.none || x.symptoms.length));
  const common = past
    .flatMap((l) => l.symptoms)
    .reduce((a, k) => a.set(k, (a.get(k) || 0) + 1), new Map());
  const top = [...common].sort((a, b) => b[1] - a[1])[0];
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <Logo />
          Luma
        </div>
        <nav>
          {Object.entries(nav).map(([name, Icon]) => (
            <button
              key={name}
              className={page === name ? "active" : ""}
              aria-current={page === name ? "page" : undefined}
              onClick={() => {
                if (name === "Log") open("log", today);
                else {
                  go(name);
                  window.scrollTo(0, 0);
                }
              }}
            >
              <Icon />
              <span>{name}</span>
            </button>
          ))}
        </nav>
        <button
          className="settings"
          onClick={() => open("settings", "profile")}
        >
          <Settings />
          Settings
        </button>
      </aside>
      <main className="content">
        <header className="pagehead">
          <div>
            <h1>{page}</h1>
            <p>{format(now, "EEEE, MMMM d, yyyy")}</p>
          </div>
          <div className="row">
            <button
              className="icon"
              aria-label="Reminders"
              onClick={() => open("settings")}
            >
              <Bell />
            </button>
            <button
              className="icon mobileOnly"
              aria-label="Settings"
              onClick={() => open("settings", "profile")}
            >
              <Settings />
            </button>
            <button className="primary" onClick={() => open("log", today)}>
              <Plus size={19} />
              Log entry
            </button>
          </div>
        </header>
        {p && p.due <= now && !p.paused && page !== "Today" && (
          <div className="warning" role="status">
            Time to check in{" "}
            <button onClick={() => go("Today")}>View timer</button>
          </div>
        )}
        {alert && (
          <div className="warning" role="alert">
            {alert}{" "}
            <button
              onClick={() => {
                warn("");
                retry((x) => x + 1);
              }}
            >
              Retry
            </button>
          </div>
        )}
        <UrgentAlerts db={db} save={save} />
        <div className={"page " + (p ? "running" : "")} key={page}>
          {View ? (
            <View {...props} />
          ) : (
            <>
              <section className="hero">
                <Landscape />
                <div className="heroCopy">
                  <div className="eyebrow">
                    <Orbit size={18} /> MY CYCLE
                  </div>
                  <h2>
                    {f.day
                      ? "Cycle day " + f.day
                      : lastPeriod
                        ? "Cycle in progress"
                        : "Track your cycle"}
                  </h2>
                  <p>
                    {f.ongoing
                      ? "Period in progress. "
                      : ph
                        ? phaseLabel(ph) + ". "
                        : ""}
                    {f.mid
                      ? "Next period: best estimate " +
                        short(f.mid) +
                        " (possibly " +
                        short(f.early) +
                        " – " +
                        short(f.late) +
                        ")."
                      : lastPeriod
                        ? f.reason
                        : "Log your period to see your cycle days and personal predictions."}
                  </p>
                  <button
                    className="primary"
                    onClick={() => open("period", f.ongoing || today)}
                  >
                    <Droplet size={18} />
                    {f.ongoing ? "Update period" : "Start period"}
                  </button>
                  <button
                    className="ghost"
                    onClick={() =>
                      lastPeriod
                        ? go("Insights")
                        : open("period", iso(addDays(now, -1)))
                    }
                  >
                    {lastPeriod ? "View insights" : "Add past dates"}
                  </button>
                </div>
              </section>
              {check && (
                <div className="card">
                  <h2>Did another period begin?</h2>
                  <div className="row">
                    <button onClick={() => open("period", today)}>
                      Yes, I forgot to log it
                    </button>
                    {[
                      ["No", "No"],
                      ["Unsure", "I'm unsure"],
                      ["Later", "Ask me later"],
                    ].map(([x, label]) => (
                      <button
                        key={x}
                        onClick={() =>
                          save({
                            asked: {
                              id: lastPeriod.id,
                              answer: x,
                              date: today,
                            },
                            ...(x === "Unsure"
                              ? { uncertain: lastPeriod.id }
                              : {}),
                          })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p>
                    Your period is later than your usual range. Luma never adds
                    a period for you: if one started, log it with its real date.
                  </p>
                </div>
              )}
              <div className="week">
                {Array.from({ length: 7 }, (_, i) => {
                  const d = addDays(now, i - 3),
                    k = iso(d);
                  return (
                    <button
                      key={k}
                      className={
                        "day " +
                        (i === 3 ? "selected " : "") +
                        (db.logs[k] ||
                        db.periods.some(
                          (v) =>
                            v.start <= k &&
                            (v.end || (v.ongoing ? today : v.start)) >= k,
                        )
                          ? "marked"
                          : "")
                      }
                      aria-label={format(d, "MMMM d")}
                      onClick={() =>
                        k > today ? go("Calendar") : open("log", k)
                      }
                    >
                      <span>{format(d, "EEE")}</span>
                      <b>{format(d, "d")}</b>
                    </button>
                  );
                })}
              </div>
              <div className="duo">
                <Product {...props} />
                <section className="card checkin">
                  <div className="cardTitle">
                    <span className="tile">
                      <HeartPulse />
                    </span>
                    <h2>Daily check-in</h2>
                    <button
                      className="icon"
                      aria-label="Open daily log"
                      onClick={() => open("log", today)}
                    >
                      <ArrowRight />
                    </button>
                  </div>
                  <p>
                    {log.flow
                      ? "Flow · " + log.flow
                      : "How are you feeling today?"}
                  </p>
                  <div className="chips">
                    {[...choices, ["More", Plus]].map(([x, I]) => (
                      <button
                        className={
                          "chip " + (log.symptoms.includes(x) ? "selected" : "")
                        }
                        key={x}
                        aria-pressed={log.symptoms.includes(x)}
                        onClick={() =>
                          x === "More" ? open("log", today) : quick(x)
                        }
                      >
                        <I size={17} />
                        {x}
                      </button>
                    ))}
                  </div>
                </section>
              </div>
              <div className="duo hl-duo">
                <PhaseCard db={db} f={f} />
                <NextPeriodCard f={f} />
              </div>
              <div className="hl-safety">
                <DiscussCards db={db} save={save} />
              </div>
              {p && status !== "enabled" && (
                <div className="card">
                  <strong>Timer running on this device</strong>
                  <p>Enable notifications for checks while Luma is closed.</p>
                  <button onClick={() => open("settings")}>
                    Set up reminders
                  </button>
                </div>
              )}
              {top && (
                <section className="card">
                  <h2>On day {f.day}</h2>
                  <p>
                    You logged {top[0].toLowerCase()} in {top[1]} of{" "}
                    {
                      past.filter((x) => x.none || x.symptoms.includes(top[0]))
                        .length
                    }{" "}
                    previous cycles with a symptom check-in on this day.{" "}
                    {past.length < 3 ? "Early observation." : ""}
                  </p>
                </section>
              )}
            </>
          )}
        </div>
      </main>
      {Sheet && (
        <dialog
          ref={dialog}
          className="backdrop"
          onCancel={close}
          onClick={(e) => {
            if (e.target === dialog.current) close();
          }}
        >
          <section className="sheet">
            <button className="icon dismiss" aria-label="Close" onClick={close}>
              <X />
            </button>
            <Sheet {...props} />
          </section>
        </dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast.text}{" "}
          {toast.undo && (
            <button
              onClick={() => {
                toast.undo();
                tell(null);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
const root = createRoot(document.getElementById("root"));
get(key)
  .then((v) => root.render(<App initial={v || empty} />))
  .catch(() => root.render(<p>Allow browser storage to use Luma.</p>));

