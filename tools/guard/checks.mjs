// The checks themselves: pure functions over what the repository contains, so they are tested without a
// repository. Each returns a list of problems; an empty list means the rule holds.
import { CLOSED_SCOPE, FORBIDDEN, LAYERS, MAX_LINES, SOURCE, WARN_LINES, WORKSPACE_SCOPES } from "./rules.mjs";

/** @typedef {{ path: string, text: string }} File */
/** @typedef {{ name: string, dir: string, layer?: string, deps: string[], exports?: string[] }} Pkg */

const lineCount = (text) => (text.length === 0 ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0));

/** Files over the limit are errors; files near it are warnings. */
export function checkSize(/** @type {File[]} */ files) {
  const sized = files.filter((f) => SOURCE.test(f.path)).map((f) => ({ path: f.path, lines: lineCount(f.text) }));
  return {
    errors: sized.filter((f) => f.lines > MAX_LINES).map((f) => `${f.path} has ${f.lines} lines; the limit is ${MAX_LINES}. Split it by responsibility.`),
    warnings: sized.filter((f) => f.lines > WARN_LINES && f.lines <= MAX_LINES).map((f) => `${f.path} has ${f.lines} lines (limit ${MAX_LINES}).`),
  };
}

/** Every package names a known layer, and depends only on packages in layers its own layer may use. */
export function checkLayers(/** @type {Pkg[]} */ pkgs) {
  const byName = new Map(pkgs.map((p) => [p.name, p]));
  const errors = [];
  for (const p of pkgs) {
    if (!p.layer || !(p.layer in LAYERS)) { errors.push(`${p.dir}/package.json must state its layer: "shiproom": { "layer": one of ${Object.keys(LAYERS).join(", ")} }.`); continue; }
    for (const d of p.deps) {
      const dep = byName.get(d);
      if (!dep) continue;
      if (dep.layer && !LAYERS[p.layer].includes(dep.layer)) errors.push(`${p.name} (${p.layer}) depends on ${dep.name} (${dep.layer}); ${p.layer} may depend only on: ${LAYERS[p.layer].join(", ") || "nothing"}.`);
    }
  }
  return errors;
}

// from "x" · import("x") · require("x") · import "x"
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s*)["']([^"']+)["']/g;
export const importsOf = (text) => [...text.matchAll(IMPORT)].map((m) => m[1]);
// A stylesheet imports another with @import "x" or @import url("x").
const CSS_IMPORT = /@import\s+(?:url\(\s*)?["']([^"']+)["']/g;
export const cssImportsOf = (text) => [...text.matchAll(CSS_IMPORT)].map((m) => m[1]);

const bare = (spec) => (spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
const escapes = (fileDir, spec, root) => {
  const parts = fileDir.split("/");
  for (const seg of spec.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
  return !(parts.join("/") + "/").startsWith(root + "/");
};

/** What each source file and stylesheet imports, checked against its package's layer and declared dependencies. */
export function checkImports(/** @type {File[]} */ files, /** @type {Pkg[]} */ pkgs) {
  const errors = [];
  const names = new Set(pkgs.map((p) => p.name));
  const byName = new Map(pkgs.map((p) => [p.name, p]));
  for (const f of files) {
    const css = f.path.endsWith(".css");
    if (!css && !/\.(ts|tsx|js|mjs|cjs)$/.test(f.path)) continue;
    const pkg = pkgs.filter((p) => f.path.startsWith(p.dir + "/")).sort((a, b) => b.dir.length - a.dir.length)[0];
    if (!pkg || !pkg.layer || !(pkg.layer in LAYERS)) continue;
    const dir = f.path.slice(0, f.path.lastIndexOf("/"));
    for (const spec of css ? cssImportsOf(f.text) : importsOf(f.text)) {
      if (spec.startsWith(".")) {
        if (escapes(dir, spec, pkg.dir)) errors.push(`${f.path} imports "${spec}", which leaves ${pkg.name}. Import the other package by name.`);
        continue;
      }
      const name = bare(spec);
      if (WORKSPACE_SCOPES.some((s) => spec.startsWith(s))) {
        // The package itself, or a path its package.json lists under "exports" (its stylesheet, say).
        const entry = spec === name || byName.get(name)?.exports?.includes("." + spec.slice(name.length));
        if (!entry) errors.push(`${f.path} imports "${spec}": a package is used through its entry points, never its inner files.`);
        if (names.has(name) && name !== pkg.name && !pkg.deps.includes(name)) errors.push(`${f.path} imports ${name}, which ${pkg.name} does not declare as a dependency.`);
        if (spec.startsWith(CLOSED_SCOPE)) errors.push(`${f.path} imports ${name}: private packages cannot be used in this source edition.`);
        continue;
      }
      if (FORBIDDEN[pkg.layer].some((re) => re.test(spec))) errors.push(`${f.path} imports "${spec}", which the ${pkg.layer} layer may not use.`);
    }
  }
  return errors;
}
