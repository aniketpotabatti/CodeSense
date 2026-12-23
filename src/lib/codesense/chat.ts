import { exclusions, historyCount } from "./privacy.ts";
import type { ContextFile, FileTab, Settings } from "./types.ts";

export type Turn = { question: string; answer: string; sources: string[]; debug?: boolean; incomplete?: boolean };
export type Thread = { id: string; turns: Turn[] };
export type Attachment = { file: FileTab; name: string; content: string; offset: number };

export function attachments(
  files: FileTab[],
  question: string,
  ids: string[],
  selection?: Attachment,
) {
  const blocked = exclusions(files);
  const chosen = new Set(ids);
  for (const match of question.matchAll(/(?:^|\s)@(?:"([^"]+)"|([^\s,;!?]+))/g)) {
    const name = match[1] ?? match[2].replace(/\.$/, "");
    const file = files.find((f) => !f.deleted && f.name === name);
    if (!file)
      throw Error("Unknown @file. Choose a workspace path or quote paths containing spaces.");
    chosen.add(file.id);
  }
  const result: Attachment[] = [];
  if (selection) {
    if (blocked(selection.file) || !files.includes(selection.file))
      throw Error("Selection changed or excluded.");
    result.push(selection);
  }
  for (const id of chosen) {
    const file = files.find((f) => f.id === id && !f.deleted);
    if (!file || blocked(file)) throw Error("Remove unavailable or excluded attachments.");
    result.push({ file, name: file.name, content: file.content, offset: 0 });
  }
  if (result.length > 5) throw Error("Choose at most five attachments.");
  return result;
}

export function conversation(turns: Turn[], question: string, insight = "") {
  const current = "Latest question\n" + question;
  if (current.length > 3200) throw Error("Shorten your question to fit the request.");
  const history =
    turns
      .filter((t) => !t.incomplete)
      .map((t) => "User\n" + t.question + "\nAssistant\n" + t.answer + "\n\n")
      .join("") + (insight ? "Prior insight\n" + insight + "\n\n" : "");
  const room = 3200 - current.length;
  return {
    snippet: history.slice(Math.max(0, history.length - room)) + current,
    trimmed: history.length > room,
  };
}

export function proposal(answer: string, sent: ContextFile[], attached: Attachment[]) {
  const match = /\x60{3}codesense-edit\s*([\s\S]*?)\x60{3}/.exec(answer);
  if (!match) return;
  try {
    const { file, original, replacement } = JSON.parse(match[1]);
    const source = attached.find((a) => a.name === file);
    const text = sent.find((a) => a.name === file)?.content;
    if (
      !source ||
      !text ||
      !source.content.startsWith(text) ||
      typeof original !== "string" ||
      !original ||
      typeof replacement !== "string" ||
      !text.includes(original)
    )
      return;
    const index = source.content.indexOf(original);
    if (index < 0 || source.content.lastIndexOf(original) !== index) return;
    const start = source.offset + index;
    const old = source.file.content;
    if (old.slice(start, start + original.length) !== original) return;
    return {
      file: source.file,
      modified: old.slice(0, start) + replacement + old.slice(start + original.length),
    };
  } catch {
    return;
  }
}

export function retained(threads: Thread[], settings: Settings) {
  let remaining = historyCount(settings);
  if (settings.sourceHistory === false || !remaining) return [];
  const result: Thread[] = [];
  for (const thread of threads) {
    if (!remaining) break;
    const turns = thread.turns.slice(-remaining);
    remaining -= turns.length;
    if (turns.length) result.push({ id: thread.id, turns });
  }
  return result;
}
