import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectRoot } from "./with-app-env.mjs";

// Pass explicit paths on every OS. Shell glob expansion differs on Windows.
const tests = ["scripts", "src/lib"].flatMap((dir) => {
  const root = join(projectRoot(), dir);
  return readdirSync(root, { recursive: true })
    .filter((file) => /\.test\.(mjs|ts)$/.test(file))
    .map((file) => join(root, file));
});
if (!tests.length) throw new Error("No test files found");

// Template tests must see an empty site, independent of the real share card.
const cwd = mkdtempSync(join(tmpdir(), "codesense-tests-"));
try {
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--test", ...tests], {
    cwd,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  rmdirSync(cwd);
}
