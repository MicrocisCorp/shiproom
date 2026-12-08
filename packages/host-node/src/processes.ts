// Programs on this machine, through Node: started and read line by line, run to their end, and found.
import { execFile, spawn as nodeSpawn } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { createInterface } from "node:readline";
import type { Child, Processes, SpawnOptions } from "@shiproom/host-port";

// An app opened from the Dock is not given the folders a terminal searches, so the usual places a
// command-line tool is installed are searched as well.
const ALSO = (env: NodeJS.ProcessEnv) => process.platform === "win32" ? [join(homedir(), ".local", "bin"), ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, "agy", "bin"), join(env.LOCALAPPDATA, "Programs", "OpenAI", "Codex", "bin"), join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links")] : [])] : [join(homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin", join(homedir(), ".claude", "local"), join(homedir(), "bin")];
const KEEP = 4000; // how much of what a program printed about a failure is kept, in characters

export function nodeProcesses(env: NodeJS.ProcessEnv = process.env, searchUserTools = true): Processes {
  const folders = () => [...new Set([...(env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean), ...(searchUserTools ? ALSO(env) : [])])];
  // The program is given the same search path, so what it starts in turn (git, a shell) is found too.
  const childEnv = () => ({ ...env, PATH: folders().join(delimiter) });

  return {
    spawn(command: string, args: string[], options: SpawnOptions): Child {
      let done = false;
      let complaint = "";
      const finish = (code: number | null, why?: string) => { if (done) return; done = true; options.onExit(code, why); };
      let child: ReturnType<typeof nodeSpawn>;
      try {
        child = nodeSpawn(command, args, { cwd: options.cwd, env: { ...childEnv(), ...options.env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      } catch (error) {
        // Reported after this call returns, as every other ending is.
        queueMicrotask(() => finish(null, error instanceof Error ? error.message : String(error)));
        return { write() {}, end() {}, kill() {} };
      }
      child.on("error", (error) => finish(null, error.message));
      child.on("close", (code) => finish(code, complaint.trim() || undefined));
      child.stderr?.on("data", (chunk: Buffer) => { complaint = (complaint + chunk.toString("utf8")).slice(-KEEP); });
      child.stdin?.on("error", () => { /* the program went away while it was being written to: its exit says so */ });
      if (child.stdout) createInterface({ input: child.stdout, crlfDelay: Infinity }).on("line", (line) => { if (!done) options.onLine(line); });
      return {
        write(line) { if (!done && child.stdin?.writable) child.stdin.write(`${line}\n`); },
        end() { if (!done) child.stdin?.end(); },
        kill() { if (!done) child.kill(); },
      };
    },

    run(command, args, options = {}) {
      return new Promise((resolve) => {
        const runEnv: NodeJS.ProcessEnv = childEnv();
        // A parent PowerShell 7 session can supply module paths incompatible with Windows PowerShell 5.
        if (process.platform === "win32" && basename(command).toLowerCase() === "powershell.exe") {
          const key = Object.keys(runEnv).find(k => k.toUpperCase() === "PSMODULEPATH") ?? "PSModulePath";
          runEnv[key] = [join(dirname(command), "Modules"), runEnv[key]].filter(Boolean).join(delimiter);
        }
        const child = execFile(command, args, { env: runEnv, timeout: options.timeoutMs ?? 30_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
          const code = !error ? 0 : typeof error.code === "number" ? error.code : null;
          resolve({ code, out: String(stdout ?? ""), err: String(stderr ?? "").slice(-KEEP) });
        });
        child.stdin?.on("error", () => { /* exit reports an early close */ });
        child.stdin?.end(options.input);
      });
    },

    async locate(command) {
      if (!/^[\w.-]+$/.test(command)) return null; // a name, never a path
      for (const folder of folders()) {
        const executable = process.platform === "win32" && !command.toLowerCase().endsWith(".exe") ? command + ".exe" : command;
        const candidate = join(folder, executable);
        try { await access(candidate, constants.X_OK); return candidate; } catch { /* not here */ }
      }
      return null;
    },
  };
}
