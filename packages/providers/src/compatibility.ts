// Test helper for adapters. Each driver feeds synthetic CLI responses to the real adapter.
import { describe, expect, it } from "vitest";
import type { AgentEvent } from "@shiproom/protocol";

interface RunningTurn {
  events: AgentEvent[];
  writePartial(text: string): void;
  cancel(): void;
  disconnect(): void;
}

export function providerCompatibility(driver: {
  startTurn(): Promise<RunningTurn>;
  expireSignIn(): Promise<{ status: string; signedIn: boolean }>;
}) {
  describe("provider compatibility", () => {
    it("marks a cancelled turn as interrupted", async () => {
      const turn = await driver.startTurn();
      turn.cancel();
      expect(turn.events.at(-1)).toMatchObject({ type: "turn-finished", interrupted: true });
    });

    it("emits partial output before reporting a dropped stream and ignores late text", async () => {
      const turn = await driver.startTurn();
      turn.writePartial("First words");
      expect(turn.events.at(-1)).toMatchObject({ type: "writing", text: "First words" });
      turn.disconnect();
      expect(turn.events.at(-1)).toMatchObject({ type: "closed", clean: false });
      const count = turn.events.length;
      turn.writePartial("Too late");
      expect(turn.events).toHaveLength(count);
    });

    it("reports a previously signed-in account as signed out on refresh", async () => {
      expect(await driver.expireSignIn()).toMatchObject({ status: "signed-out", signedIn: false });
    });
  });
}
