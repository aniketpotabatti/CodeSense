import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const bodies = [];
  await page.route("**/api/codesense", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { available: true, provider: "demo", model: "Demo" } });
    const body = route.request().postDataJSON();
    bodies.push(body);
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'data: {"delta":"Check the failing assignment."}\n\ndata: [DONE]\n\n',
    });
  });
  const click = (name) => page.getByRole("button", { name, exact: true }).last().click();
  const report = page.getByLabel("Error report", { exact: true });
  await page.goto(base);
  await page.locator(".monaco-editor").first().waitFor();
  await page.waitForFunction(() =>
    window.monaco.editor.getEditors()[0]?.getAction("codesense.explainError"),
  );
  await click("Ask");
  await page.getByText("Workspace files (0)", { exact: true }).click();
  await page.getByRole("checkbox", { name: "graph.py", exact: true }).check();
  await click("Close");
  await page.evaluate(async () => {
    const m = window.monaco;
    const editor = m.editor.getEditors()[0];
    editor.setPosition({ lineNumber: 2, column: 1 });
    m.editor.setModelMarkers(editor.getModel(), "fixture", [
      {
        startLineNumber: 2,
        endLineNumber: 2,
        startColumn: 1,
        endColumn: 4,
        severity: m.MarkerSeverity.Error,
        message: "Type mismatch",
        code: "TS2322",
      },
    ]);
    await editor.getAction("codesense.explainError").run();
  });
  assert.match(await report.inputValue(), /retry.ts:2:1 .*TS2322/);
  await click("Attach around retry.ts:2");
  await click("Review request");
  assert.equal(bodies.length, 0);
  await click("Send request");
  await click("Open retry.ts:2");
  await page.waitForFunction(
    () => window.monaco.editor.getEditors()[0].getPosition().lineNumber === 2,
  );
  assert.equal(bodies[0].mode, "debug");
  assert.equal(bodies[0].contextFiles.length, 1);
  assert.ok(bodies[0].contextFiles[0].content.includes("attempts"));
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Ask");
  await click("Explain Error");
  await report.fill("AssertionError: expected 5\n at graph.py:3:2");
  await page.screenshot({ path: "screenshots/debug-mobile.png" });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await click("Review request");
  await click("Send request");
  await click("Open graph.py:3");
  await page.waitForFunction(() => {
    const e = window.monaco.editor.getEditors()[0];
    return e.getModel().uri.path === "/graph" && e.getPosition().lineNumber === 3;
  });
  assert.equal(bodies[1].contextFiles.length, 0);
  assert.deepEqual(errors, []);
  console.log(
    "Monaco diagnostic, preview, source attachment, pasted error and cross-file navigation passed",
  );
} finally {
  await browser.close();
}
