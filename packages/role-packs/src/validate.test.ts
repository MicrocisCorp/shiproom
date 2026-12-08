import { expect, it } from "vitest";
import { library } from "./library";
import { validatePacks } from "./validate";

it("validates every published pack and rejects duplicate IDs or blank checklist entries", () => {
  validatePacks(library);
  expect(() => validatePacks([library[0], library[0]])).toThrow(/repeated/);
  expect(() => validatePacks([{ ...library[0], checks: [" "] }])).toThrow(/checks/);
});
