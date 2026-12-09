import { existsSync } from "node:fs";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

// The team engine is closed source, checked out at closed/ when this checkout has it (record 0002). Bundled in
// when it is there; when it is not, a stand-in says there is none and the Project Lead runs alone.
const TEAM = fileURLToPath(new URL("../../closed/team/src/index.ts", import.meta.url));
const NONE = "\0shiproom-team-none";
const team: Plugin = {
  name: "shiproom-team",
  resolveId: (id) => (id === "virtual:shiproom-team" ? (existsSync(TEAM) ? TEAM : NONE) : null),
  load: (id) => (id === NONE ? "export const createTeam = null;" : null),
};

// The engine's side of the app (host/host.ts) as one file Electron's main process can load: the workspace
// packages are bundled into it, and only Node's own modules stay outside.
export default defineConfig({
  plugins: [team],
  publicDir: false, // the page's pictures have no business beside the main process's files
  build: {
    ssr: "host/host.ts",
    outDir: "electron",
    emptyOutDir: false,
    target: "node22",
    minify: false,
    rollupOptions: {
      external: [...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
      output: { format: "cjs", entryFileNames: "host.cjs" },
    },
  },
  ssr: { noExternal: true },
});
