// The installed app publishes its ephemeral debugging port only for this smoke test.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const expectTeam = process.env.SHIPROOM_EXPECT_TEAM === "1";
const deadline = Date.now() + 90_000;
let failure;
while (Date.now() < deadline) {
  let socket;
  try {
    const [port] = (await readFile(join(process.argv[2], "DevToolsActivePort"), "utf8")).split(/\r?\n/);
    const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    const page = pages.find(p => p.type === "page" && p.url.startsWith("file:"));
    if (!page) throw new Error("Waiting for the packaged page");
    socket = new WebSocket(page.webSocketDebuggerUrl);
    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Renderer timeout")), 3000);
      socket.onerror = () => { clearTimeout(timer); reject(new Error("Renderer disconnected")); };
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id === 1) { clearTimeout(timer); resolve(message.result?.result?.value); }
      };
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: {
        expression: (expectTeam ? 'typeof window.shiproom?.billing === "function" && ' : '') +
          'window.shiproom?.platform === "win32" && !window.shiproom.preview && document.body.innerText.includes("Welcome to Shiproom")'
      } }));
    });
    if (response === true) process.exit(0);
    failure = "Welcome screen pending";
  } catch (error) { failure = error.message; }
  finally { socket?.close(); }
  await delay(500);
}
throw new Error("Windows startup check failed: " + failure);
