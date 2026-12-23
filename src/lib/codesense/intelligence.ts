import { parse } from "@babel/parser";
import type { Node } from "@babel/types";
import { computeComplexity } from "./complexity.ts";
import type { FileTab } from "./types.ts";

export type Source = Pick<FileTab, "id" | "name" | "content" | "language">;
type Place = { id: string; name: string; line: number };
type Binding = { name: string; type: string; definition: Place; references: Place[] };
type Link = { local: string; imported: string; path: string; line: number };
export type Index = {
  symbols: Binding[];
  imports: { path: string; target?: Place }[];
  skipped: string[];
};
const supported = (file: Source) => ["typescript", "javascript"].includes(file.language);
function syntax(file: Source) {
  return parse(file.content, {
    sourceType: "unambiguous",
    plugins: [
      ...(file.language === "typescript" ? ["typescript" as const] : []),
      ...(/\.tsx$|\.jsx?$/i.test(file.name) ? ["jsx" as const] : []),
    ],
  }).program;
}
function walk(
  node: Node,
  visit: (node: Node, parent: Node | undefined, depth: number) => number,
  parent?: Node,
  depth = 0,
) {
  const next = visit(node, parent, depth);
  for (const child of Object.values(node)) {
    for (const value of Array.isArray(child) ? child : [child]) {
      if (
        value &&
        typeof value === "object" &&
        typeof value.type === "string" &&
        !value.type.startsWith("Comment")
      )
        walk(value, visit, node, next);
    }
  }
}

