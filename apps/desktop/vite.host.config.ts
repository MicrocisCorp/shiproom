import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// The engine's side of the app (host/host.ts) as one file Electron's main process can load: the workspace
// packages are bundled into it, and only Node's own modules stay outside.
export default defineConfig({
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
