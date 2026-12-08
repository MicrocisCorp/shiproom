// The main process owns delivery. Only product events and application frame locations enter the outbox.
const { randomUUID } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { PostHog } = require("posthog-node");
const path = require("node:path");
const fs = require("node:fs");

function exception(source, error) {
  const name = ["TypeError","RangeError","SyntaxError","ReferenceError","AbortError"].includes(error?.name) ? error.name : "Error";
  const code = ["ENOENT","EACCES","EPERM","ENOSPC","ECONNRESET","ETIMEDOUT"].includes(error?.code) ? error.code : "";
  const title = source + (code ? " (" + code + ")" : "");
  const frames = [];
  for (const line of String(error?.stack ?? "").slice(0, 16000).split("\n").slice(1, 25)) {
    const match = line.match(/\/(main\.cjs|preload\.cjs|host\.cjs|index-[\w-]+\.js):(\d+):(\d+)\)?$/);
    if (match) frames.push("    at app://shiproom/" + match.slice(1).join(":"));
  }
  return { name, title, stack: [name + ": " + title, ...frames].join("\n") };
}

const outcomes = new Set(["created","approved","reviewed","merged","decided","turn-finished","turn-failed","merge-conflict","task-blocked",
  "refused","session-started","submitted","permission-asked","permission-answered","task-started","list-sent","round-started","task-resumed","task-dropped"]);
