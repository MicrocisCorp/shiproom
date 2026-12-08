import { test } from "vitest";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import controller from "../apps/desktop/electron/dictation.cjs";
const { dictationController } = controller;

function fixture() {
  const events = [], child = new EventEmitter(), window = new EventEmitter();
  Object.assign(child, { stdin: new PassThrough(), stdout: new PassThrough(), kill() { child.killed = true; } });
  Object.assign(window, { isDestroyed: () => false, send: (_, data) => events.push(data) });
  const control = dictationController("helper", () => child);
  const report = data => child.stdout.write(JSON.stringify(data) + "\n");
  return { child, window, events, control, report };
}
test("recording follows native capture; stop finishes exactly once with the final transcript", () => {
  const { window, child, events, control, report } = fixture();
  control(window, "start", "one");
  assert.equal(events.length, 0);
  report({ type: "recording" }); report({ type: "partial", text: "Hello" });
  control({}, "stop", "one"); control(window, "stop", "old");
  assert.equal(child.stdin.read(), null);
  control(window, "stop", "one"); control(window, "stop", "one");
  assert.equal(child.stdin.read().toString(), "stop\n");
  report({ type: "final", text: "Hello there." }); child.emit("close", 0);
  assert.deepEqual(events.map(e => e.type), ["recording", "partial", "final"]);
  assert.equal(events.at(-1).text, "Hello there.");
  assert.equal(events.at(-1).id, "one");
});
test("navigation cancels the helper and late results cannot reach another composer", () => {
  const { window, child, events, control, report } = fixture();
  control(window, "start", "one");
  assert.throws(() => control(window, "start", "two"));
  window.emit("did-start-navigation", {}, "file:///new", false, true);
  assert.ok(child.killed);
  report({ type: "partial", text: "late" }); child.emit("close", 1);
  assert.deepEqual(events, []);
});
test("permission errors end the session without reporting that capture started", () => {
  const { window, child, events, control, report } = fixture();
  control(window, "start", "one"); report({ type: "error", message: "Microphone access denied" });
  child.emit("close", 1);
  assert.deepEqual(events, [{ id: "one", type: "error", message: "Microphone access denied" }]);
});
