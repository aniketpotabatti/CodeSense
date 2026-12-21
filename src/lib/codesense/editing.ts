import { diffLines } from "diff";
import type { FileTab, ReviewRefactor } from "./types.ts";

export function matches(source: FileTab | undefined, file: FileTab) {
  return source?.id === file.id && source.content === file.content && source.language === file.language;
}

export function replacement(content: string, proposal: ReviewRefactor) {
  const original = proposal?.original;
  if (!proposal || !original?.trim() || !proposal.diff.trim()) return null;
  const index = content.indexOf(original);
  if (index < 0 || content.indexOf(original, index + 1) >= 0) return null;
  return content.slice(0, index) + proposal.diff + content.slice(index + original.length);
}

export type Hunk = { line: number; offset: number; before: string; after: string };

export function changes(original: string, modified: string) {
  const parts = diffLines(original, modified, { timeout: 250 });
  if (!parts) return null;
  let line = 1;
  let offset = 0;
  const hunks: Hunk[] = [];
  let current: Hunk | undefined;
  for (const part of parts) {
    if (!part.added && !part.removed) {
      current = undefined;
    } else {
      if (!current) {
        current = { line, offset, before: "", after: "" };
        hunks.push(current);
      }
      if (part.added) current.after += part.value;
      else current.before += part.value;
    }
    if (!part.added) {
      line += part.count;
      offset += part.value.length;
    }
  }
  return hunks;
}

export function selectedText(original: string, hunks: Hunk[], excluded: Set<number>) {
  let result = "";
  let start = 0;
  for (const [index, hunk] of hunks.entries()) {
    if (excluded.has(index)) continue;
    result += original.slice(start, hunk.offset) + hunk.after;
    start = hunk.offset + hunk.before.length;
  }
  return result + original.slice(start);
}

export type Checkpoint = { content: string; time: number; label: string };

let checkpointLimit = 20;
export function configureCheckpoints(limit: number) {
  checkpointLimit = limit;
}

export function checkpoints(id: string): Checkpoint[] {
  if (!checkpointLimit) return [];
  const items = JSON.parse(localStorage.getItem("codesense-versions:" + id) ?? "[]");
  if (!Array.isArray(items) || !items.every(v => typeof v?.content === "string" &&
      typeof v.time === "number" && typeof v.label === "string")) throw Error("Invalid checkpoints");
  return items.slice(0, checkpointLimit);
}

export function saveCheckpoint(file: FileTab, label: string) {
  if (!checkpointLimit) return [];
  const items = checkpoints(file.id);
  if (items[0]?.content === file.content) return items;
  const next = [{ content: file.content, time: Date.now(), label }, ...items].slice(0, checkpointLimit);
  localStorage.setItem("codesense-versions:" + file.id, JSON.stringify(next));
  return next;
}