function analytics(config, folder, { version, mode, client, retryMs = 5000 }) {
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(folder, "reports.sqlite"));
  db.exec("PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS queue (id INTEGER PRIMARY KEY, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS identity (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
  db.prepare("INSERT OR IGNORE INTO identity VALUES (1, ?)").run(randomUUID());
  const distinctId = db.prepare("SELECT value FROM identity WHERE id=1").get().value;
  db.exec("CREATE TABLE IF NOT EXISTS activity_days (day TEXT PRIMARY KEY, seconds INTEGER NOT NULL DEFAULT 0, errors INTEGER NOT NULL DEFAULT 0)");
  const addActivity = db.prepare(`INSERT INTO activity_days(day,seconds,errors) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET seconds=min(86400,seconds+excluded.seconds),errors=min(1000000,errors+excluded.errors)`);
  const recentActivity = db.prepare("SELECT day,seconds,errors FROM activity_days WHERE day>=date('now','-29 days') ORDER BY day");
  let region, lastSample, lastFocused=false, focusedSeconds=0;
  const session = randomUUID();
  const token = config.SHIPROOM_POSTHOG_PROJECT_TOKEN;
  let sendingId, acknowledged;
  let requireAck = false;
  if (!client && token && /^https:\/\//.test(config.SHIPROOM_POSTHOG_HOST ?? "")) {
    requireAck = true;
    client = new PostHog(token, { host: config.SHIPROOM_POSTHOG_HOST, disableGeoip: true, fetchRetryCount: 0,
      enableExceptionAutocapture: false, requestTimeout: 6000,
      async fetch(url, init) {
        const response = await fetch(url, { ...init, redirect: "error" });
        if (new URL(url).pathname === "/i/v1/analytics/events" && response.ok) {
          const result = (await response.clone().json()).results?.[sendingId];
          acknowledged = ["ok", "warning"].includes(result?.result) || result?.details === "duplicate_event_uuid";
        }
        return response;
      } });
  }
  const insert = db.prepare("INSERT INTO queue(payload) VALUES (?)");
  const oldest = db.prepare("SELECT * FROM queue ORDER BY id LIMIT 1");
  const remove = db.prepare("DELETE FROM queue WHERE id=?");
  let draining, retry, closed = false, delay = retryMs, lastDelivery = null;
  async function drain() {
    for (let row; !closed && (row = oldest.get());) {
      const { event, error, options } = JSON.parse(row.payload);
      sendingId = options.uuid;
      acknowledged = false;
      if (error) {
        const e = new Error(error.title);
        e.name = error.name;
        e.stack = error.stack;
        await client.captureExceptionImmediate(e, options);
      } else {
        await client.captureImmediate({ ...options, event, timestamp: new Date(options.properties.occurred_at) });
      }
      // The SDK can resolve after emitting a delivery error. Delete only after the ingestion request succeeds.
      if (requireAck && !acknowledged) throw new Error("PostHog has not acknowledged the report.");
      remove.run(row.id);
      lastDelivery = Date.now();
      delay = retryMs;
    }
  }
  function flush() {
    if (!client || closed || retry) return;
    if (!draining) draining = Promise.resolve().then(drain).catch(() => {
      if (!closed) {
        retry = setTimeout(() => { retry = null; flush(); }, delay);
        retry.unref();
        delay = Math.min(60000, delay * 2);
      }
    }).finally(() => { draining = null; if (!retry && !closed && oldest.get()) flush(); });
    return draining;
  }
  function capture(event, properties = {}, error) {
    if (closed) return;
    try {
      const options = { uuid: randomUUID(), distinctId, options: { process_person_profile: false }, properties: { ...properties, mode, version, occurred_at: new Date().toISOString(),
        platform: process.platform, architecture: process.arch, network_country: region, $session_id: session, $process_person_profile: false } };
      if(error)addActivity.run(options.properties.occurred_at.slice(0,10),0,1);
      if(!client)return;
      insert.run(JSON.stringify({ event, options, error }));
      flush();
    } catch { console.warn("Shiproom could not queue a diagnostic report."); }
  }
  flush();
  return {
    setRegion(value) { region = /^[A-Z]{2}$/.test(value) ? value : undefined; },
    activity() { return recentActivity.all(); },
    sampleActivity(focused, now=Date.now()) {
      const delta = (now-lastSample)/1000;
      const seconds = lastFocused && focused && delta>0 && delta<=20 ? Math.floor(delta) : 0;
      lastSample=now;lastFocused=focused;
      if(seconds){addActivity.run(new Date(now).toISOString().slice(0,10),seconds,0);focusedSeconds+=seconds;}
    },
    reportActivity() {
      if(focusedSeconds)capture("shiproom_active_time",{active_seconds:focusedSeconds});
      focusedSeconds=0;
    },
    beginSession() {
      db.exec("DELETE FROM activity_days WHERE day<date('now','-29 days')");
      addActivity.run(new Date().toISOString().slice(0,10),0,0);
      db.exec("CREATE TABLE IF NOT EXISTS sessions (session TEXT PRIMARY KEY, pid INTEGER NOT NULL)");
      for (const row of db.prepare("SELECT * FROM sessions").all()) {
        try { process.kill(row.pid, 0); }
        catch (error) {
          if (error.code === "ESRCH" && db.prepare("DELETE FROM sessions WHERE session=?").run(row.session).changes)
            capture(null, { source: "previous-session", previous_session_id: row.session }, exception("Previous desktop process exited unexpectedly"));
        }
      }
      db.prepare("INSERT INTO sessions VALUES (?, ?)").run(session, process.pid);
    },
    endSession() { db.prepare("DELETE FROM sessions WHERE session=?").run(session); },
    capture, flush,
    status() { return { configured: !!client, pending: db.prepare("SELECT count(*) AS n FROM queue").get().n, lastDelivery }; },
    saved(f) {
      if (outcomes.has(f?.type)) capture("shiproom_" + f.type.replaceAll("-", "_"));
      else if (f?.type === "tool-used" && !f.ok) capture("shiproom_tool_failed");
      else if (f?.type === "proposed") capture("shiproom_proposed", { shape: f.shape });
      else if (f?.type === "decision-raised") capture("shiproom_decision_raised", { kind: f.kind, interactive_impact: !!f.impact });
      if (f?.type === "turn-failed") capture(null, { source: "provider" }, exception("Provider turn failed"));
    },
    error(source, e) { capture(null, { source }, exception(source, e)); },
    async close() { closed = true; clearTimeout(retry); await draining; db.close(); }
  };
}
module.exports = { analytics };
