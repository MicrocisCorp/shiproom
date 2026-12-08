// The desktop runs a registered provider's installer as the current user.
import { mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Processes } from "@shiproom/host-port";

const windows = process.platform === "win32";
const scriptExtension = windows ? ".ps1" : ".sh";
export const vendorInstallers = new Map([
  ["claude", "https://claude.ai/install" + scriptExtension],
  ["codex", "https://chatgpt.com/codex/install" + scriptExtension],
  ["gemini", "https://antigravity.google/cli/install" + scriptExtension],
]);

export function validSource(source: string) {
  if (typeof source !== "string" || source.length > 1024) return false;
  if (/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(source)) return true;
  try {
    const url = new URL(source);
    return source.startsWith("https://") && url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash && !/\s/.test(source);
  } catch { return false; }
}

async function download(machine: Processes, url: string, file: string) {
  const result = await machine.run(windows ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "curl.exe") : "/usr/bin/curl", ["--fail", "--silent", "--show-error", "--location",
    "--proto", "=https", "--proto-redir", "=https", "--max-time", "180", "--output", file, url], { timeoutMs: 185_000 });
  if (result.code !== 0) throw new Error("The installer download failed. Check your connection and retry.");
}

// Node's official v24.23.0 distribution checksums. Only needed for an npm provider on a Mac without npm.
const checksums: Record<string, string> = {
  arm64: "fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6",
  x64: "fea7684ed898b204119a840a8283e7062eb61c5a185c1965996d2ebfc36ef666",
};

async function ensureNpm(machine: Processes, runtime: string) {
  if (windows) throw new Error("Choose the provider’s native Windows PowerShell installer. npm command shims are unsupported on Windows.");
  const npm = await machine.locate("npm");
  if (npm && await machine.locate("node")) return npm;
  if (process.platform === "linux") throw new Error("Install Node.js and npm, then try again.");
  const digest = checksums[process.arch];
  if (!digest || process.platform !== "darwin") throw new Error("This Mac architecture is unsupported.");
  const temp = await mkdtemp(runtime + "-");
  try {
    const archive = join(temp, "node.tar.gz");
    await download(machine, "https://nodejs.org/dist/v24.23.0/node-v24.23.0-darwin-" + process.arch + ".tar.gz", archive);
    if (createHash("sha256").update(await readFile(archive)).digest("hex") !== digest) throw new Error("Node.js download verification failed.");
    const extracted = join(temp, "extracted");
    await mkdir(extracted);
    const result = await machine.run("/usr/bin/tar", ["-xzf", archive, "-C", extracted, "--strip-components=1"]);
    if (result.code !== 0) throw new Error("Could not unpack Node.js.");
    try { await rename(extracted, runtime); }
    catch (e) { if (!["ENOTEMPTY", "EEXIST"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e; }
    return join(runtime, "bin", "npm");
  } finally { await rm(temp, { recursive: true, force: true }); }
}

export async function installCli(machine: Processes, source: string, cli: string, runtime: string) {
  if (!validSource(source)) throw new Error("Enter an npm package name or an HTTPS shell installer URL.");
  if (await machine.locate(cli)) return;
  if (source.startsWith("https://")) {
    const dir = await mkdtemp(join(tmpdir(), "shiproom-install-"));
    try {
      if (windows && !new URL(source).pathname.toLowerCase().endsWith(".ps1")) throw new Error("Choose the provider’s HTTPS PowerShell installer for Windows.");
      const script = join(dir, "install" + scriptExtension);
      await download(machine, source, script);
      const result = await machine.run(windows ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe") : "/bin/bash", windows ? ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script] : [script], { timeoutMs: 600_000 });
      if (result.code !== 0) throw new Error("The provider’s installer did not finish successfully. " + result.err.trim().slice(-350));
    } finally { await rm(dir, { recursive: true, force: true }); }
  } else {
    const npm = await ensureNpm(machine, runtime);
    const result = await machine.run(npm, ["install", "--global", "--prefix", join(homedir(), ".local"), "--", source], { timeoutMs: 600_000 });
    if (result.code !== 0) throw new Error("npm could not install the provider. " + result.err.trim().slice(-350));
  }
  if (!await machine.locate(cli)) throw new Error("The installer finished, but Shiproom could not find " + cli + ". Check the provider’s executable name.");
}
