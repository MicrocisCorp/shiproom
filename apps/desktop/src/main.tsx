// The composition root of the window: the one place that picks an engine and hands it to the screens.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { connectEngine, type Channel, type Engine, type FromEngine, type ToEngine } from "@shiproom/engine-port";
import { createScriptedEngine, type KeyValue } from "@shiproom/engine-scripted";
import { App, StoreProvider } from "@shiproom/screens";
import "./app.css";
import { UpdateSurface } from "./components/UpdateSurface";

// In development, an edit to the screens' store reloads the page: hot-swapping it would leave the provider
// and the hooks that read it on two different copies of the module.
import.meta.hot?.on("vite:beforeUpdate", ({ updates }) => {
  if (updates.some((u) => u.path.includes("/screens/src/state/"))) window.location.reload();
});

// The app's own storage on this Mac. Even reading `window.localStorage` can be refused (a locked-down
// profile), so it is read inside each call: the engine then sees a save that failed and tells the owner,
// and the app still runs.
const storage: KeyValue = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
  removeItem: (key) => window.localStorage.removeItem(key),
};

// Two engines, and the screens cannot tell which they are on:
// - the real one, in the desktop app's main process, when it serves one (the app started with real agents);
// - the scripted one, here in the window, everywhere else: the preview, a browser, and always with ?demo,
//   which shows the sample projects in a sandbox.
const demo = new URLSearchParams(location.search).has("demo");
const served = (window.shiproom as { engine?: Channel<FromEngine, ToEngine> } | undefined)?.engine;

async function pickEngine(): Promise<Engine> {
  if (served && !demo) {
    // A restored window can miss the first workspace reply. Request the current
    // snapshot again without replaying commands or starting another team.
    const reconnect = () => served.post({ kind: "hello" });
    window.addEventListener("focus", reconnect);
    const retry = window.setTimeout(reconnect, 2500);
    try {
      return await connectEngine(served);
    } finally {
      window.removeEventListener("focus", reconnect);
      window.clearTimeout(retry);
    }
  }
  if (location.protocol === "file:" && !demo && !window.shiproom?.preview) {
    document.getElementById("root")!.textContent = "Shiproom could not connect to its desktop engine. Quit and reopen the app.";
    throw new Error("Desktop preload unavailable");
  }
  const scripted = createScriptedEngine({
    demo, storage,
    schedule: (ms, fn) => { const t = window.setTimeout(fn, ms); return () => window.clearTimeout(t); },
  });
  // What the owner made is written once more as the window goes away.
  window.addEventListener("pagehide", () => scripted.flush());
  return scripted;
}

// The real engine answers once it has read its logs and looked for the tools on this Mac; the page's own
// "Starting" line (index.html) shows until then.
const api = window.shiproom?.updates;
type Update = Awaited<ReturnType<NonNullable<typeof api>["action"]>>;
const root = createRoot(document.getElementById("root")!);
let workspace: Promise<Engine> | undefined;
let latest: Update;
async function render(state: Update) {
  latest = state;
  if (state?.required && !workspace) {
    root.render(<UpdateSurface state={state} gate />);
    return;
  }
  workspace ??= pickEngine();
  const engine = await workspace;
  root.render(<StrictMode><StoreProvider engine={engine}>
    <App updateControl={latest && <UpdateSurface state={latest} gate={false} />} />
  </StoreProvider></StrictMode>);
}
if (api) {
  let received = false;
  api.listen(state => { received = true; void render(state); });
  const initial = await api.action("read");
  if (!received) await render(initial);
} else await render(null);
