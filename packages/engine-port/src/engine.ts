// The engine port: everything the screens may ask of an engine, and everything they are told.
//
// It is this small on purpose. The screens send a command and are shown the workspace; they never reach
// into an engine, and an engine never knows a screen. So the same screens run over the scripted engine of
// the preview, a test, or the real engine in another process, and none of them can tell which.
import type { Command, Workspace } from "@shiproom/protocol";

export interface Engine {
  /** What the engine knows now. It is the same object until something changes, so it can be compared by identity. */
  snapshot(): Workspace;
  /** Calls `listener` after every change. Returns the way to stop listening. */
  subscribe(listener: () => void): () => void;
  /** Asks for something. Nothing comes back: what it did, and whatever an agent answers, is in a later snapshot. */
  send(command: Command): void;
}
