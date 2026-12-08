import { describe, expect, it } from "vitest";
import { checkImports, checkLayers, checkSize, cssImportsOf, importsOf } from "./checks.mjs";

const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n") + "\n";
const domain = { name: "@shiproom/domain", dir: "packages/domain", layer: "domain", deps: [] };
const design = { name: "@shiproom/design", dir: "packages/design", layer: "design", deps: [] };
const ui = { name: "@shiproom/ui", dir: "packages/ui", layer: "ui", deps: ["@shiproom/domain", "@shiproom/design"] };
const desktop = { name: "@shiproom/desktop", dir: "apps/desktop", layer: "app", deps: ["@shiproom/ui", "@shiproom-closed/engine"] };

describe("file size", () => {
  it("accepts a file at the limit and rejects one line more", () => {
    expect(checkSize([{ path: "a.ts", text: lines(900) }]).errors).toEqual([]);
    expect(checkSize([{ path: "a.ts", text: lines(901) }]).errors).toHaveLength(1);
  });
  it("covers stylesheets, and leaves documents and data alone", () => {
    expect(checkSize([{ path: "a.css", text: lines(2000) }]).errors).toHaveLength(1);
    expect(checkSize([{ path: "a.md", text: lines(2000) }, { path: "pnpm-lock.yaml", text: lines(9000) }]).errors).toEqual([]);
  });
  it("warns before the limit is reached", () => {
    expect(checkSize([{ path: "a.ts", text: lines(800) }])).toEqual({ errors: [], warnings: ["a.ts has 800 lines (limit 900)."] });
  });
});

describe("layers", () => {
  it("lets dependencies point inwards", () => {
    expect(checkLayers([domain, design, ui, desktop])).toEqual([]);
  });
  it("stops the domain depending on anything", () => {
    expect(checkLayers([{ ...domain, deps: ["@shiproom/design"] }, design])[0]).toMatch(/domain may depend only on: nothing/);
  });
  it("stops the design system knowing the domain", () => {
    expect(checkLayers([domain, { ...design, deps: ["@shiproom/domain"] }])).toHaveLength(1);
  });
  it("requires every package to state its layer", () => {
    expect(checkLayers([{ ...domain, layer: undefined }])[0]).toMatch(/must state its layer/);
  });
});

describe("imports", () => {
  const file = (path, text) => [{ path, text }];
  it("reads every form of import", () => {
    expect(importsOf('import a from "x"; export * from "./y"; const z = await import("z"); require("w"); import "side.css";')).toEqual(["x", "./y", "z", "w", "side.css"]);
  });
  it("keeps the platform and the view library out of the domain", () => {
    expect(checkImports(file("packages/domain/src/a.ts", 'import fs from "node:fs";'), [domain])).toHaveLength(1);
    expect(checkImports(file("packages/domain/src/a.ts", 'import { useState } from "react";'), [domain])).toHaveLength(1);
  });
  it("keeps the platform out of the screens", () => {
    expect(checkImports(file("packages/ui/src/a.tsx", 'import { ipcRenderer } from "electron";'), [ui])).toHaveLength(1);
  });
  it("stops a relative import leaving its package", () => {
    expect(checkImports(file("packages/ui/src/a.tsx", 'import x from "../../domain/src/catches";'), [ui, domain])).toHaveLength(1);
    expect(checkImports(file("packages/ui/src/views/a.tsx", 'import x from "../shared";'), [ui])).toEqual([]);
  });
  it("allows a package only through its entry point", () => {
    expect(checkImports(file("packages/ui/src/a.tsx", 'import x from "@shiproom/domain/src/catches";'), [ui, domain])).toHaveLength(1);
  });
  it("allows a path the package lists as an entry point, such as its stylesheet", () => {
    const styled = { ...design, exports: [".", "./styles.css"] };
    expect(checkImports(file("packages/ui/src/a.tsx", 'import "@shiproom/design/styles.css";'), [ui, styled])).toEqual([]);
    expect(checkImports(file("packages/ui/src/a.tsx", 'import "@shiproom/design/src/styles/tokens.css";'), [ui, styled])).toHaveLength(1);
  });
  it("holds stylesheets to the same rules", () => {
    const styled = { ...design, exports: [".", "./styles.css"] };
    expect(cssImportsOf('@import "./a.css" layer(x); @import url("b.css"); @source ".";')).toEqual(["./a.css", "b.css"]);
    expect(checkImports(file("packages/ui/src/styles.css", '@import "@shiproom/design/styles.css";'), [ui, styled])).toEqual([]);
    expect(checkImports(file("packages/ui/src/styles.css", '@import "@shiproom/design/src/styles/tokens.css";'), [ui, styled])).toHaveLength(1);
    expect(checkImports(file("packages/ui/src/styles.css", '@import "../../design/src/styles.css";'), [ui, styled])).toHaveLength(1);
    expect(checkImports(file("packages/design/src/styles.css", '@import "@shiproom/ui/styles.css";'), [styled, { ...ui, exports: [".", "./styles.css"] }])).toHaveLength(1);
  });
  it("requires a used package to be a declared dependency", () => {
    expect(checkImports(file("packages/design/src/a.tsx", 'import x from "@shiproom/domain";'), [design, domain])).toHaveLength(1);
  });
  it("rejects private packages in the desktop host and public packages", () => {
    const text = 'import { engine } from "@shiproom-closed/engine";';
    expect(checkImports(file("apps/desktop/src/main.ts", text), [desktop])).toHaveLength(1);
    expect(checkImports(file("packages/ui/src/a.tsx", text), [{ ...ui, deps: [...ui.deps, "@shiproom-closed/engine"] }])).toHaveLength(1);
  });
});
