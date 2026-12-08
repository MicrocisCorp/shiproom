// Run after building the renderer: pnpm --filter @shiproom/desktop exec electron scripts/check-sidebar.cjs
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1200, height: 800, titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 18, y: 18 }, webPreferences: { partition: "sidebar-smoke" } });
  try {
    await win.loadFile(path.join(__dirname, "../dist/index.html"), { query: { demo: "1", view: "settings" } });
    const wc = win.webContents, js = code => wc.executeJavaScript(code);
    const edge = 'document.querySelector(".sidebar .pane-edge")', toggle = 'document.querySelector(".side-toggle")';
    const width = () => js(edge + '.getAttribute("aria-valuenow")');
    const point = selector => js('(()=>{const r=' + selector + '.getBoundingClientRect(); return {x:Math.floor(r.x+r.width/2),y:Math.floor(r.y+r.height/2)}})()');
    wc.debugger.attach();
    const mouse = async (type, pos, extra = {}) => {
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", {type: {mouseDown:"mousePressed",mouseMove:"mouseMoved",mouseUp:"mouseReleased"}[type],
        ...pos, button:extra.button || (extra.modifiers ? "left" : "none"), buttons: type==="mouseDown" || extra.modifiers ? 1 : 0, clickCount: extra.clickCount || 0});
      await pause(40);
    };
    const start = await point(edge), move = { ...start, x: start.x + 40 }, initial = await width();
    await mouse("mouseMove", start); await mouse("mouseMove", move);
    assert.equal(await width(), initial, "hover must not resize");
    await mouse("mouseDown", start, {button:"left",clickCount:1});
    await mouse("mouseMove", move, {modifiers:["leftButtonDown"]});
    assert.equal(Number(await width()), Number(initial)+40, "primary drag must resize");
    // Simulate a missed mouseup as the pointer returns from outside the window.
    await js(edge+'.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerId:1,clientX:400,buttons:0}))');
    assert.equal(Number(await width()), Number(initial)+40, "released pointer must not resize");
    await mouse("mouseUp", move, {button:"left",clickCount:1});
    for (const expanded of ["false","true"]) {
      const pos = await point(toggle);
      // Electron handles drag regions outside the renderer. Check that no draggable box covers the control.
      assert.equal(await js('Array.from(document.querySelectorAll("*")).some(e=>{if(getComputedStyle(e).webkitAppRegion!=="drag")return false;const r=e.getBoundingClientRect();return '+pos.x+'>=r.left&&'+pos.x+'<r.right&&'+pos.y+'>=r.top&&'+pos.y+'<r.bottom})'), false, "native drag region covers toggle");
      await mouse("mouseDown",pos,{button:"left",clickCount:1});await mouse("mouseUp",pos,{button:"left",clickCount:1});
      assert.equal(await js(toggle+'.getAttribute("aria-expanded")'),expanded); await pause(250);
    }
    console.log("Sidebar hover, drag, missed release, close and reopen passed.");
  } finally { win.destroy(); }
}).then(()=>app.exit(0),e=>{console.error(e);app.exit(1)});
