import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", event => { if (event.type() === "error") errors.push(event.text().slice(0, 120)); });
  page.setDefaultTimeout(8000);
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.inputs = [];
    window.fetch = async (url, options) => {
      if (url !== "/api/codesense" || options?.method !== "POST") return fetch(url, options);
      const input = JSON.parse(options.body);
      window.inputs.push(input);
      if (window.failure) {
        const error = window.failure;
        window.failure = null;
        return Response.json({ error, message: "Try later", retryAfter: 1500 },
          { status: error === "RATE_LIMITED" ? 429 : 504 });
      }
      return new Response(new ReadableStream({
        start(controller) {
          const send = data => controller.enqueue(new TextEncoder().encode("data: " + data + "\n\n"));
          window.delta = text => send(JSON.stringify({ delta: text }));
          window.finish = () => { send("[DONE]"); controller.close(); };
          options.signal.addEventListener("abort", () => {
            window.aborted = true;
            controller.error(new DOMException("Aborted", "AbortError"));
          });
        },
      }));
    };
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const tool = name => page.locator("header").getByRole("button", { name, exact: true }).click();
  await page.goto(base);
  await page.locator(".monaco-editor").first().waitFor({ timeout: 45000 });
  await page.evaluate(() => {
    const editor = window.monaco.editor.getEditors()[0];
    editor.focus();
    editor.setSelection({ startLineNumber: 8, startColumn: 1, endLineNumber: 9, endColumn: 5 });
  });
  await page.locator("footer").getByText(/chars · 2 lines/).waitFor();
  await tool("Explain");
  await page.getByText("Waiting for response").waitFor();
  await page.getByText(/retry.ts \/ withRetry \/ L8–9/).waitFor();
  await page.evaluate(() => window.delta("Partial answer"));
  await page.getByText("Receiving response").waitFor();
  await button("Cancel").click();
  await page.getByText("Partial answer", { exact: true }).waitFor();
  assert.ok(await page.evaluate(() => window.aborted));
  await page.evaluate(() => window.monaco.editor.getEditors()[0].setPosition({ lineNumber: 1, column: 1 }));
  await button("Retry").click();
  await page.waitForFunction(() => window.inputs.length >= 2);
  assert.ok(await page.evaluate(() => window.inputs[0].snippet === window.inputs[1].snippet));
  await page.evaluate(() => { window.delta("Fresh answer"); window.finish(); });
  await page.getByText("Fresh answer").waitFor();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await button("Copy insight").click();
  await page.getByText("Copied to clipboard").waitFor();
  await page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  await page.keyboard.press("Control+s");
  await page.keyboard.press("Control+s");
  await page.getByText("Waiting for response").waitFor();
  assert.equal(await page.evaluate(() => window.inputs.filter(i => i.mode === "review").length), 1);
  await button("Cancel").click();
  await page.evaluate(() => { window.failure = "RATE_LIMITED"; });
  await tool("Test");
  await page.getByRole("button", { name: /Retry in/ }).waitFor();
  await button("Retry").waitFor();
  await page.evaluate(() => { window.failure = "PROVIDER_TIMEOUT"; });
  await button("Retry").click();
  await page.getByText(/Request timed out/).waitFor();
  const separator = page.getByRole("separator", { name: "Resize editor and insights" });
  await separator.focus();
  const start = (await separator.boundingBox()).x;
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(x => document.querySelector(".codesense-handle").getBoundingClientRect().x < x, start);
  await page.keyboard.press("End");
  await page.waitForFunction(x => document.querySelector(".codesense-handle").getBoundingClientRect().x > x, start);
  await page.keyboard.press("Control+k");
  await page.getByRole("option").filter({ hasText: "Switch to light theme" }).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await page.screenshot({ path: "screenshots/058-narrow.png" });
  await button("File versions").click();
  await button("Close").click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "File versions");
  await page.setViewportSize({ width: 390, height: 844 });
  await tool("Explain");
  await button("Open insights").click();
  await button("Cancel").click();
  await button("Retry").waitFor();
  await page.screenshot({ path: "screenshots/058-drawer.png" });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("Streaming, retry input, copy, save deduplication, cooldown, keyboard controls and mobile cancellation passed");
} finally {
  await browser.close();
}
