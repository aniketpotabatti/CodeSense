import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const bodies = [];
  await page.route("**/api/codesense", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { available: true, provider: "openai", model: "test-model" } });
    bodies.push(route.request().postDataJSON());
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"delta":"example"}\n\ndata: [DONE]\n\n',
    });
  });
  await page.goto(new URL("/favicon.svg", base).href);
  await page.evaluate(() => {
    const files = [
      "main.ts",
      "private.ts",
      "visible.ts",
      ".codesenseignore",
      "extra.ts",
      "excluded.ts",
    ].map((name, i) => ({
      name,
      id: "file" + i,
      language: "typescript",
      local: i === 4,
      excludeAI: i === 5,
      content: ["const a = 1", "forbidden", "visible", "private.ts", "local only", "forbidden"][i],
    }));
    localStorage.setItem(
      "codesense-v1",
      JSON.stringify({ state: { files, activeFileId: "file0" }, version: 0 }),
    );
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const editor = page.locator(".monaco-editor").first();
  const review = page.locator("header").getByRole("button", { name: "Review" });
  const send = button("Send request");
  const post = () =>
    page.waitForRequest((r) => r.method() === "POST" && r.postDataJSON()?.mode === "review");
  await page.goto(base);
  await editor.waitFor();
  await review.click();
  await send.waitFor();
  assert.equal(bodies.length, 0);
  const dialog = page.getByRole("dialog");
  assert.ok((await dialog.innerText()).includes("test-model"));
  assert.ok(!(await dialog.innerText()).includes("forbidden"));
  await dialog.getByLabel("visible.ts").uncheck();
  await dialog.getByLabel("extra.ts").check();
  let request = post();
  await send.click();
  assert.deepEqual(
    (await request).postDataJSON().contextFiles.map((f) => f.name),
    ["extra.ts"],
  );
  await page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  request = post();
  await page.keyboard.press("Control+s");
  assert.deepEqual(
    (await request).postDataJSON().contextFiles.map((f) => f.name),
    ["visible.ts"],
  );
  await page.evaluate(() =>
    window.monaco.editor.getEditors()[0].setValue('const password = "synthetic-value"'),
  );
  await review.click();
  await send.waitFor();
  assert.ok(await send.isDisabled());
  await dialog.getByLabel(/Redact likely secrets/).check();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "screenshots/privacy-mobile.png" });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  request = post();
  await send.click();
  assert.ok((await request).postDataJSON().snippet.includes("[REDACTED]"));
  assert.ok(!JSON.stringify(bodies).includes("synthetic-value"));
  assert.ok(!JSON.stringify(bodies).includes("forbidden"));
  await page.setViewportSize({ width: 1280, height: 800 });
  await button("Settings").click();
  await page.getByLabel("Keep API key for this session only").check();
  await page.getByLabel("API key", { exact: true }).fill("sk-synthetic-example");
  await button("Save key").click();
  await button("Settings").click();
  assert.equal(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("codesense-v1")).state.settings.apiKey,
    ),
    "",
  );
  const download = page.waitForEvent("download");
  await button("Export preferences").click();
  const preferences = JSON.parse(await readFile(await (await download).path(), "utf8"));
  assert.ok(!("apiKey" in preferences));
  page.once("dialog", (d) => d.accept());
  const navigation = page.waitForEvent("load");
  await page.getByLabel("Shared computer").click();
  await navigation;
  await editor.waitFor();
  assert.ok(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("codesense-v1")).state.settings.shared,
    ),
  );
  await button("Settings").click();
  page.once("dialog", (d) => d.accept());
  const cleared = page.waitForEvent("load");
  await button("Clear local data").click();
  await cleared;
  await editor.waitFor();
  assert.ok(
    await page.evaluate(
      () => !JSON.parse(localStorage.getItem("codesense-v1")).state.settings.shared,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Request preview, exclusions, redaction, preferences, shared mode and clearing passed",
  );
} finally {
  await browser.close();
}
