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

const demos = createScriptedEngine({ demo: true }).snapshot().missions;
for (const demo of demos) {
  for (const decision of demo.decisions) {
    for (const option of decision.options) {
      it(`records ${demo.meta.id} / ${decision.id} / ${option.id} exactly once`, () => {
        const engine = createScriptedEngine({ demo: true });
        const command = { type: "decide" as const, project: demo.meta.id, id: decision.id, option: option.id };
        engine.send(command);
        engine.send(command);
        const mission = engine.snapshot().missions.find(m => m.meta.id === demo.meta.id)!;
        expect(mission.answers[decision.id]).toBe(option.id);
        const records = mission.history.filter(entry => entry.decisionId === decision.id);
        expect(records).toHaveLength(1);
        expect(records[0].summary).toBe(option.tradeoff);
      });
    }
  }
}
