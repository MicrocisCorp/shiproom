// The engine's side of the desktop app: it runs in Electron's main process, where programs can be started
// and files kept, and is served to the window over one message channel. This file is the composition root
// for that side: it picks the engine, the vendors' adapters and the machine, and knows nothing of Electron
// (electron/main.cjs hands it a way to post to the window and passes on what the window says).
import { serveEngine, type Engine } from "@shiproom/engine-port";
import { createSoloEngine } from "@shiproom/engine-solo";
import { fileLogs, nodeClock, nodeGit, nodeProcesses, nodeToolServer, sessionWorktrees } from "@shiproom/host-node";
import { claudeCode, codex } from "@shiproom/providers";
import { createTeam } from "virtual:shiproom-team";

import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { isProviderId } from "@shiproom/domain";
import { acpProvider, googleCli, type CliProfile } from "./acp";

import { discoverSpecifications, featureDocuments, saveSpecification, specificationTemplate } from "./specifications";
import { installCli, validSource, vendorInstallers } from "./install";

export interface HostOptions {
  /** Where the logs are kept: a folder of the app's own, never the owner's project. */
  folder: string;
  /** Where the team's worktrees go: a folder of the app's own, outside every project. */
  worktrees: string;
  chooseRepository?(folder: string): Promise<string | null>;
  env: NodeJS.ProcessEnv;
  bundledProviderDir?: string;
  teamAllowed?: () => Promise<boolean>;
  /** Whether the owner picked this folder in the system's own dialog while this app was open. */
  granted(folder: string): boolean;
  /** Posts a message to the window. */
  post(message: unknown): void;
  /** Told about what went wrong that was not the owner's doing. */
  action?(command: Parameters<Engine["send"]>[0]): void;
  saved?(fact: unknown, project?: string): void;
  onError(what: string, error?: unknown): void;
}

export interface Host {
  projectFolder(id: string): string;
  specificationTemplate(id: string, kind: string): Promise<string | null>;
  specifications(id: string): Promise<string[]>;
  documents(id: string, path: string): ReturnType<typeof featureDocuments>;
  saveDocument(id: string, path: string, expected: string | null, content: string): ReturnType<typeof saveSpecification>;
  /** A message from the window. */
  activeWork(): boolean;
  receive(message: unknown): void;
  /** Ends every session and resolves once everything is written down. */
  stop(): Promise<void>;
  /** Looks again at the vendors' tools: the owner may have installed one, signed in or switched accounts. */
  recheck(): void;
  addProvider(name: string, command: string, args: string[]): Promise<string>;
  installProvider(id: string, source: string | undefined, confirm: (source: string) => Promise<boolean>): Promise<void>;
  verifyProvider(): Promise<void>;
}

