import { describe, expect, it } from "vitest";
import type { Command, Workspace } from "@shiproom/protocol";
import { connectEngine, serveEngine, type Channel } from "./channel";
import type { Engine } from "./engine";

// Two ends of one wire. Every message is copied the way a process boundary would copy it, and arrives
// later, never inside the call that posted it.
function wire<A, B>(): { near: Channel<A, B>; far: Channel<B, A>; settle(): Promise<void> } {
  const end = <In, Out>(mine: Set<(m: In) => void>, theirs: Set<(m: Out) => void>): Channel<In, Out> => ({
    post: (m) => { const copy = JSON.parse(JSON.stringify(m)) as Out; void Promise.resolve().then(() => { for (const h of [...theirs]) h(copy); }); },
    listen: (h) => { mine.add(h); return () => { mine.delete(h); }; },
  });
  const a = new Set<(m: A) => void>(), b = new Set<(m: B) => void>();
  return { near: end(a, b), far: end(b, a), settle: async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); } };
}

const empty = (): Workspace => ({ missions: [], open: "", autonomy: {}, templates: [], providers: [], models: [], notice: null, demo: false, scripted: true, runsTeam: true });

// The smallest engine there can be: it counts what it is asked and says so in a notice.
function counting(): Engine & { got: Command[] } {
  let ws = empty();
  const listeners = new Set<() => void>();
  const got: Command[] = [];
  return {
    got,
    snapshot: () => ws,
    subscribe: (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    send: (c) => { got.push(c); ws = { ...ws, notice: { id: got.length, text: `${got.length} received` } }; for (const l of listeners) l(); },
  };
}

describe("the engine port across a channel", () => {
  it("shows the far side the workspace as soon as it connects", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    serveEngine(engine, w.near as never);
    const remote = await connectEngine(w.far as never);
    expect(remote.snapshot()).toEqual(empty());
  });

  it("carries commands across in order, and every change back", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    serveEngine(engine, w.near as never);
    const remote = await connectEngine(w.far as never);
    let told = 0;
    remote.subscribe(() => { told++; });

    remote.send({ type: "say", project: "p1", text: "first" });
    remote.send({ type: "approve-plan", project: "p1" });
    await w.settle();

    expect(engine.got.map((c) => c.type)).toEqual(["say", "approve-plan"]);
    expect(remote.snapshot().notice).toEqual({ id: 2, text: "2 received" });
    expect(told).toBe(2);
  });

  it("does not pass on what is not a command, and reports it", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    const rejected: unknown[] = [];
    serveEngine(engine, w.near as never, (m) => rejected.push(m));
    w.far.post({ kind: "command", command: { type: "format-disk" } });
    w.far.post({ kind: "command", command: { type: "say", text: "no project" } });
    w.far.post("nonsense");
    await w.settle();
    expect(engine.got).toEqual([]);
    expect(rejected).toHaveLength(3);
  });

  it("stops telling a side that disconnected", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    serveEngine(engine, w.near as never);
    const remote = await connectEngine(w.far as never);
    let told = 0;
    remote.subscribe(() => { told++; });
    remote.disconnect();
    engine.send({ type: "look-away" });
    await w.settle();
    expect(told).toBe(0);
  });

  it("stops serving when asked, and tells the engine nobody is looking", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    const stop = serveEngine(engine, w.near as never);
    const remote = await connectEngine(w.far as never);
    stop();
    expect(engine.got).toEqual([{ type: "look-away" }]);
    remote.send({ type: "approve-plan", project: "p1" });
    await w.settle();
    expect(remote.snapshot().notice).toBeNull();
    expect(engine.got).toHaveLength(1);
  });

  it("tells the engine nobody is looking when the far side disconnects", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    serveEngine(engine, w.near as never);
    const remote = await connectEngine(w.far as never);
    remote.disconnect();
    await w.settle();
    expect(engine.got).toEqual([{ type: "look-away" }]);
  });

  it("connects whichever end starts first", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    const connecting = connectEngine(w.far as never); // says hello to nobody
    await w.settle();
    serveEngine(engine, w.near as never);
    const remote = await connecting;
    expect(remote.snapshot()).toEqual(empty());
  });

  it("shows a workspace once, however many times it was asked for", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    serveEngine(engine, w.near as never);
    const remote = await connectEngine(w.far as never);
    let told = 0;
    remote.subscribe(() => { told++; });
    w.far.post({ kind: "hello" });
    w.far.post({ kind: "hello" });
    await w.settle();
    expect(told).toBe(0);
    remote.send({ type: "approve-plan", project: "p1" });
    await w.settle();
    expect(told).toBe(1);
  });

  it("reports a command the engine failed on, and carries on with the next", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    const send = engine.send;
    engine.send = (c) => { if (c.type === "pause-team") throw new Error("engine fault"); send(c); };
    const failed: unknown[] = [];
    serveEngine(engine, w.near as never, (_, error) => failed.push(error));
    const remote = await connectEngine(w.far as never);
    remote.send({ type: "pause-team", project: "p1" });
    remote.send({ type: "approve-plan", project: "p1" });
    await w.settle();
    expect(failed).toEqual([new Error("engine fault")]);
    expect(engine.got.map((c) => c.type)).toEqual(["approve-plan"]);
  });

  it("shows nothing that is not a workspace", async () => {
    const engine = counting(), w = wire<unknown, unknown>();
    serveEngine(engine, w.near as never);
    const remote = await connectEngine(w.far as never);
    let told = 0;
    remote.subscribe(() => { told++; });
    w.near.post({ kind: "workspace", version: 99 });
    w.near.post({ kind: "workspace", workspace: { missions: "none" }, version: 99 });
    await w.settle();
    expect(told).toBe(0);
    expect(remote.snapshot()).toEqual(empty());
  });
});
