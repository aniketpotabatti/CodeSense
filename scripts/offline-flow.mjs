import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8081/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text().slice(0, 120)); });
  page.on("request", req => requests.push(new URL(req.url()).pathname));
  const button = name => page.getByRole("button", { name, exact: true });
  const editor = page.locator(".monaco-editor").first();
  const profile = page.locator("header").getByRole("button", { name: "Profile" });
  const loaded = () => page.waitForFunction(() => window.monaco?.editor.getEditors().length > 0);
  const tab = name => page.getByRole("tab", { name }).click();
  await page.goto(base);
  await editor.waitFor();
  await loaded();
  // A cold preview must fetch all language workers before the first client is controlled.
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 90000 });
  console.log("Offline shell installed");
  const cached = await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.startsWith("codesense-shell-"));
    return (await (await caches.open(name)).keys()).map(req => new URL(req.url).pathname);
  });
  assert.ok(cached.includes("/") && cached.some(path => path.includes("ts.worker")));
  assert.ok(!cached.some(path => path.startsWith("/api/")));
  assert.ok(!requests.some(path => path.includes("/python-")));
  requests.length = 0;
  await context.setOffline(true);
  await page.reload();
  await loaded();
  await page.locator("footer").getByText("Offline").waitFor();
  await page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("// offline");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+s");
  await profile.click();
  await page.getByText("Complexity profile", { exact: true }).waitFor();
  await page.reload();
  await loaded();
  assert.ok(await page.evaluate(() => window.monaco.editor.getEditors()[0].getValue().startsWith("// offline")));
  await tab(/graph.py/);
  await page.waitForFunction(() => performance.getEntriesByType("resource").some(entry => entry.name.includes("/python-")));
  await tab(/retry.ts/);
  assert.ok(!requests.some(path => path.startsWith("/api/")));
  console.log("Offline reload, saved draft, local profiling and lazy language loading passed");
  await context.setOffline(false);
  await page.locator("footer").getByText("Offline").waitFor({ state: "hidden" });
  const session = await context.newCDPSession(page);
  async function memory() {
    await session.send("HeapProfiler.collectGarbage");
    return (await session.send("Runtime.getHeapUsage")).usedSize;
  }
  async function cycle() {
    for (const name of [/graph.py/, /pool.go/, /debounce.js/, /merge_sorted.rs/, /Unique.java/]) await tab(name);
    await button("Settings").click();
    await button("Reset sample files").click();
    await page.waitForFunction(() => window.monaco.editor.getEditors()[0].getModel().uri.path === "/retry");
    assert.equal(await page.evaluate(() => window.monaco.editor.getModels().length), 6);
  }
  await cycle();
  const baseline = await memory();
  for (let i = 0; i < 5; i++) await cycle();
  const growth = (await memory()) - baseline;
  console.log("Heap growth after five workspace resets (bytes)", growth);
  assert.ok(growth < 16 * 1024 * 1024);
  await page.evaluate(() => window.monaco.editor.getEditors()[0].setValue("// long line\n".repeat(8500)));
  await page.getByText(/Large file ·/).waitFor();
  await profile.click();
  await page.getByText("Complexity profile", { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => {
    const editor = window.monaco.editor.getEditors()[0];
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "x".repeat(1000001));
    const paste = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    editor.getDomNode().dispatchEvent(paste);
    return paste.defaultPrevented;
  }));
  await page.evaluate(() => window.monaco.editor.getEditors()[0].setValue("x".repeat(1000001)));
  await page.getByText(/Edit too large/).first().waitFor();
  assert.ok(await page.evaluate(() => window.monaco.editor.getEditors()[0].getValue() === "// long line\n".repeat(8500)));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual(errors, []);
  console.log("Large file, rejected edit and memory checks passed");
} finally {
  await browser.close();
}
