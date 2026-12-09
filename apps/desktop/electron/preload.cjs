// The renderer gets a narrow, explicit surface: the folder dialog, opening what an agent named, and, when the app runs real agents, one
// message channel to the engine in the main process. It never gets Node, a path to read, or a program to start.
const { contextBridge, ipcRenderer } = require("electron");

const ENGINE = "shiproom:engine";
// Asked once, before the page runs: whether an engine is served in the main process (see main.cjs).
const kind = ipcRenderer.sendSync("shiproom:engine-kind");
const real = kind === "real" || kind === "licensed";

ipcRenderer.on("shiproom:upgrade-required", () => window.dispatchEvent(new Event("shiproom-upgrade")));

ipcRenderer.on("shiproom:startup-failed", () => window.dispatchEvent(new Event("shiproom-startup-failed")));

window.addEventListener("click", event => {
  const el = event.target?.closest?.("button,a,input,select,summary,[role=button],[role=radio]");
  if (el) ipcRenderer.send("shiproom:interaction", el.matches("a") ? "link" : el.localName === "div" ? "control" : el.localName);
}, true);

// A menu selection can arrive while the engine is loading its first workspace.
let pendingOpenFolder = false;
let openFolderListener;
ipcRenderer.on("shiproom:request-open-folder", () => {
  if (openFolderListener) openFolderListener();
  else pendingOpenFolder = true;
});

contextBridge.exposeInMainWorld("shiproom", {
  onOpenFolderRequested: listener => {
    openFolderListener = listener;
    if (pendingOpenFolder) {
      pendingOpenFolder = false;
      listener();
    }
    return () => { if (openFolderListener === listener) openFolderListener = undefined; };
  },
  platform: process.platform,
  storeEdition: !!process.mas,
  codexHome: process.mas ? ipcRenderer.sendSync("shiproom:codex-home") : undefined,
  openSample: process.mas ? () => ipcRenderer.invoke("shiproom:open-sample") : undefined,
  updates: process.mas ? undefined : {
    action: op => ipcRenderer.invoke("shiproom:update",op),
    listen: fn => {const listener=(_event,state)=>fn(state);ipcRenderer.on("shiproom:update-state",listener);return ()=>ipcRenderer.removeListener("shiproom:update-state",listener);}
  },
  sendFeedback: (description, screenshots) => ipcRenderer.invoke("shiproom:feedback", description, screenshots),
  appearance: {
    read: () => ipcRenderer.invoke("shiproom:appearance"),
    set: mode => ipcRenderer.invoke("shiproom:appearance", mode),
    listen: callback => {
      const update = (_event, mode) => callback(mode);
      ipcRenderer.on("shiproom:appearance-changed", update);
      return () => ipcRenderer.removeListener("shiproom:appearance-changed", update);
    },
  },
  dictation: process.platform === "darwin" ? {
    control: (action, id) => ipcRenderer.invoke("shiproom:dictate", action, id),
    listen: callback => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on("shiproom:dictation-state", listener);
      return () => ipcRenderer.removeListener("shiproom:dictation-state", listener);
    },
  } : undefined,
  billing: kind === "licensed" ? (action, input) => ipcRenderer.invoke("shiproom:billing", action, input) : undefined,
  onNotification: callback => {
    let active = true;
    const read = () => ipcRenderer.invoke("shiproom:notification-target").then(target => {
      if (active && target) callback(target);
    });
    ipcRenderer.on("shiproom:notification", read);
    queueMicrotask(() => { if (active) read(); });
    return () => { active = false; ipcRenderer.removeListener("shiproom:notification", read); };
  },
  reportError: (name, stack) => ipcRenderer.send("shiproom:renderer-error", { name, stack }),
  addProvider: (name, command, args) => ipcRenderer.invoke("shiproom:add-provider", name, command, args),
  verifyProvider: () => ipcRenderer.invoke("shiproom:verify-provider"),
  installProvider: (id, source) => ipcRenderer.invoke("shiproom:install-provider", id, source),
  providerLogin: (id) => ipcRenderer.invoke("shiproom:provider-login", id),
  preview: !real,
  // Shows the system folder dialog and returns what Shiproom can read about the chosen folder.
  specifications: {
    template: (project, kind) => ipcRenderer.invoke("shiproom:specifications", "template", project, kind),
    list: project => ipcRenderer.invoke("shiproom:specifications", "list", project),
    read: (project, file) => ipcRenderer.invoke("shiproom:specifications", "read", project, file),
    save: (project, file, expected, content) => ipcRenderer.invoke("shiproom:specifications", "save", project, file, expected, content),
  },
  pickSpecification: project => ipcRenderer.invoke("shiproom:pick-specification", project),
  openFolder: (mode) => ipcRenderer.invoke("shiproom:open-folder", mode === "new" ? "new" : "existing"),
  // Opens a file, folder or web page an agent named, in the owner's own app for it. `base` is the project's
  // folder, for a path named from inside it. The main process decides what may be opened.
  open: (target, base) => ipcRenderer.invoke("shiproom:open", { target: String(target), base: base ? String(base) : "" }),
  // The engine port's channel. Messages are plain data; the main process checks every one.
  engine: real ? {
    post: (message) => ipcRenderer.send(ENGINE, message),
    listen: (handler) => {
      const heard = (_event, message) => handler(message);
      ipcRenderer.on(ENGINE, heard);
      return () => ipcRenderer.removeListener(ENGINE, heard);
    },
  } : undefined,
});
