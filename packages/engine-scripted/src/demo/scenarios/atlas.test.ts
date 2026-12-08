import { expect, it } from "vitest";
import { createScriptedEngine } from "../../engine";
import { atlasDecisions } from "./atlas";

it("gives each Atlas decision a distinct ID and a reachable recommendation", () => {
  expect(new Set(atlasDecisions.map(d => d.id)).size).toBe(atlasDecisions.length);
  for (const d of atlasDecisions) {
    const ids = d.options.map(o => o.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(d.recommended);
  }
});

for (const decision of atlasDecisions) {
  for (const option of decision.options) {
    it(`records ${decision.id} / ${option.id} in the demo history`, () => {
      const engine = createScriptedEngine({ demo: true });
      engine.send({ type: "decide", project: "atlas", id: decision.id, option: option.id });
      const atlas = engine.snapshot().missions.find(m => m.meta.id === "atlas")!;
      expect(atlas.answers[decision.id]).toBe(option.id);
      expect(atlas.history[0]).toMatchObject({ decisionId: decision.id, summary: option.tradeoff });
    });
  }
}
