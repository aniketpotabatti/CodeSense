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
  const requests = [];
  await page.route("**/api/codesense", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { available: true, provider: "demo", model: "Demo" } });
    const body = route.request().postDataJSON();
    if (body.mode === "ask") requests.push(body);
    if (body.snippet.includes("please wait"))
      await new Promise((resolve) => setTimeout(resolve, 2000));
    const delta =
      body.mode === "ask"
        ? "Try exporting the type.\n\n~~~codesense-edit\n" +
          JSON.stringify({
            file: "retry.ts",
            original: "type RetryOptions",
            replacement: "export type RetryOptions",
          }) +
          "\n~~~"
        : "Insight from editor";
    await route.fulfill({
      contentType: "text/event-stream",
      body:
        "data: " +
        JSON.stringify({ delta: delta.replaceAll("~~~", String.fromCharCode(96).repeat(3)) }) +
        "\n\ndata: [DONE]\n\n",
    });
  });
  const click = (name) => page.getByRole("button", { name, exact: true }).last().click();
  const ask = async (question) => {
    await page.getByLabel("Question", { exact: true }).fill(question);
    await click("Review request");
    await click("Send request");
  };
  const value = () => page.evaluate(() => window.monaco.editor.getEditors()[0].getValue());
  await page.goto(base);
  await page.locator(".monaco-editor").first().waitFor();
  const original = await value();
  await click("Ask");
  await ask("Improve @retry.ts");
  await click("Preview edit");
  await click("Apply selected");
  assert.equal(await value(), "export " + original);
  await click("Close");
  await page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  await page.keyboard.press("Control+z");
  assert.equal(await value(), original);
  await click("Ask");
  await click("Branch");
  await ask("Why?");
  await page.getByRole("button", { name: "Regenerate" }).waitFor();
  assert.ok(requests[1].snippet.includes("Try exporting"));
  await click("Regenerate");
  await click("Send request");
  await page.waitForFunction(() => !document.body.innerText.includes("Waiting for answer"));
  await click("New chat");
  await ask("please wait");
  await click("Stop");
  await page.getByText("Stopped.", { exact: true }).waitFor();
  await click("Close");
  await page.reload();
  await page.locator(".monaco-editor").first().waitFor();
  await click("Ask");
  assert.ok((await page.getByLabel("Conversations").locator("option").count()) >= 4);
  await click("Close");
  await page.evaluate(() =>
    window.monaco.editor
      .getEditors()[0]
      .setSelection({ startLineNumber: 1, startColumn: 1, endLineNumber: 2, endColumn: 5 }),
  );
  await page.locator("header").getByRole("button", { name: "Explain" }).click();
  await click("Ask follow-up");
  await click("Attach selection");
  await ask("Explain again");
  await page.getByRole("button", { name: "Regenerate" }).waitFor();
  assert.ok(requests.at(-1).snippet.includes("Insight from editor"));
  assert.ok(requests.at(-1).contextFiles[0].name.includes("L1"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "screenshots/ask-mobile.png" });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log(
    "Ask streaming, edit, undo, branching, regeneration, cancellation, reload and follow-up passed",
  );
} finally {
  await browser.close();
}
