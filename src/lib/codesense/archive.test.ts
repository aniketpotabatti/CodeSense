import { test } from "node:test";
import assert from "node:assert/strict";
import { exportZip, importZip } from "./archive.ts";
import { newFile } from "./workspace.ts";

test("ZIP keeps current nested text, excludes trash and saved baselines", async () => {
  const blob = await exportZip([
    { ...newFile("src/π.ts", "edited ✓"), savedContent: "old" },
    { ...newFile("closed.md", ""), closed: -1 },
    { ...newFile("removed.md"), deleted: true },
  ]);
  const { added } = await importZip(new File([blob], "project.zip"));
  assert.deepEqual(
    added.map((f) => [f.name, f.content]),
    [
      ["src/π.ts", "edited ✓"],
      ["closed.md", ""],
    ],
  );
});

test("ZIP rejects traversal, malformed data and expanded files over the limit", async () => {
  const blob = await exportZip([newFile("ok/a.ts", "hello")]);
  const data = new Uint8Array(await blob.arrayBuffer());
  for (let i = 0; i < data.length; i++) {
    if (data[i] === 111 && data[i + 1] === 107 && data[i + 2] === 47) data.set([46, 46], i);
  }
  await assert.rejects(importZip(new File([data], "unsafe.zip")));
  await assert.rejects(importZip(new File(["invalid"], "bad.zip")));
  const large = await exportZip([newFile("large.ts", "a".repeat(1_000_001))]);
  await assert.rejects(importZip(new File([large], "large.zip")));
});
