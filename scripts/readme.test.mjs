import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { projectRoot } from "./with-app-env.mjs";

test("local README links and images are present in the checkout", () => {
  const root = projectRoot();
  const markdown = readFileSync(join(root, "README.md"), "utf8");
  const missing = new Set();
  for (const [, target] of markdown.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:[a-z]+:|#)/i.test(target)) continue;
    const path = decodeURIComponent(target.split(/[?#]/)[0]);
    if (!statSync(join(root, path), { throwIfNoEntry: false })) missing.add(path);
  }
  assert.deepEqual([...missing], []);
});
