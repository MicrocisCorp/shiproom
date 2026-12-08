// Route each recording exclusively to the composer that requested it.
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");

function dictationController(binary, launch = spawn) {
  let active;
  return function control(sender, action, id) {
    if (typeof id !== "string" || !/^[a-z0-9-]{1,64}$/i.test(id)) throw Error("Invalid recording.");
    if (action !== "start") {
      if (active?.sender !== sender || active.id !== id) return;
      if (action === "stop") active.stop();
      if (action === "cancel") active.cancel();
      return;
    }
    if (active) throw Error("Dictation is already open.");
    const child = launch(binary, [], { stdio: ["pipe", "pipe", "ignore"] });
    const send = data => { if (!sender.isDestroyed()) sender.send("shiproom:dictation-state", { ...data, id }); };
    let finished = false, timer;
    function finish(data) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      active = undefined;
      sender.removeListener("destroyed", cancel);
      sender.removeListener("render-process-gone", cancel);
      sender.removeListener("did-start-navigation", navigate);
      if (data) send(data);
    }
    function cancel() { finish(); child.kill(); }
    function navigate(_event, _url, inPlace, mainFrame) { if (mainFrame && !inPlace) cancel(); }
    active = { sender, id, cancel, stop() {
      if (timer) return;
      child.stdin.write("stop\n");
      timer = setTimeout(() => { finish({ type: "error", message: "Dictation stopped. Your draft was kept." }); child.kill(); }, 4000);
    } };
    sender.once("destroyed", cancel);
    sender.once("render-process-gone", cancel);
    sender.on("did-start-navigation", navigate);
    child.stdin.on("error", () => {}); // The helper may have finalized before Stop arrived.
    const lines = createInterface({ input: child.stdout });
    lines.on("line", line => {
      if (finished) return;
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event.type === "error" || event.type === "final") finish(event);
      else if (event.type === "partial" || event.type === "recording") send(event);
    });
    child.once("error", () => finish({ type: "error", message: "Couldn’t open dictation. Please restart Shiproom and try again." }));
    child.once("close", code => finish(code === 0 ? { type: "final" } : { type: "error", message: "Dictation was interrupted. Your draft was kept." }));
  };
}
module.exports = { dictationController };
