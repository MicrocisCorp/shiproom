// The architecture, as data. `guard.mjs` checks the repository against this file, and CI runs it on every
// change, so these are rules the code cannot drift away from.

// No source file may be longer than this. A file that reaches it has more than one job: split it.
export const MAX_LINES = 900;
// Files this close to the limit are listed as a warning, so the split is planned before it is forced.
export const WARN_LINES = 700;
export const SOURCE = /\.(ts|tsx|js|mjs|cjs|css|html)$/;

// Every package states its layer in package.json ("shiproom": { "layer": … }). A layer may depend only on
// the layers listed for it: dependencies point inwards, towards the domain, and never back out.
export const LAYERS = {
  domain: [], // the vocabulary: plain data and pure functions
  format: ["domain", "format"], // what crosses a boundary as data: trade-offs, messages, events (one format may build on another)
  content: ["domain", "format"], // role packs and skills: text, not code
  port: ["domain", "format"], // what the app asks of an engine or a vendor CLI
  adapter: ["domain", "format", "port"], // one implementation of a port: a vendor CLI, git, the file system
  engine: ["domain", "format", "port", "content"], // conducts the team; knows no vendor and no screen
  design: [], // tokens and primitives; knows nothing about Shiproom's domain
  display: ["design", "domain", "format"], // the catalog agents pick from: trade-off, diagram, diff, terminal
  ui: ["design", "display", "domain", "format", "port", "content"], // the screens
  app: Object.keys({ domain: 0, format: 0, content: 0, port: 0, adapter: 0, engine: 0, design: 0, display: 0, ui: 0 }), // composition roots
};

// What a layer may never import from outside the workspace. The pure layers run anywhere (the desktop
// app, a test, a browser preview), so they touch no platform.
const PLATFORM = [/^node:/, /^electron$/, /^(fs|path|child_process|os|net|http|https|worker_threads)$/];
const VIEW = [/^react(-dom)?(\/|$)/, /^lucide-react$/];
export const FORBIDDEN = {
  domain: [...PLATFORM, ...VIEW],
  format: [...PLATFORM, ...VIEW],
  content: [...PLATFORM, ...VIEW],
  port: [...PLATFORM, ...VIEW],
  engine: [...PLATFORM, ...VIEW], // an engine reaches the machine only through the host port
  adapter: [...VIEW],
  design: [...PLATFORM],
  display: [...PLATFORM],
  ui: [...PLATFORM],
  app: [],
};

// Imports of private packages are forbidden in the source edition.
export const CLOSED_SCOPE = "@shiproom-closed/";
export const WORKSPACE_SCOPES = ["@shiproom/", CLOSED_SCOPE];
