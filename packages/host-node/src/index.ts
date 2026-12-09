import type { Clock } from "@shiproom/host-port";

export { nodeGit, sessionWorktrees } from "./git";
export { fileLogs } from "./logs";
export { nodeToolServer } from "./mcp";
export { nodeProcesses } from "./processes";

export const nodeClock: Clock = {
  now: () => Date.now(),
  after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
};
