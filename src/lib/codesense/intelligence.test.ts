import { test } from "node:test";
import assert from "node:assert/strict";
import { indexWorkspace, metrics, resolveImport } from "./intelligence.ts";
import { executed, compareRuns, specification } from "./evidence.ts";
import { newFile } from "./workspace.ts";
import { draftFor, initialFiles } from "./privacy.ts";
import { DEFAULT_SETTINGS } from "./types.ts";

test("relative directories, JS paths and aliased type references", () => {
  const types = newFile("src/types/index.ts", "export interface Entry {value:number}");
  const api = newFile("src/api.ts", "export function get(){return 1}");
  const app = newFile(
    "src/app.ts",
    "import type {Entry as Row} from './types';\nimport {get} from './api.js';\nconst item:Row={value:get()}; // get",
  );
  const files = [types, app, api];
  assert.equal(resolveImport(files, app, "../../src/api"), undefined);
  const result = indexWorkspace(files, app.id);
  assert.equal(result.imports[1].target?.id, api.id);
  const row = result.symbols.find((s) => s.name === "Row")!;
  assert.equal(row.definition.id, types.id);
  assert.deepEqual(
    row.references.map((r) => r.line),
    [1, 3],
  );
  assert.equal(indexWorkspace(files, api.id).symbols[0].references.length, 2);
});

test("syntax counts ignore literals and comments, handle nesting and distinguish estimates", () => {
  const f = newFile("test.ts", 'if(a && b){while(c){x()}} // if\nconst s="while";\n');
  const m = metrics(f);
  assert.equal(m.lines, 2);
  assert.equal(m.depth, 2);
  assert.equal(m.complexity, 4);
  assert.equal(metrics(newFile("main.py", "if x: pass")).method, "Heuristic");
  assert.equal(metrics(newFile("a.md", "x\ny\nz\nx\ny\nz")).duplicates, 1);
  assert.equal(metrics(newFile("broken.js", "if(")).complexity, null);
});
test("only compare identical executed test sets", () => {
  const report = (status: string, fullName = "works") =>
    JSON.stringify({ testResults: [{ name: "suite", assertionResults: [{ status, fullName }] }] });
  assert.throws(() => executed(report("pending")));
  assert.throws(() => executed('{"tests":"generated"}'));
  assert.equal(
    compareRuns(executed(report("passed")), executed(report("failed", "another"))),
    null,
  );
  assert.deepEqual(compareRuns(executed(report("failed")), executed(report("passed"))), {
    total: 1,
    before: 0,
    after: 1,
  });
});
test("schema context starts unchecked and stays out of automatic requests", () => {
  const file = { ...newFile("app.js", "fn()"), local: false };
  const spec = { ...newFile("api/openapi.yaml", "openapi: 3"), local: false };
  assert.ok(specification("user.schema.json"));
  const draft = (auto: boolean) =>
    draftFor(
      [file, spec],
      file,
      { mode: "explain", language: "javascript", snippet: "fn()", cursorLine: 1, cursorCol: 1 },
      DEFAULT_SETTINGS,
      1,
      auto,
    )!;
  assert.equal(draft(true).candidates.length, 0);
  assert.equal(draft(false).candidates.length, 1);
  assert.equal(initialFiles(draft(false)).size, 0);
});
