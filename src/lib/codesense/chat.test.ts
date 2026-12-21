import assert from "node:assert/strict";
import { test } from "node:test";
import { attachments, conversation, proposal, retained } from "./chat.ts";
import { newFile } from "./workspace.ts";
import { DEFAULT_SETTINGS } from "./types.ts";

test("Ask resolves references, deduplicates paths and rejects excluded files", () => {
  const f = newFile("src/main test.ts", "text");
  const files = [f, newFile(".codesenseignore", "*.py"), newFile("private.py"), newFile(".env")];
  assert.equal(attachments(files, '@"src/main test.ts"', [f.id]).length, 1);
  for (const ref of ["@private.py", "@.env", "@missing"])
    assert.throws(() => attachments(files, ref, []));
});
test("Ask preserves the latest question and respects history restrictions", () => {
  const turns = [{ question: "q", answer: "x".repeat(5000), sources: [] }];
  const result = conversation(turns, "latest");
  assert.ok(result.trimmed && result.snippet.endsWith("latest") && result.snippet.length === 3200);
  for (const flag of [
    { shared: true },
    { responseHistory: false },
    { sourceHistory: false },
    { persistSource: false },
  ])
    assert.deepEqual(retained([{ id: "1", turns }], { ...DEFAULT_SETTINGS, ...flag }), []);
  assert.equal(
    retained([{ id: "1", turns: [...turns, ...turns] }], {
      ...DEFAULT_SETTINGS,
      historyLimit: 1,
    })[0].turns.length,
    1,
  );
});
test("Ask edits only unique approved source within the selection", () => {
  const file = newFile("a.ts", "a\nfoo\nb");
  const selection = { file, content: "foo", name: "a.ts L2–2", offset: 2 };
  const sent = [{ name: selection.name, content: "foo", language: file.language }];
  const fence = String.fromCharCode(96).repeat(3);
  const answer =
    fence +
    "codesense-edit\n" +
    JSON.stringify({ file: selection.name, original: "foo", replacement: "bar" }) +
    "\n" +
    fence;
  assert.equal(proposal(answer, sent, [selection])?.modified, "a\nbar\nb");
  assert.equal(proposal(answer, [], [selection]), undefined);
  assert.equal(proposal(answer, sent, [{ ...selection, content: "foo foo" }]), undefined);
  assert.equal(proposal(answer, sent, [{ ...selection, offset: 0 }]), undefined);
});
