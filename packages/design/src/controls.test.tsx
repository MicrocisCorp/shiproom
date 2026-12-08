import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Segmented, Toggle } from "./controls";

describe("Segmented", () => {
  const options = [{ id: "all", label: "All" }, { id: "active", label: "Active" }, { id: "idle", label: "Idle" }];
  const html = renderToStaticMarkup(<Segmented value="active" options={options} onChange={() => {}} />);
  it("is a radio group with one radio per option, each keeping its label", () => {
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/role="radio"/g)).toHaveLength(3);
    for (const o of options) expect(html).toContain(`>${o.label}</button>`);
  });
  it("checks exactly the selected option", () => {
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-checked="true" class="on">Active/);
  });
  it("hides an option's icon from assistive technology, since the label says it", () => {
    expect(renderToStaticMarkup(<Segmented value="a" options={[{ id: "a", label: "A", icon: <i /> }]} onChange={() => {}} />)).toContain('aria-hidden="true"');
  });
});

describe("Toggle", () => {
  it("is a switch that says what it switches and whether it is on", () => {
    const on = renderToStaticMarkup(<Toggle on label="Calls" onChange={() => {}} />);
    expect(on).toContain('role="switch"');
    expect(on).toContain('aria-label="Calls"');
    expect(on).toContain('aria-checked="true"');
    expect(renderToStaticMarkup(<Toggle on={false} label="Calls" onChange={() => {}} />)).toContain('aria-checked="false"');
  });
});
