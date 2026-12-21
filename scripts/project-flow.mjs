import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import {
  BlobReader,
  BlobWriter,
  TextReader,
  TextWriter,
  ZipReader,
  ZipWriter,
} from "@zip.js/zip.js";
import { checkedUrl } from "./browser-guard.mjs";

const base = checkedUrl(process.argv[2] || "http://127.0.0.1:8080/");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(60000);
  const explorer = page.getByRole("button", { name: "File explorer", exact: true });
  const recent = page.getByLabel("Recent workspaces");
  const value = (text) =>
    page.waitForFunction(
      (expected) => window.monaco?.editor.getEditors()[0]?.getValue() === expected,
      text,
    );
  await page.goto(new URL("/favicon.svg", base).href);
  await page.evaluate(async () => {
    const file = {
      id: "legacy",
      name: "legacy.ts",
      content: "legacy draft",
      local: true,
      language: "typescript",
      savedContent: "old",
    };
    localStorage.setItem(
      "codesense-v1",
      JSON.stringify({ version: 0, state: { files: [file], activeFileId: file.id } }),
    );
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("codesense-workspaces", 1);
      request.onupgradeneeded = () => {
        const projects = request.result.createObjectStore("projects", { keyPath: "id" });
        projects.put({
          id: "old",
          name: "Older project",
          files: [{ ...file, id: "v1", content: "schema one" }],
          activeFileId: "v1",
        });
      };
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  });
  await page.goto(base);
  await value("legacy draft");
  assert.equal(
    await page.evaluate(() => "files" in JSON.parse(localStorage.getItem("codesense-v1")).state),
    false,
  );
  await explorer.click();
  const original = await recent.inputValue();
  await recent.selectOption("old");
  await value("schema one");
  await explorer.click();
  const zip = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  await zip.add("src/main.ts", new TextReader("hello"));
  await zip.add("notes.md", new TextReader("notes"));
  const buffer = Buffer.from(await (await zip.close()).arrayBuffer());
  await page
    .getByLabel("ZIP archive")
    .setInputFiles({ name: "Example.zip", mimeType: "application/zip", buffer });
  await value("hello");
  await page.locator(".monaco-editor .view-lines").first().click();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("edited ✓");
  await page.getByRole("tab", { name: /main.ts.*Unsaved/ }).waitFor();
  await page.reload();
  await value("edited ✓");
  await explorer.click();
  const imported = await recent.inputValue();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export ZIP" }).click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), "Example.zip");
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(await download.path())])), {
    useWebWorkers: false,
  });
  const entries = await reader.getEntries();
  assert.deepEqual(
    entries.map((e) => e.filename),
    ["src/main.ts", "notes.md"],
  );
  assert.equal(await entries[0].getData(new TextWriter()), "edited ✓");
  await reader.close();
  page.once("dialog", (d) => d.dismiss());
  await recent.selectOption("reset");
  await value("edited ✓");
  page.once("dialog", (d) => d.accept());
  await recent.selectOption("reset");
  await value("");
  await recent.selectOption(original);
  await value("legacy draft");
  await explorer.click();
  await recent.selectOption(imported);
  await value("");
  await page.getByRole("tab", { name: /untitled.ts/ }).waitFor();
  await page.locator(".monaco-editor .view-lines").first().click();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "projects") throw new DOMException("Full", "QuotaExceededError");
      return put.apply(this, args);
    };
    window.monaco.editor.getEditors()[0].focus();
  });
  await page.keyboard.insertText("keep this draft");
  await page.getByRole("tab", { name: /untitled.ts.*Unsaved/ }).waitFor();
  await page.getByText(/Workspace not saved/).waitFor();
  await value("keep this draft");
  await explorer.click();
  await recent.selectOption(original);
  await page.getByText(/Could not open workspace/).waitFor();
  await value("keep this draft");
  assert.deepEqual(errors, []);
  console.log("Migration, upgrade, ZIP round trip, resume, reset and quota checks passed");
} finally {
  await browser.close();
}
