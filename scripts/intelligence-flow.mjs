import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name) => page.getByRole("button", { name, exact: true }).last();
  const text = (name) => page.getByText(name, { exact: true }).first();
  const file = (name, value) => ({
    name,
    buffer: Buffer.from(value),
    mimeType: "application/json",
  });
  const code = "import type {Entry} from './types';\nconst item:Entry={id:2};";
  let body;
  await page.route("**/api/codesense", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { available: true, provider: "demo", model: "Demo" } });
    body = route.request().postDataJSON();
    const ticks = String.fromCharCode(96).repeat(3);
    const delta =
      ticks +
      "codesense-edit\n" +
      JSON.stringify({
        file: "app.ts",
        original: "const item:Entry={id:2};",
        replacement: "const item:Entry={id:2};\nif(item.id) console.log(item.id);",
      }) +
      "\n" +
      ticks;
    await route.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ delta }) + "\n\ndata: [DONE]\n\n",
    });
  });
  await page.goto(base);
  await page.locator(".monaco-editor").first().waitFor();
  await button("File explorer").click();
  await page
    .getByLabel("Import files")
    .setInputFiles([
      file("app.ts", code),
      file("types.ts", "export interface Entry {id:number}"),
      file("openapi.yaml", "openapi: 3.1.0"),
    ]);
  await page.getByRole("tab", { name: /app.ts/ }).waitFor();
  await text("Code intelligence").click();
  await page.locator("summary").filter({ hasText: "Entry" }).first().click();
  await button("Definition · types.ts:1").click();
  await page.waitForFunction(() =>
    window.monaco.editor.getEditors()[0].getValue().startsWith("export interface Entry"),
  );
  const summary = page.locator("summary").filter({ hasText: "Entry" }).first();
  if (!(await button("Reference · app.ts:2").isVisible())) await summary.click();
  await button("Reference · app.ts:2").click();
  await page.waitForFunction(
    () => window.monaco.editor.getEditors()[0].getPosition().lineNumber === 2,
  );
  await page.screenshot({ path: "screenshots/intelligence-nav.png" });
  await button("Ask").click();
  await page.getByText("Schema and API context").click();
  await page.getByRole("checkbox", { name: "openapi.yaml" }).check();
  await page.getByLabel("Question", { exact: true }).fill("Improve @app.ts");
  await button("Review request").click();
  await button("Send request").click();
  await button("Preview edit").click();
  assert.ok(body.contextFiles.some((f) => f.name === "openapi.yaml"));
  const metrics = page.getByLabel("Refactor metrics");
  await metrics.getByText(/Cyclomatic · 1 → 2/).waitFor();
  await page.getByRole("checkbox").last().uncheck();
  await metrics.getByText(/Measured lines · 2 → 2/).waitFor();
  await page.getByRole("checkbox").last().check();
  await metrics.getByText(/Measured lines · 2 → 3/).waitFor();
  await text("Attach executed test reports").click();
  for (const label of ["Before", "After"]) {
    const report = {
      testResults: [
        {
          name: "suite",
          assertionResults: [
            { fullName: "valid", status: label === "Before" ? "failed" : "passed" },
          ],
        },
      ],
    };
    await page
      .getByLabel(label + " report")
      .setInputFiles(file(label + ".json", JSON.stringify(report)));
  }
  await metrics.getByText("Reported passes · 0/1 → 1/1").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await metrics.scrollIntoViewIfNeeded();
  await page.waitForFunction(
    () =>
      document.querySelector('[aria-label="Refactor metrics"]') &&
      !document.querySelector('[role="dialog"][aria-label="File explorer"]'),
  );
  await page.screenshot({ path: "screenshots/intelligence-mobile.png" });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("Definitions, references, schema, partial metrics and executed reports passed");
} finally {
  await browser.close();
}
