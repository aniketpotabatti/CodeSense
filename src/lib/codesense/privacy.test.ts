import { test } from "node:test";
import assert from "node:assert/strict";
import { draftFor, initialFiles, prepare, preferences, historyCount, redact } from "./privacy.ts";
import { newFile } from "./workspace.ts";
import { DEFAULT_SETTINGS } from "./types.ts";
import { buildMessages, providerSnippet } from "./prompts.ts";

const settings = { ...DEFAULT_SETTINGS, includeContext: true };
const active = { ...newFile("main.ts", "hello"), local: false };
const input = {
  mode: "review" as const,
  language: "typescript",
  snippet: "hello",
  cursorLine: 1,
  cursorCol: 1,
};

for (const automatic of [false, true]) {
  test(
    (automatic ? "automatic" : "manual") +
      " requests enforce exclusions on active and context files",
    () => {
      const banned = [
        newFile(".env.local", "private"),
        newFile("cert.pem", "private"),
        newFile("lib/password.ts", "private"),
        newFile("docs/hidden.md", "private"),
        { ...newFile("other.ts", "private"), excludeAI: true },
        newFile(".codesenseignore", "lib/**\n!lib/ok.ts"),
        newFile("docs/.codesenseignore", "*.md"),
      ].map((f) => ({ ...f, local: false }));
      const files = [
        active,
        ...banned,
        { ...newFile("lib/ok.ts", "visible"), local: false },
        newFile("manual.ts", "manual only"),
      ];
      for (const file of banned)
        assert.equal(draftFor(files, file, input, settings, 1, automatic), null);
      const draft = draftFor(files, active, input, settings, 1, automatic)!;
      const request = prepare(draft, initialFiles(draft), false);
      assert.deepEqual(
        request.body.contextFiles.map((f) => f.name),
        ["lib/ok.ts"],
      );
      assert.ok(!request.messages.user.includes("private"));
      assert.equal(
        draft.candidates.some((f) => f.local),
        !automatic,
      );
    },
  );
}

test("redaction covers source and context before truncation and provider formatting", () => {
  const secret = 'password = "example-private-string"';
  const other = { ...newFile("helper.ts", secret), local: false };
  const draft = draftFor(
    [active, other],
    active,
    { ...input, mode: "suggest", snippet: secret + "x".repeat(4000) },
    { ...settings, contextLimit: 8 },
    1,
    false,
  )!;
  const ids = initialFiles(draft);
  assert.ok(prepare(draft, ids, false).detected);
  const p = prepare(draft, ids, true);
  assert.ok(p.truncated && p.tokens > 0);
  assert.equal(p.body.contextFiles[0].content.length, 8);
  assert.ok(!JSON.stringify(p.body).includes("example-private"));
  assert.deepEqual(p.messages, buildMessages({ ...p.body, snippet: providerSnippet(p.body) }));
  assert.equal(prepare(draft, new Set(), true).body.contextFiles.length, 0);
  assert.equal(redact("sk-12345678901234567890"), "[REDACTED]");
});

test("shared sessions disable automatic requests and history, preferences omit credentials", () => {
  const shared = { ...settings, apiKey: "fake-key", shared: true };
  assert.equal(draftFor([active], active, input, shared, 1, true), null);
  assert.equal(historyCount(shared), 0);
  assert.equal(historyCount({ ...settings, responseHistory: false }), 0);
  assert.equal(historyCount({ ...settings, sourceHistory: false, historyLimit: 5 }), 5);
  assert.equal(JSON.parse(preferences(shared)).apiKey, undefined);
});

test("gateway stops if the previewed destination changes", async (t) => {
  const { handleCodesense } = await import("./provider.ts");
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response());
  const result = await handleCodesense(new Request("https://example.test/api/codesense", {
    method: "POST",
    headers: { "X-CodeSense-Target": "demo/Demo", "X-Codesense-Key": "sk-synthetic" },
    body: JSON.stringify(input),
  }), 10);
  assert.equal(result.status, 409);
  assert.equal(upstream.mock.callCount(), 0);
});

