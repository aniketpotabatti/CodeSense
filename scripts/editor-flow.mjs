import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
const errors = [];

async function openEditor(width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text().slice(0, 160));
  });
  const response = await page.goto(base, { waitUntil: "domcontentloaded" });
  assert.equal(response.status(), 200);
  await page.locator(".monaco-editor").first().waitFor({ timeout: 45000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  return page;
}

async function download(page, button, name) {
  const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
  assert.match(file.suggestedFilename(), name);
  const text = await readFile(await file.path(), "utf8");
  assert.ok(text.trim().length > 20);
  return text;
}

try {
  const page = await openEditor(1280, 800);
  const toolbar = page.locator("header").first();
  const command = async (label) => {
    await page.keyboard.press("Control+k");
    return page.getByRole("option").filter({ hasText: label });
  };
  for (const theme of ["light", "dark"]) {
    await (await command("Switch to " + theme + " theme")).click();
    await page.waitForFunction((value) => document.documentElement.dataset.theme === value, theme);
  }
  await download(page, await command("Export file as Markdown"), /\.md$/);
  console.log("Palette, themes and file export passed");

  // Avoid sending sample code to a configured provider during automated checks.
  const health = await (await page.request.get(new URL("/api/codesense", base).href)).json();
  assert.equal(health.provider, "demo", "Run editor checks on a keyless demo server");
  const panel = page.locator("aside");
  for (const mode of ["Explain", "Review", "Test", "Profile"]) {
    await toolbar.getByRole("button", { name: mode, exact: true }).click();
    const test = mode === "Test";
    const button = panel.getByRole("button", { name: test ? "Download test file" : "Export Markdown" });
    const output = await download(page, button, test ? /\.test\.ts$/ : /\.md$/);
    if (test) assert.match(output, /describe\(/);
    if (mode === "Review") assert.match(output, /Clear logic/);
    await panel.getByRole("button", { name: "Clear insight" }).click();
    await button.waitFor({ state: "hidden" });
    console.log(mode + " download and clear passed");
  }
  await page.close();

  const mobile = await openEditor(390, 844);
  await mobile.getByRole("button", { name: "Open insights" }).click();
  const sheet = mobile.locator("[data-vaul-drawer][data-state=open]");
  await sheet.getByText("Insights", { exact: true }).waitFor();
  await sheet.getByRole("button", { name: "Explain", exact: true }).waitFor();
  await mobile.keyboard.press("Escape");
  await sheet.waitFor({ state: "hidden" });
  await mobile.close();
  assert.deepEqual(errors, []);
  console.log("Mobile insights passed");
} finally {
  await browser.close();
}
