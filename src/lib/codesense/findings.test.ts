import { test } from "node:test";
import assert from "node:assert/strict";
import { newFile } from "./workspace.ts";
import { reconcile, correction, markdown } from "./findings.ts";
import { parseReview } from "./parse-review.ts";

const source = newFile("src/main.ts", "const a=0;\nreturn a;");
const risk = {
  line: 2,
  severity: "high" as const,
  msg: "Check result",
  fix: { original: "return a;", replacement: "return a + 1;" },
};
test("finding corrections require a unique literal match on the reported line", () => {
  assert.equal(correction(source, risk), "const a=0;\nreturn a + 1;");
  assert.equal(correction({ ...source, content: source.content + "\nreturn a;" }, risk), undefined);
  assert.equal(correction(source, { ...risk, line: 1 }), undefined);
  assert.equal(correction(source, { ...risk, line: null }), undefined);
});
test("recheck preserves dismissals, reopens recurring resolved findings and counts missing reports", () => {
  const prior = reconcile(source, [risk, { ...risk, msg: "Gone" }], [risk]);
  prior.findings[0].status = "Resolved";
  prior.findings[2].status = "Dismissed";
  const moved = { ...risk, line: 3 };
  const next = reconcile({ ...source, content: "\n" + source.content }, [moved], [moved], prior);
  assert.equal(next.absent, 1);
  assert.ok(next.findings.every((f) => f.repeated));
  assert.deepEqual(
    next.findings.map((f) => f.status),
    ["Open", "Dismissed"],
  );
  assert.equal(reconcile(source, [risk], null, prior).absent, 1);
});
test("review metadata stays optional and Markdown includes only selected findings", () => {
  const parsed = parseReview(
    JSON.stringify({
      summary: "Test",
      walkthrough: "Test",
      risks: [
        { ...risk, confidence: "high", explanation: "Details", endLine: 99 },
        { ...risk, msg: "Excluded" },
      ],
    }),
  )!;
  const [finding] = reconcile(source, parsed.risks, []).findings;
  assert.equal(finding.confidence, "high");
  assert.equal(finding.endLine, undefined);
  assert.deepEqual(finding.fix, risk.fix);
  const comment = markdown([{ file: source, finding, stale: true }]);
  assert.match(comment, /src\/main.ts:2/);
  assert.match(comment, /unverified/);
  assert.match(comment, /Details/);
  assert.doesNotMatch(comment, /Excluded/);
});
