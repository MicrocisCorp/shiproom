// What the script needs from the world while it handles one thing: the time, the next number in the
// Briefing's order, and a fresh id. An engine binds its own before each step, so two engines in one process
// (two tests, say) never share a clock.

export interface Runtime {
  now(): number; // milliseconds, as Date.now() gives them
  opened: number; // when this engine started
  clockBase: number; // minutes into the script's day at that moment
  seq: number; // the next place in the Briefing's order
}

// The script's day is pinned so new entries line up with the seeded ones: it opens at 14:37. Restored
// projects continue from the time they were saved, so what happens next still comes after what is on screen.
export const DAY_START = 14 * 60 + 37;

let rt: Runtime;
export const bind = (r: Runtime) => { rt = r; };

export const minutesNow = () => Math.min(23 * 60 + 59, rt.clockBase + Math.floor((rt.now() - rt.opened) / 60000));
export const clock = () => {
  const mins = minutesNow();
  return `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
};
export const nextSeq = () => rt.seq++;
export const peekSeq = () => rt.seq;
export const uid = () => Math.random().toString(36).slice(2, 9);

// A copy that shares nothing with the original, so a seed can be used again untouched.
export function clone<T>(x: T): T {
  if (Array.isArray(x)) return x.map(clone) as T;
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)])) as T;
  return x;
}
