// Starts the real app on Windows, uses it, and photographs the screen:
// node desktop/smoke.mjs unmark-gui.exe SCREENSHOT_FOLDER
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [exe, shots] = process.argv.slice(2).map((path) => resolve(path));
const images = resolve(import.meta.dirname, "../testdata/images");
mkdirSync(shots, { recursive: true });

const powershell = (script) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" });
const photograph = (name) =>
  powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object System.Drawing.Bitmap $area.Width, $area.Height
    [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
    $picture.Save('${join(shots, name)}.png')`);

async function until(what, probe, seconds = 30) {
  let last;
  for (let left = seconds * 5; left > 0; left--) {
    const value = await Promise.resolve().then(probe).catch((error) => void (last = error));
    if (value) return value;
    await sleep(200);
  }
  throw new Error(`gave up waiting for ${what}`, { cause: last });
}

const app = spawn(exe, { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9333" } });
let closed = false;
app.on("exit", (code) => (closed = `exit code ${code}`));
try {
  const target = await until("the app's window", async () => {
    assert.ok(!closed, `the app closed by itself, ${closed}`);
    const targets = await (await fetch("http://127.0.0.1:9333/json")).json();
    return targets.find((t) => t.type === "page" && t.url.includes("unmark"));
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => Object.assign(socket, { onopen: done, onerror: fail }));
  const waiting = new Map();
  let id = 0;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    waiting.get(message.id)?.(message);
  };
  const send = async (method, params = {}) => {
    const { result, error } = await new Promise((done) => {
      waiting.set(++id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });
    if (error) throw new Error(`${method}: ${error.message}`);
    return result;
  };
  const page = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, userGesture: true, awaitPromise: true, returnByValue: true });
    assert.ok(!exceptionDetails, exceptionDetails?.exception?.description);
    return result.value;
  };
  const press = (id) => page(`document.getElementById("${id}").click()`);

  await until("the page", () => page(`document.readyState === "complete" && !!document.getElementById("example")`));
  console.log(`app: running at ${await page("location.href")}`);

  await press("example");
  assert.equal(await page(`document.getElementById("total").textContent`), "10");
  const clean = await page(`document.getElementById("result").value`);
  assert.match(clean, /^# Trail notes\n\nThe lower path floods after heavy rain\./);
  await sleep(500);
  photograph("app-text");

  await press("copy");
  await until("the copy button", () => page(`document.getElementById("copy").textContent === "Copied"`), 5);
  assert.equal(powershell("Get-Clipboard -Raw").replaceAll("\r", "").trim(), clean.trim());
  console.log("app: clean text reached the Windows clipboard");

  const saved = join(homedir(), "Downloads", "marks.in-clean.png");
  rmSync(saved, { force: true });
  const { root } = await send("DOM.getDocument");
  const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#file" });
  await send("DOM.setFileInputFiles", { nodeId, files: [join(images, "marks.in.png")] });
  await until("the image", () => page(`!!document.querySelector("#cleaned button")`));
  await page(`document.querySelector("#cleaned button").click()`);
  await until("the saved image", () => existsSync(saved) && readFileSync(saved).equals(readFileSync(join(images, "marks.out.png"))));
  console.log("app: clean image saved to Downloads, byte for byte as expected");
  await sleep(500);
  photograph("app-image");

  assert.ok(!closed);
  console.log("app: all checks pass");
} catch (error) {
  photograph("app-failed");
  console.log(powershell(`Get-CimInstance Win32_Process | Where-Object Name -match 'unmark|webview' | Select-Object -First 4 | Format-List Name, CommandLine`));
  throw error;
} finally {
  app.kill();
}