export async function startHost(options: HostOptions): Promise<Host> {
  const runtime = join(options.folder, "provider-node-24.23.0");
  const store = options.bundledProviderDir;
  const env = { ...options.env, PATH: store ? [store,"/usr/bin","/bin"].join(":") : process.platform === "win32" ? options.env.PATH ?? options.env.Path : [options.env.PATH, join(runtime, "bin"), "/opt/homebrew/bin", "/usr/local/bin"].filter(Boolean).join(":") };
  const machine = nodeProcesses(env, !store);
  // With the team engine, every member runs and answers through Shiproom's tools; without it, the Project Lead alone.
  const tools = createTeam ? nodeToolServer({ onError: options.onError }) : null;
  const team = createTeam && tools ? { conductor: createTeam({ readSpecification: featureDocuments, git: nodeGit(), worktrees: options.worktrees, chooseRepository: options.chooseRepository }), tools } : undefined;
  const profileDir = join(options.folder, "providers");
  const probeDir = join(options.folder, "cli-check");
  await Promise.all([mkdir(profileDir, { recursive: true }), mkdir(probeDir, { recursive: true })]);
  const providers = [...(store ? [] : [claudeCode(machine)]), codex(machine, { cwd: probeDir, clock: nodeClock })];
  const profiles = new Map<string, CliProfile>();
  const installs = new Map<string, Promise<void>>();
  const adapter = (p: CliProfile) => acpProvider(p, machine, probeDir, env);
  const valid = (p: CliProfile) => p && isProviderId(p.id) && typeof p.name === "string" && p.name.length > 0 &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(p.command) && Array.isArray(p.args) && p.args.every(a => typeof a === "string" && /^[a-zA-Z0-9_-]+$/.test(a));
  for (const file of (store ? [] : await readdir(profileDir)).sort().filter(f => f.endsWith(".json"))) {
    try {
      const profile: CliProfile = JSON.parse(await readFile(join(profileDir, file), "utf8"));
      if (!valid(profile) || file !== profile.id + ".json" || providers.some(p => p.id === profile.id)) throw new Error("Invalid CLI profile");
      profiles.set(profile.id, profile);
      providers.push(adapter(profile));
    } catch (e) { options.onError("Could not load " + file, e); }
  }
  const logs = fileLogs(options.folder);
  const engine = await createSoloEngine({
    team, teamAllowed: options.teamAllowed, backgroundProviderCheck: true,
    worktrees: sessionWorktrees(join(options.worktrees, "sessions"), options.chooseRepository),
    // Every tool this version can run: each is looked for on the machine, and what is not there is shown with how to install it.
    providers,
    logs: { ...logs, async append(name, entries) {
      await logs.append(name, entries);
      entries.forEach(entry => options.saved?.(entry, name.startsWith("project-") ? name.slice(8) : undefined));
    } },
    clock: nodeClock,
    onError: options.onError,
  });
  // The window is not trusted with paths: a project can only be made in a folder the owner picked in the
  // system's dialog. Projects that already exist carry their folder in their own log, which only this side writes.
  const guarded: Engine = {
    snapshot: engine.snapshot,
    subscribe: engine.subscribe,
    send(command) {
      if (command.type === "create-mission" && !options.granted(command.folder)) throw new Error("A project can only be made in a folder the owner picked.");
      options.action?.(command);
      engine.send(command);
    },
  };
  let handler: (message: unknown) => void = () => {};
  const stopServing = serveEngine(
    guarded,
    { post: options.post, listen: (h) => { handler = h; return () => { handler = () => {}; }; } },
    (message, error) => options.onError(error ? "A command from the window failed." : "A message from the window was not a command and was dropped.", error ?? kindOf(message)),
  );
  const projectFolder = (id: string) => {
    const folder = engine.projectFolder(id);
    if (!folder) throw Error("Open a project before working with its specs.");
    return folder;
  };
  return {
    projectFolder,
    specificationTemplate: (id, kind) => specificationTemplate(projectFolder(id), kind),
    specifications: id => discoverSpecifications(projectFolder(id)),
    documents: (id, path) => featureDocuments(projectFolder(id), path),
    async saveDocument(id, path, expected, content) {
      const m = engine.snapshot().missions.find(m => m.meta.id === id);
      if (m?.sessionParent && !m.checkout) throw Error("Enable coding in this session before saving project files.");
      return saveSpecification(projectFolder(id), path, expected, content);
    },
    activeWork: () => installs.size > 0 || engine.snapshot().missions.some(m => m.team.some(r => ["working","reviewing","waiting"].includes(r.status))),
    receive: (message) => handler(message),
    async stop() { stopServing(); await engine.stop(); await tools?.stop(); },
    async installProvider(id, requested, confirm) {
      if (store) throw Error("Providers in this edition are installed through App Store updates.");
      const pending = installs.get(id);
      if (pending) return pending;
      const p = engine.snapshot().providers.find(p => p.id === id);
      if (!p || p.status !== "missing") throw new Error("This CLI is not awaiting installation.");
      const job = (async () => {
        const profile = profiles.get(id);
        const vendor = vendorInstallers.get(id);
        const source = vendor ?? requested ?? profile?.installSource;
        if (!source || !validSource(source)) throw new Error("Enter the provider’s npm package or HTTPS shell installer URL.");
        if (!vendor && (!profile || !await confirm(source))) return;
        await installCli(machine, source, p.cli, runtime);
        if (profile && !vendor && profile.installSource !== source) {
          const staged = join(profileDir, randomUUID() + ".tmp");
          const updated = { ...profile, installSource: source };
          try {
            await writeFile(staged, JSON.stringify(updated), { mode: 0o600 });
            await rename(staged, join(profileDir, id + ".json"));
            profile.installSource = source;
          } finally { await unlink(staged).catch(() => {}); }
        }
        await engine.recheck(true);
      })().finally(() => installs.delete(id));
      installs.set(id, job);
      return job;
    },
    verifyProvider: () => engine.recheck(true),
    async addProvider(name, command, args) {
      if (store) throw Error("This edition uses providers included with Shiproom.");
      const profile: CliProfile = command === "agy" ? googleCli : { name, command, args, id: "acp-" + command.toLowerCase().replaceAll(".", "-") };
      if (!valid(profile)) throw new Error("Use an executable name and separate ACP startup arguments.");
      const savedInstaller = profiles.get(profile.id)?.installSource;
      if (savedInstaller) profile.installSource = savedInstaller;
      const file = join(profileDir, profile.id + ".json");
      const staged = join(profileDir, randomUUID() + ".tmp");
      await writeFile(staged, JSON.stringify(profile), { mode: 0o600 });
      try { await rename(staged, file); } catch (e) { await unlink(staged).catch(() => {}); throw e; }
      profiles.set(profile.id, profile);
      const index = providers.findIndex(p => p.id === profile.id);
      if (index < 0) providers.push(adapter(profile));
      else providers[index] = adapter(profile);
      await engine.recheck(true);
      return profile.id;
    },
    recheck: () => { void engine.recheck().catch((error) => options.onError("Could not look at the tools again.", error)); },
  };
}

// What a dropped message claimed to be, without what was in it: it may hold what the owner typed.
function kindOf(message: unknown): string {
  const m = message as { kind?: unknown; command?: { type?: unknown } } | null;
  return m && typeof m === "object" ? `kind: ${String(m.kind)}, command: ${String(m.command?.type)}` : typeof message;
}
