import assert from "node:assert/strict";
import { chromium } from "playwright";
import { checkedUrl } from "./browser-guard.mjs";
import { join } from "node:path";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
const root = await mkdtemp(join(tmpdir(), "workspace-"));
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 830 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  let sent = 0;
  page.on("pageerror", (e) => errors.push(e.stack || e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 120));
  });
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/codesense")) sent++;
  });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const menu = (name) => page.getByRole("menuitem", { name, exact: true });
  const tab = (name) => page.getByRole("tab", { name });
  const value = () => page.evaluate(() => window.monaco.editor.getEditors()[0].getValue());
  const path = page.getByLabel("File path", { exact: true });
  await page.goto(base);
  await page.locator(".monaco-editor").first().waitFor({ timeout: 45000 });
  await button("File explorer").click();
  await page
    .getByLabel("Import files")
    .setInputFiles({ name: "notes.md", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await tab(/notes.md/).waitFor();
  await mkdir(join(root, "project", "src"), { recursive: true });
  await writeFile(
    join(root, "project", "src", "main.py"),
    "print('hello')\nsecond_line\n" + "# line\n".repeat(200),
  );
  await writeFile(join(root, "project", "src", "helper.py"), "def helper(): pass");
  await page.getByLabel("Import folder").setInputFiles(join(root, "project"));
  await page.getByText("src", { exact: true }).click();
  await page.getByText("src", { exact: true }).click();
  const search = page.getByLabel("Search workspace");
  await search.fill("second_line");
  await page.getByText(/main.py · L2/).click();
  await page.waitForFunction(() => window.monaco.editor.getEditors()[0].getPosition().lineNumber === 2);
  await search.fill("");
  await page.evaluate(() => {
    const editor = window.monaco.editor.getEditors()[0];
    editor.setPosition({ lineNumber: 105, column: 2 });
    editor.setScrollTop(1900, 1);
  });
  await tab(/notes.md/).click();
  await tab(/main.py/).click();
  await page.waitForFunction(() => {
    const editor = window.monaco.editor.getEditors()[0];
    return editor.getPosition().lineNumber === 105 && editor.getScrollTop() > 1000;
  });
  await page.screenshot({ path: "screenshots/workspace-desktop.png" });
  const separator = page.getByRole("separator", { name: /Resize editor/ });
  await separator.focus();
  await page.keyboard.press("End");
  await page.waitForFunction(() => document.querySelector("aside").clientWidth <= 275);
  const viewport = page.locator("aside [data-radix-scroll-area-viewport]");
  assert.ok(await viewport.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("ArrowLeft");
  console.log("File and folder import, search, cursor and scroll passed");
  await button("New file").click();
  await path.fill("src/new.ts");
  await button("Create file").click();
  await tab(/new.ts/).dblclick();
  await path.fill("src/renamed.ts");
  await button("Rename").click();
  await page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  await page.keyboard.type("const answer = 42;");
  await tab(/renamed.ts.*Unsaved/).waitFor();
  const actions = page.getByRole("navigation").getByLabel("Actions for src/renamed.ts");
  await actions.click();
  const pending = page.waitForEvent("download");
  await menu("Download file").click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), "renamed.ts");
  assert.equal(await readFile(await download.path(), "utf8"), "const answer = 42;");
  await page.evaluate(() => {
    window.showSaveFilePicker = async ({ suggestedName }) => ({
      name: suggestedName,
      createWritable: async () => ({
        write: async (text) => (window.written = text),
        close: async () => (window.savedAs = suggestedName),
      }),
    });
  });
  await actions.click();
  await menu("Save as…").click();
  await page.waitForFunction(() => window.savedAs === "renamed.ts");
  assert.equal(await page.evaluate(() => window.written), "const answer = 42;");
  await tab(/renamed.ts.*Unsaved/).waitFor();
  page.once("dialog", (dialog) => dialog.dismiss());
  await tab(/renamed.ts/).click({ button: "middle" });
  await tab(/renamed.ts/).waitFor();
  await page.evaluate(() => window.monaco.editor.getEditors()[0].focus());
  await page.keyboard.press("Control+s");
  await tab(/renamed.ts.*Unsaved/).waitFor({ state: "hidden" });
  await tab(/renamed.ts/).press("Shift+F10");
  await menu("Copy file path").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "src/renamed.ts");
  await tab(/renamed.ts/).click({ button: "right" });
  await menu("Pin tab").click();
  assert.match(await page.getByRole("tab").first().innerText(), /renamed.ts/);
  await tab(/renamed.ts/).click({ button: "right" });
  await menu("Unpin tab").click();
  await tab(/renamed.ts/).dragTo(tab(/notes.md/));
  const order = await page.getByRole("tab").allInnerTexts();
  assert.equal(order.indexOf("renamed.ts") + 1, order.indexOf("notes.md"));
  await tab(/renamed.ts/).click({ button: "middle" });
  await button("Reopen closed tab").click();
  assert.equal(await value(), "const answer = 42;");
  await page.getByRole("navigation").getByLabel("Actions for src/renamed.ts").click();
  page.once("dialog", (dialog) => dialog.accept());
  await menu("Delete from workspace").click();
  await page.getByText(/Trash \(1\)/).click();
  await button("Restore src/renamed.ts").click();
  assert.equal(await value(), "const answer = 42;");
  assert.equal(sent, 0);
  console.log("Rename, dirty guard, pin, keyboard menu, copy, reorder, reopen and trash passed");
  await page
    .locator(".monaco-editor")
    .first()
    .evaluate((el) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(["drop"], "drop.js"));
      el.dispatchEvent(new DragEvent("drop", { dataTransfer, bubbles: true, cancelable: true }));
    });
  await tab(/drop.js/).waitFor();
  await page.reload();
  await page.locator(".monaco-editor").first().waitFor({ timeout: 45000 });
  assert.equal(await value(), "drop");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("File explorer").click();
  await search.fill("renamed.ts");
  await page.getByText("src/renamed.ts", { exact: true }).waitFor();
  await page.screenshot({ path: "screenshots/workspace-mobile.png" });
  await page.getByText("src/renamed.ts", { exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(await value(), "const answer = 42;");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log("Drop, reload and mobile explorer passed");
} finally {
  await browser.close();
  await rm(root, { recursive: true, force: true });
}
