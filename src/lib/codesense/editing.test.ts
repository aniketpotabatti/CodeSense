import { test } from "node:test";
import assert from "node:assert/strict";
import { changes, matches, replacement, selectedText } from "./editing.ts";
import { parseReview } from "./parse-review.ts";

const file = { id: "one", name: "one.ts", language: "typescript", content: "alpha" };

test("editing, switching files or changing language invalidates a result", () => {
  assert.ok(matches({ ...file }, file));
  for (const patch of [{ content: "beta" }, { id: "two" }, { language: "python" }]) {
    assert.ok(!matches(file, { ...file, ...patch }));
  }
});

test("review replacements preserve surrounding code and literal dollar signs", () => {
  const parsed = parseReview(JSON.stringify({
    summary: "Example", walkthrough: "Details", refactor: { original: "old", diff: "$&" },
  }));
  assert.equal(replacement("first old last", parsed!.refactor), "first $& last");
});

test("unanchored, missing and ambiguous source blocks cannot be applied", () => {
  for (const original of [undefined, "", " ", "absent", "aa"]) {
    assert.equal(replacement("aaa", { original, diff: "new" }), null);
  }
});

test("individual changes retain original offsets across insertions and deletions", () => {
  const source = "a\nb\nc\nd\ne";
  const hunks = changes(source, "start\na\nc\nd\nend")!;
  assert.equal(hunks.length, 3);
  assert.equal(selectedText(source, hunks, new Set([1])), "start\na\nb\nc\nd\nend");
  assert.equal(selectedText(source, hunks, new Set([0, 2])), "a\nc\nd\ne");
});

test("selecting all or none preserves whitespace, blank files and final newlines", () => {
  for (const source of ["", "abc", "\n", "a\r\nb\r\n"]) {
    for (const target of ["", "xyz", "abc\n", "a\r\nc\r\n"]) {
      const hunks = changes(source, target)!;
      assert.equal(selectedText(source, hunks, new Set()), target);
      assert.equal(selectedText(source, hunks, new Set(hunks.keys())), source);
    }
  }
});
