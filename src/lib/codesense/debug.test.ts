import { test } from "node:test";
import assert from "node:assert/strict";
import { boundedReport, locations, nearby, diagnosis } from "./debug.ts";
import { newFile } from "./workspace.ts";
import { buildMessages } from "./prompts.ts";

for (const [label, report, name, expected] of [
  [
    "Python traceback",
    'Traceback\n File "/project/src/app.py", line 2, in run\nKeyError: bad',
    "src/app.py",
    "mapping",
  ],
  [
    "TypeScript diagnostic",
    "src/main.ts(2,3): error TS2322: not assignable to number",
    "src/main.ts",
    "TypeScript",
  ],
  [
    "React error",
    "TypeError: Cannot read properties of undefined\n at Card (http://localhost/src/Card.tsx:2:5)",
    "src/Card.tsx",
    "React",
  ],
  [
    "Failed assertion",
    "AssertionError: Expected: 2\n at C:\\app\\sum.test.js:2:1",
    "sum.test.js",
    "assertion",
  ],
]) {
  test(label, () => {
    const file = newFile(name, "first\nsecond\nthird");
    assert.deepEqual(locations(report, [file]), [{ file, line: 2 }]);
    const answer = diagnosis(report);
    assert.ok(answer.includes(expected));
    for (const part of ["Likely cause", "Minimal correction", "Verify", "Prevent recurrence"])
      assert.ok(answer.includes(part));
    const messages = buildMessages({
      mode: "debug",
      snippet: report,
      language: "plaintext",
      cursorLine: 1,
      cursorCol: 1,
    });
    assert.ok(messages.user.includes(report) && messages.system.includes("verification"));
  });
}
test("ignore ambiguous or invalid links and preserve offsets and report boundaries", () => {
  const a = newFile("a/main.ts", "x\n".repeat(25)),
    b = newFile("b/main.ts", "x");
  assert.deepEqual(locations("main.ts:1\na/main.ts:999", [a, b]), []);
  const item = nearby(a, 15);
  assert.equal(item.offset, 20);
  assert.equal(a.content.slice(item.offset, item.offset + item.content.length), item.content);
  const report = boundedReport("start" + "a".repeat(6000) + "end");
  assert.ok(report.startsWith("start") && report.endsWith("end") && report.length < 3200);
});
