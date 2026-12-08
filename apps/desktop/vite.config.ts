import { resolve } from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss(), {
    name: "shiproom-reporting-config",
    generateBundle() {
      const env = loadEnv("production", resolve(import.meta.dirname, "../.."), "SHIPROOM_POSTHOG_");
      const token = env.SHIPROOM_POSTHOG_PROJECT_TOKEN;
      if (token && !token.startsWith("phc_")) throw new Error("Use a public PostHog project token for distributed builds.");
      this.emitFile({ type: "asset", fileName: "reporting.json", source: JSON.stringify({
        SHIPROOM_POSTHOG_PROJECT_TOKEN: token, SHIPROOM_POSTHOG_HOST: env.SHIPROOM_POSTHOG_HOST
      }) });
    }
  }],
  base: "./",
  build: { outDir: "dist", emptyOutDir: true },
});
