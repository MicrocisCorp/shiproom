import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export function buildDictation(arch, output) {
  const source = fileURLToPath(new URL("../native/Dictation.swift", import.meta.url));
  mkdirSync(dirname(output), { recursive: true });
  execFileSync("xcrun", ["swiftc", "-O", "-target", (arch === "arm64" ? "arm64" : "x86_64") + "-apple-macos13.0",
    source, "-o", output], { stdio: "inherit" });
}

if (process.platform === "darwin" && process.argv[1] === fileURLToPath(import.meta.url)) {
  buildDictation(process.arch, fileURLToPath(new URL("../dist/ShiproomDictation", import.meta.url)));
}
