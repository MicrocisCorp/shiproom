// The engine port across a process boundary. One side holds the engine and serves it; the other side
// connects and gets something that behaves like the engine it cannot reach. What carries the messages
// (Electron's message channel, a worker's port) is the caller's business: a channel only posts and listens.
import { isCommand, type Command, type Workspace } from "@shiproom/protocol";
import type { Engine } from "./engine";

export type ToEngine = { kind: "hello" } | { kind: "command"; command: Command };
// "ready" is said once, when an engine starts being served: whoever is on the other end asks for the
// workspace again, so it does not matter which end started first. Each workspace carries the number of
// changes the engine has made while served, so one that arrives twice is shown once.
export type FromEngine = { kind: "ready" } | { kind: "workspace"; workspace: Workspace; version: number };

export interface Channel<In, Out> {
  post(message: Out): void;
  /** Calls `handler` for every message that arrives. Returns the way to stop listening. */
  listen(handler: (message: In) => void): () => void;
}

/**
 * Serves an engine to whoever is on the other end of the channel: the workspace when they say hello and
 * after every change, and their commands passed on.
 *
 * The other end is not trusted. Anything that is not a command with every field in order is handed to
 * `onRejected` and goes no further, and so is a command the engine failed on, with what went wrong: one bad
 * message never stops the ones after it. Returns the way to stop serving, which also tells the engine that
 * nobody is looking any more.
 */
export function serveEngine(engine: Engine, channel: Channel<unknown, FromEngine>, onRejected: (message: unknown, error?: unknown) => void = () => {}): () => void {
  let version = 0;
  const tell = () => channel.post({ kind: "workspace", workspace: engine.snapshot(), version });
  const stopListening = channel.listen((message) => {
    const m = message as Partial<ToEngine> | null;
    if (m && typeof m === "object" && m.kind === "hello") tell();
    else if (m && typeof m === "object" && m.kind === "command" && isCommand(m.command)) {
      try { engine.send(m.command); } catch (error) { onRejected(message, error); }
    } else onRejected(message);
  });
  const unsubscribe = engine.subscribe(() => { version++; tell(); });
  // Whoever connected before there was anything to connect to said hello to nobody. This has them say it again.
  channel.post({ kind: "ready" });
  return () => { stopListening(); unsubscribe(); engine.send({ type: "look-away" }); };
}

/**
 * Connects to an engine served on the other end of the channel. Resolves once the first workspace has
 * arrived, so `snapshot()` always has an answer; it waits as long as that takes, whichever end starts
 * first. Commands are posted in the order they are sent. Disconnecting tells the engine nobody is looking.
 */
export function connectEngine(channel: Channel<FromEngine, ToEngine>): Promise<Engine & { disconnect(): void }> {
  return new Promise((resolve) => {
    let workspace: Workspace | null = null;
    let version = -1;
    const listeners = new Set<() => void>();
    const stop = channel.listen((message) => {
      if (!message || typeof message !== "object") return;
      // An engine has just started being served (the first, or a new one after a restart): begin again.
      if (message.kind === "ready") { version = -1; channel.post({ kind: "hello" }); return; }
      if (message.kind !== "workspace" || !isWorkspace(message.workspace) || !(message.version > version)) return;
      const first = workspace === null;
      workspace = message.workspace;
      version = message.version;
      if (first) resolve({
        snapshot: () => workspace!,
        subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
        send: (command) => channel.post({ kind: "command", command }),
        disconnect: () => { channel.post({ kind: "command", command: { type: "look-away" } }); stop(); listeners.clear(); },
      });
      else for (const listener of [...listeners]) listener();
    });
    channel.post({ kind: "hello" });
  });
}

// Enough of a workspace for a screen to draw: anything less is not shown.
const isWorkspace = (x: unknown): x is Workspace =>
  !!x && typeof x === "object" && Array.isArray((x as Workspace).missions) && Array.isArray((x as Workspace).templates) && Array.isArray((x as Workspace).providers);
