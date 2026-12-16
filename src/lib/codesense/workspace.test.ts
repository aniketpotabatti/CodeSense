import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closeFile,
  contextFor,
  isOpen,
  moveTab,
  newFile,
  readFiles,
  searchFiles,
  validatePath,
} from "./workspace.ts";

test("paths stay relative and cannot shadow files or folders", () => {
  const files = [newFile("src/main.ts")];
  for (const path of [
    "",
    "../file",
    "a//b",
    "/etc",
    "src",
    "SRC/MAIN.ts",
    "src/main.ts/nested",
    "C:\\x",
  ]) {
    assert.ok(validatePath(path, files));
  }
  assert.equal(validatePath("src/utils/math.py", files), null);
  assert.equal(validatePath("src/main.ts", files, files[0].id), null);
});

test("closing preserves dirty drafts, deletion hides them and the last tab gets a replacement", () => {
  const file = { ...newFile("a.ts", "first\nneedle"), savedContent: "first" };
  const closed = closeFile([file], file.id, file.id, false);
  assert.equal(closed.files.filter(isOpen).length, 1);
  assert.equal(closed.files[0].savedContent, "first");
  assert.equal(searchFiles(closed.files, "NEEDLE")[0].line, 2);
  const removed = closeFile(closed.files, closed.active, file.id, true);
  assert.equal(searchFiles(removed.files, "needle").length, 0);
  assert.equal(removed.files[0].content, file.content);
});

test("reordering keeps pinned tabs separate", () => {
  const files = [newFile("a"), newFile("b"), { ...newFile("c"), pinned: true }];
  assert.equal(moveTab(files, files[0].id, files[1].id)[1], files[0]);
  assert.equal(moveTab(files, files[0].id, files[2].id), files);
});

test("import decodes text, skips unsafe and duplicate inputs and never supplies local files as background", async () => {
  const entries = ["src/run.py", "src/run.py", ".env", ".git/config", "data.bin", "node_modules/x"].map(
    (name) => ({ name, file: new File([name.endsWith("bin") ? "\0" : "a\r\nb"], name) }),
  );
  const { added, skipped } = await readFiles(entries, []);
  assert.equal(skipped.length, 5);
  assert.equal(added[0].language, "python");
  assert.equal(added[0].content, "a\nb");
  assert.deepEqual(contextFor(added, "elsewhere"), []);
});
