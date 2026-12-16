import type { FileTab } from "./types.ts";

const languages: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  go: "go",
  rs: "rust",
  java: "java",
  json: "json",
  html: "html",
  css: "css",
  sql: "sql",
  md: "markdown",
};

export function languageFor(name: string) {
  const ext = name.split(".").pop()!.toLowerCase();
  return Object.hasOwn(languages, ext) ? languages[ext]! : "plaintext";
}

export function validatePath(name: string, files: FileTab[], except?: string) {
  const parts = name.split("/");
  if (
    !name ||
    name.length > 200 ||
    parts.some(
      (p) =>
        !p ||
        p.trim() !== p ||
        p === "." ||
        p === ".." ||
        /[\\:*?"<>|]/.test(p) ||
        Array.from(p).some((c) => c.charCodeAt(0) < 32),
    )
  ) {
    return "Use a relative path of up to 200 characters, such as src/main.ts.";
  }
  const path = name.toLowerCase();
  if (
    files.some((f) => {
      if (f.id === except || f.deleted) return false;
      const other = f.name.toLowerCase();
      return other === path || other.startsWith(path + "/") || path.startsWith(other + "/");
    })
  )
    return "That path conflicts with another file or folder.";
  return null;
}

export function newFile(name: string, content = ""): FileTab {
  return { id: crypto.randomUUID(), name, language: languageFor(name), content, local: true };
}

export function isOpen(file: FileTab) {
  return !file.closed && !file.deleted;
}

export function contextFor(files: FileTab[], active: string) {
  return files.filter((f) => isOpen(f) && !f.local && f.id !== active && f.content.trim()).slice(0, 5);
}

export function closeFile(files: FileTab[], active: string, id: string, remove: boolean) {
  const updated = files.map((f) =>
    f.id !== id
      ? f
      : {
          ...f,
          pinned: false,
          closed: Date.now(),
          deleted: remove,
        },
  );
  const open = updated.filter(isOpen);
  let next = open.find((f) => f.id === active) ?? open.at(-1);
  if (!next) {
    let n = 1;
    while (validatePath("untitled-" + n + ".txt", updated)) n++;
    next = newFile("untitled-" + n + ".txt");
    updated.push(next);
  }
  return { files: updated, active: next.id };
}

export function moveTab(files: FileTab[], id: string, target: string) {
  const from = files.findIndex((f) => f.id === id);
  const to = files.findIndex((f) => f.id === target);
  if (from < 0 || to < 0 || from === to || !!files[from].pinned !== !!files[to].pinned) return files;
  const result = files.slice();
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

export function searchFiles(files: FileTab[], query: string) {
  const needle = query.trim().toLowerCase();
  const hits: { file: FileTab; line: number; text: string }[] = [];
  if (!needle) return hits;
  for (const file of files) {
    if (file.deleted) continue;
    if (file.name.toLowerCase().includes(needle)) hits.push({ file, line: 0, text: "" });
    if (hits.length >= 100) break;
    const lines = file.content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const offset = lines[i].toLowerCase().indexOf(needle);
      if (offset < 0) continue;
      hits.push({ file, line: i + 1, text: lines[i].slice(Math.max(0, offset - 24), offset + 80) });
      if (hits.length >= 100) return hits;
    }
  }
  return hits;
}

// Keep headroom for settings and checkpoints in the existing localStorage workspace.
export async function readFiles(entries: { name: string; file: File }[], existing: FileTab[]) {
  const added: FileTab[] = [];
  const skipped: string[] = [];
  let remaining = 1_500_000 - existing.reduce((n, f) => n + f.content.length, 0);
  for (const { file, name } of entries) {
    if (
      file.size > 1_000_000 ||
      existing.length + added.length >= 150 ||
      /(^|\/)(node_modules|\.git|\.env[^/]*|dist|build)(\/|$)|\.(pem|key|p12)$/i.test(name) ||
      validatePath(name, [...existing, ...added])
    ) {
      skipped.push(name);
      continue;
    }
    try {
      const text = new TextDecoder("utf-8", { fatal: true })
        .decode(await file.arrayBuffer())
        .replace(/\r\n?/g, "\n");
      if (text.includes("\0") || text.length > remaining) throw Error("Unsupported file");
      added.push(newFile(name, text));
      remaining -= text.length;
    } catch {
      skipped.push(name);
    }
  }
  return { added, skipped };
}
