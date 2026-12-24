import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";
const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(40000);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/codesense", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { available: true, provider: "demo", model: "Demo" } });
    const body = route.request().postDataJSON();
    const risks =
      body.language === "python"
        ? [{ line: 1, severity: "low", msg: "Check graph" }]
        : [
            ...(body.snippet.includes("readonly attempts")
              ? []
              : [
                  {
                    line: 2,
                    endLine: 3,
                    severity: "high",
                    confidence: "medium",
                    msg: "Mutable options",
                    explanation: "Callers can mutate retry settings",
                    suggestion: "Make attempts readonly",
                    fix: {
                      original: "attempts: number;",
                      replacement: "readonly attempts: number;",
                    },
                  },
                ]),
            { line: 4, severity: "low", msg: "Check retry predicate" },
          ];
    const delta = JSON.stringify({
      summary: "Review results",
      walkthrough: "Inspect inputs",
      risks,
    });
    await route.fulfill({
      contentType: "text/event-stream",
      body: "data: " + JSON.stringify({ delta }) + "\n\ndata: [DONE]\n\n",
    });
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const panel = page.getByRole("region", { name: "Review findings" });
  const high = panel.locator("article").filter({ hasText: "Mutable options" });
  const low = panel.locator("article").filter({ hasText: "Check retry predicate" });
  const review = () => page.locator("header").getByRole("button", { name: "Review" }).click();
  await page.goto(base);
  await page.locator(".monaco-editor").first().waitFor();
  await review();
  await high.getByRole("checkbox").check();
  await page.locator(".monaco-editor .review-note").first().waitFor();
  await high.getByRole("button", { name: /retry.ts:2/ }).click();
  await page.locator(".review-focus").first().waitFor();
  await page.waitForFunction(
    () => window.monaco.editor.getEditors()[0].getPosition().lineNumber === 2,
  );
  await button("Copy PR comment").click();
  const comment = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll(
    "\r\n",
    "\n",
  );
  assert.ok(comment.includes("Mutable options") && !comment.includes("Check retry predicate"));
  const pending = page.waitForEvent("download");
  await button("Export selected").click();
  assert.equal(await readFile(await (await pending).path(), "utf8"), comment);
  await low.getByText("Dismiss finding").click();
  await panel.getByLabel("Filter status").selectOption("Dismissed");
  assert.equal(await high.count(), 0);
  await low.getByText("Reopen").click();
  await panel.getByLabel("Filter status").selectOption("All");
  await low.getByText("Mark resolved").click();
  await panel.getByLabel("Filter severity").selectOption("high");
  assert.equal(await low.count(), 0);
  await panel.getByLabel("Filter severity").selectOption("All");
  await high.getByText("Explain finding").click();
  assert.match(await page.getByLabel("Question", { exact: true }).inputValue(), /Explain why/);
  await button("Close").last().click();
  await page.screenshot({ path: "screenshots/review-panel.png" });
  await button("Preview fix").click();
  await button("Apply selected").click();
  await page.waitForFunction(() =>
    window.monaco.editor.getEditors()[0].getValue().includes("readonly attempts"),
  );
  await panel.getByText(/Outdated findings/).waitFor();
  await button("Recheck retry.ts").click();
  await panel.getByText(/previous findings/).waitFor();
  assert.equal(await high.count(), 0);
  await low.getByText(/Reported again/).waitFor();
  await page.getByRole("tab", { name: /graph.py/ }).click();
  await review();
  await button("Recheck graph.py").waitFor();
  assert.equal(await button("Recheck retry.ts").count(), 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Open insights").click();
  await panel.getByText("Check graph", { exact: true }).waitFor();
  await button("graph.py:1").scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector('[role="dialog"]')?.getBoundingClientRect().top < 150);
  await page.screenshot({ path: "screenshots/review-mobile.png" });
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await button("graph.py:1").click();
  await panel.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log(
    "Review annotations, navigation, filters, selected exports, explanation, fix, recheck and grouping passed",
  );
} finally {
  await browser.close();
}
