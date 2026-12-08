// Logs kept as files: one file for each log, one line of JSON for each entry. A line is only ever added at
// the end, so a log that was being written when the power went has at worst one broken last line, which is
// counted and left out when it is read.
import { appendFile, mkdir, open, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { LogStore } from "@shiproom/host-port";

const EXT = ".jsonl";
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

export function fileLogs(folder: string): LogStore {
  const file = (name: string) => {
    if (!NAME.test(name)) throw new Error(`Not a log's name: ${JSON.stringify(name)}`); // a name can never leave the folder
    return join(folder, `${name}${EXT}`);
  };
  // Entries are written in the order they were given: each write to a log waits for the one before it.
  const writing = new Map<string, Promise<void>>();
  // Logs known to end with a whole line. A log not yet written to by this process, or whose last write failed,
  // is looked at first: if it ends part-way through a line, the next entry starts on a line of its own, so only
  // the broken line is lost and not the entry after it.
  const whole = new Set<string>();
  const endsWhole = async (path: string) => {
    let handle;
    try { handle = await open(path, "r"); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return true; throw error; }
    try {
      const { size } = await handle.stat();
      if (!size) return true;
      const last = Buffer.alloc(1);
      await handle.read(last, 0, 1, size - 1);
      return last[0] === 0x0a;
    } finally { await handle.close(); }
  };

  return {
    async list() {
      try { return (await readdir(folder)).filter((f) => f.endsWith(EXT)).map((f) => f.slice(0, -EXT.length)).filter((n) => NAME.test(n)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
    },
    async read(name) {
      let text: string;
      try { text = await readFile(file(name), "utf8"); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { entries: [], unreadable: 0 }; throw error; }
      const entries: unknown[] = [];
      let unreadable = 0;
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try { entries.push(JSON.parse(line)); } catch { unreadable++; }
      }
      return { entries, unreadable };
    },
    append(name, entries) {
      const path = file(name);
      if (!entries.length) return Promise.resolve();
      const text = entries.map((e) => `${JSON.stringify(e)}\n`).join("");
      const write = (writing.get(name) ?? Promise.resolve()).catch(() => {}).then(async () => {
        await mkdir(folder, { recursive: true });
        const lead = whole.has(name) || (await endsWhole(path)) ? "" : "\n";
        whole.delete(name);
        await appendFile(path, lead + text, { encoding: "utf8", mode: 0o600 });
        whole.add(name);
      });
      writing.set(name, write);
      return write;
    },
    async remove(name) {
      await (writing.get(name) ?? Promise.resolve()).catch(() => {});
      writing.delete(name);
      whole.delete(name);
      await rm(file(name), { force: true });
    },
  };
}