export function resolveImport(files: Source[], file: Source, path: string) {
  if (!path.startsWith("./") && !path.startsWith("../")) return;
  const parts = file.name.split("/").slice(0, -1);
  for (const piece of path.split("/")) {
    if (piece === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (piece && piece !== ".") parts.push(piece);
  }
  const base = parts.join("/");
  const extensions = [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".json"];
  for (const name of [
    base,
    ...extensions.map((ext) => base + ext),
    ...extensions.map((ext) => base + "/index" + ext),
    ...(/\.jsx?$/.test(base)
      ? [".ts", ".tsx", ".d.ts"].map((ext) => base.replace(/\.jsx?$/, ext))
      : []),
  ]) {
    const match = files.find((f) => f.name === name);
    if (match) return match;
  }
}

export function indexWorkspace(files: Source[], active: string): Index {
  const result: Index = { symbols: [], imports: [], skipped: [] };
  const modules = new Map<
    string,
    {
      bindings: Map<string, Binding>;
      exports: Map<string, Binding>;
      links: Link[];
      uses: Map<string, number[]>;
    }
  >();
  function place(f: Source, line: number) {
    return { id: f.id, name: f.name, line };
  }
  for (const f of files.filter(supported)) {
    try {
      const root = syntax(f);
      const bindings = new Map<string, Binding>(),
        exported = new Map<string, Binding>(),
        links: Link[] = [],
        uses = new Map<string, number[]>();
      for (const stmt of root.body) {
        if (stmt.type === "ImportDeclaration") {
          if (stmt.source.value.startsWith("."))
            links.push({
              local: "",
              imported: "",
              path: stmt.source.value,
              line: stmt.loc!.start.line,
            });
          for (const spec of stmt.specifiers) {
            const imported =
              spec.type === "ImportSpecifier"
                ? spec.imported.type === "Identifier"
                  ? spec.imported.name
                  : spec.imported.value
                : spec.type === "ImportDefaultSpecifier"
                  ? "default"
                  : "*";
            links.push({
              local: spec.local.name,
              imported,
              path: stmt.source.value,
              line: spec.loc!.start.line,
            });
          }
          continue;
        }
        const declaration =
          stmt.type === "ExportNamedDeclaration" || stmt.type === "ExportDefaultDeclaration"
            ? stmt.declaration
            : stmt;
        if (!declaration) continue;
        for (const node of declaration.type === "VariableDeclaration"
          ? declaration.declarations
          : [declaration]) {
          if (!("id" in node) || node.id?.type !== "Identifier") continue;
          const name = node.id.name;
          const binding: Binding = {
            name,
            type: node.type.replace(/^TS|Declaration$/g, ""),
            definition: place(f, node.id.loc!.start.line),
            references: [],
          };
          bindings.set(name, binding);
          if (stmt.type === "ExportNamedDeclaration") exported.set(name, binding);
          if (stmt.type === "ExportDefaultDeclaration") exported.set("default", binding);
        }
      }
      for (const stmt of root.body) {
        if (stmt.type === "ExportNamedDeclaration" && !stmt.source)
          for (const spec of stmt.specifiers) {
            if (spec.type !== "ExportSpecifier") continue;
            const b = bindings.get(spec.local.name);
            if (b)
              exported.set(
                spec.exported.type === "Identifier" ? spec.exported.name : spec.exported.value,
                b,
              );
          }
      }
      walk(root, (n, p) => {
        if (
          (n.type === "Identifier" || n.type === "JSXIdentifier") &&
          p &&
          !p.type.startsWith("Import") &&
          !("id" in p && p.id === n) &&
          !("property" in p && p.property === n && !("computed" in p && p.computed)) &&
          !("key" in p && p.key === n)
        ) {
          const lines = uses.get(n.name) ?? [];
          if (lines.at(-1) !== n.loc!.start.line) lines.push(n.loc!.start.line);
          uses.set(n.name, lines);
        }
        return 0;
      });
      modules.set(f.id, { bindings, exports: exported, links, uses });
    } catch {
      result.skipped.push(f.name);
    }
  }
  for (const f of files) {
    const mod = modules.get(f.id);
    if (!mod) continue;
    for (const link of mod.links) {
      const target = resolveImport(files, f, link.path);
      if (!link.local) {
        if (f.id === active)
          result.imports.push({ path: link.path, target: target && place(target, 1) });
        continue;
      }
      const binding = target && modules.get(target.id)?.exports.get(link.imported);
      if (!binding) continue;
      binding.references.push(place(f, link.line));
      mod.bindings.set(link.local, binding);
    }
    for (const [name, binding] of mod.bindings) {
      for (const line of mod.uses.get(name) ?? []) binding.references.push(place(f, line));
      if (f.id === active) result.symbols.push({ ...binding, name });
    }
  }
  return result;
}

export function metrics(file: Source) {
  const lines = file.content.split(/\r?\n/);
  const nonblank = lines.filter((line) => line.trim());
  const seen = new Set<string>();
  let duplicates = 0;
  for (let i = 0; i + 3 <= nonblank.length; i++) {
    const key = nonblank.slice(i, i + 3).join("\n");
    if (seen.has(key)) duplicates++;
    seen.add(key);
  }
  const counts = {
    lines: file.content ? lines.length - Number(lines.at(-1) === "") : 0,
    duplicates,
  };
  if (supported(file)) {
    try {
      let complexity = 1,
        depth = 0;
      walk(syntax(file), (n, _, level) => {
        const control =
          /^(IfStatement|ForStatement|ForInStatement|ForOfStatement|WhileStatement|DoWhileStatement|CatchClause|ConditionalExpression)$/.test(
            n.type,
          );
        if (control || n.type === "LogicalExpression" || (n.type === "SwitchCase" && n.test))
          complexity++;
        const next = level + Number(control || n.type === "SwitchStatement");
        depth = Math.max(depth, next);
        return next;
      });
      return { ...counts, complexity, depth, method: "Syntax tree" };
    } catch {
      return { ...counts, complexity: null, depth: null, method: "Parse failed" };
    }
  }
  if (["go", "rust", "python", "java"].includes(file.language)) {
    const profile = computeComplexity(file.content, file.language);
    return {
      ...counts,
      complexity: profile.cyclomatic,
      depth: profile.maxNestingDepth,
      method: "Heuristic",
    };
  }
  return { ...counts, complexity: null, depth: null, method: "Unsupported" };
}
