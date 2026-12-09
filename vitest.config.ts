import { defineConfig } from "vitest/config";

// One test run for the whole workspace. A test sits beside the file it tests and crosses the same
// interface a caller would, so a package's tests are also the examples of how to use it.
export default defineConfig({
  test: {
    include: ["apps/desktop/host/**/*.test.ts", "packages/*/src/**/*.test.{ts,tsx}", "tools/**/*.test.mjs", "closed/team/src/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
