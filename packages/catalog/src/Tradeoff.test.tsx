import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { TradeoffModel } from "./Tradeoff";

it("keeps the assumption and evidence visible when both options tie at the default", () => {
  const html = renderToStaticMarkup(<TradeoffModel options={[{id:"usage", label:"Usage"}, {id:"flat", label:"Flat"}]} after="flat"
    spec={{ author: "Architect", basis: "Quoted monthly rates", baseline: "usage",
      inputs: [{ id:"volume", label:"Monthly requests", format:"int", min:1, max:100, value:10, step:1, sweep:true }],
      metrics: [{ id:"cost", label:"Invoice", format:"money", perspective:"Cost", better:"lower", formula:{ usage:"volume * 2", flat:"20" } }] }} />);
  expect(html).toContain('type="range"');
  expect(html).toContain("Quoted monthly rates");
  expect(html).toContain("Invoice");
});
