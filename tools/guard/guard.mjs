#!/usr/bin/env node
// Checks the repository against tools/guard/rules.mjs: file sizes, the layers and what each file imports.
// Run with `pnpm guard`. It exits with an error when a rule is broken, so CI stops the change.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkImports, checkLayers, checkSize } from "./checks.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// A GitHub source ZIP has the same ignore rules as a clone, but no index.
function sourcePaths() {
  const temporary = existsSync(join(root, ".git")) ? null : mkdtempSync(join(tmpdir(), "shiproom-guard-"));
  try {
    const args = [];
    if (temporary) {
      execFileSync("git", ["init", "--quiet", "--bare", temporary]);
      args.push("--git-dir", temporary, "--work-tree", root);
    }
    return execFileSync("git", [...args, "ls-files", "-zco", "--exclude-standard"], {
      cwd: root, encoding: "utf8",
    }).split("\0").filter(Boolean);
  } finally {
    if (temporary) rmSync(temporary, { recursive: true, force: true });
  }
}
const tracked = sourcePaths();
const files = tracked.filter((p) => /\.(ts|tsx|js|mjs|cjs|css|html)$/.test(p) && existsSync(join(root, p))).map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
const pkgs = tracked.filter((p) => /^(apps|packages)\/[^/]+\/package\.json$/.test(p)).map((p) => {
  const json = JSON.parse(readFileSync(join(root, p), "utf8"));
  return {
    name: json.name, dir: dirname(p), layer: json.shiproom?.layer,
    deps: Object.keys({ ...json.dependencies, ...json.devDependencies, ...json.peerDependencies }),
    exports: typeof json.exports === "object" ? Object.keys(json.exports) : ["."],
  };
});

const size = checkSize(files);
const errors = [...size.errors, ...checkLayers(pkgs), ...checkImports(files, pkgs)];
for (const w of size.warnings) console.log(`warning  ${w}`);
for (const e of errors) console.error(`error    ${e}`);
console.log(errors.length ? `\n${errors.length} problem${errors.length === 1 ? "" : "s"}.` : `Architecture holds: ${files.length} files, ${pkgs.length} packages.`);
process.exit(errors.length ? 1 : 0);
