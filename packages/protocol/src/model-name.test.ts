import { expect, it } from "vitest";
import { modelName, type Model } from "./agents";

it("uses readable names for reported and historical versions without changing unknown identifiers", () => {
  expect(modelName([], "claude-opus-5-5")).toBe("Opus 5.5");
  expect(modelName([], "claude-fable-5-2")).toBe("Fable 5.2");
  expect(modelName([], "claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
  expect(modelName([], "private-v2")).toBe("private-v2");
  const catalog: Model[] = [{ id: "custom/example", name: "My deployment", provider: "custom", note: "", defaultReasoning: "", reasoning: [] }];
  expect(modelName(catalog, "example", "custom")).toBe("My deployment");
});
