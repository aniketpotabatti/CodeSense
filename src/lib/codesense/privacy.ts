import { specification } from "./evidence.ts";
import ignore from "ignore";
import { isOpen } from "./workspace.ts";
import { buildMessages, MAX_CONTEXT_CHARS_PER_FILE, providerSnippet } from "./prompts.ts";
import { budgetText, estimateTokens } from "./snippet.ts";
import type { CodesenseRequest, FileTab, Settings } from "./types.ts";

const sensitive =
  /(?:^|\/)(?:\.env[^/]*|\.git|\.ssh|\.aws|\.npmrc|\.netrc|\.pypirc|\.codesenseignore|id_(?:rsa|ed25519)|(?:secrets?|credentials?)(?:\..*)?|[^/]+\.(?:pem|key|p12|pfx|jks))(?:\/|$)/i;
const secrets =
  /-----BEGIN [\w ]*PRIVATE KEY-----[\s\S]*?(?:-----END [\w ]*PRIVATE KEY-----|$)|(?:sk-|xai-|gh[pousr]_|github_pat_|AIza|AKIA)[\w-]{12,}|(?:bearer\s+|(?:api[_-]?key|password|passwd|secret|token)["']?\s*[:=]\s*["']?)[^\s"'\x60,;]{4,}/gi;

export function redact(text: string) {
  return text.replace(secrets, "[REDACTED]");
}

export function exclusions(files: FileTab[]) {
  const rules = files
    .filter((f) => !f.deleted && /(^|\/)\.codesenseignore$/i.test(f.name))
    .map((f) => ({
      base: f.name.slice(0, -".codesenseignore".length),
      matcher: ignore().add(f.content),
    }));
  return (file: FileTab) =>
    file.excludeAI ||
    sensitive.test(file.name) ||
    redact(file.name) !== file.name ||
    rules.some(
      ({ base, matcher }) =>
        file.name.startsWith(base) && matcher.ignores(file.name.slice(base.length)),
    );
}

export type Draft = {
  file: FileTab;
  input: CodesenseRequest;
  candidates: FileTab[];
  limit: number;
  start: number;
};

export function prepare(draft: Draft, included: Set<string>, mask: boolean) {
  const { file, candidates, input, start } = draft;
  let remaining = draft.limit;
  const contextFiles = [];
  const ranges: string[] = [];
  let detected = false;
  let truncated = false;
  const clean = (text: string) => {
    const safe = redact(text);
    if (safe !== text) detected = true;
    return mask ? safe : text;
  };
  function range(name: string, line: number, text: string) {
    ranges.push(name + " · L" + line + "–" + (line + text.split("\n").length - 1));
  }
  const source = clean(input.snippet);
  const snippet = budgetText(source);
  truncated = source !== snippet;
  for (const other of candidates) {
    if (!included.has(other.id)) continue;
    if (!remaining || contextFiles.length === 5) {
      truncated = true;
      continue;
    }
    const full = clean(other.content);
    const content = full.slice(0, Math.min(remaining, MAX_CONTEXT_CHARS_PER_FILE));
    remaining -= content.length;
    truncated ||= full !== content;
    contextFiles.push({ name: other.name, language: other.language, content });
    if ((input.mode === "ask" || input.mode === "debug") && / L\d+–\d+$/.test(other.name))
      ranges.push(other.name);
    else range(other.name, 1, content);
  }
  const body = { ...input, snippet, contextFiles };
  const actual = providerSnippet(body);
  if (actual.replace("⟦CURSOR⟧", "").length < snippet.length) truncated = true;
  if (input.mode !== "ask" && input.mode !== "debug") range(file.name, start, actual);
  const messages = buildMessages({ ...body, snippet: actual });
  return {
    body,
    messages,
    ranges,
    detected,
    truncated,
    tokens: estimateTokens(messages.system + messages.user),
  };
}

export function draftFor(
  files: FileTab[],
  file: FileTab,
  input: CodesenseRequest,
  settings: Settings,
  start: number,
  automatic: boolean,
): Draft | null {
  const excluded = exclusions(files);
  if (excluded(file) || (automatic && (file.local || settings.shared))) return null;
  const candidates = settings.includeContext
    ? files.filter(
        (f) =>
          f.id !== file.id &&
          isOpen(f) &&
          f.content.trim() &&
          (!automatic || (!f.local && !specification(f.name))) &&
          !excluded(f),
      )
    : [];
  return {
    file,
    candidates,
    input,
    start,
    limit: Math.max(0, Math.min(6000, settings.contextLimit ?? 4000)),
  };
}

export function initialFiles(draft: Draft) {
  if (draft.input.mode === "ask" || draft.input.mode === "debug")
    return new Set(draft.candidates.map((f) => f.id));
  return new Set(draft.candidates.filter((f) => !f.local && !specification(f.name)).map((f) => f.id));
}

export function preferences(settings: Settings) {
  const copy = { ...settings, apiKey: undefined };
  return JSON.stringify(copy, null, 2);
}

export function persistent(settings: Settings) {
  return !settings.shared && settings.persistSource !== false;
}
export function historyCount(settings: Settings) {
  return persistent(settings) && settings.responseHistory !== false
    ? (settings.historyLimit ?? 100)
    : 0;
}
