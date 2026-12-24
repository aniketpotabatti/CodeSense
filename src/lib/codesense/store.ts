import {reconcile,type Reviews} from "./findings";
import { openProjects, recentProjects, readProject, writeProject, type Project, type Recent } from "./workspace-db";
import { draftFor, prepare, initialFiles, persistent, historyCount, type Draft } from "./privacy";
import { decryptKey } from "./crypto";
import { isOpen } from "./workspace";
import { matches, saveCheckpoint, configureCheckpoints } from "./editing.ts";
import { toast } from "sonner";
import {
  DEFAULT_SETTINGS,
  type CodesenseRequest,
  type FileTab,
  type ParsedReview,
  type ParsedTest,
  type Settings,
  type StreamStatus,
  type StreamingMetrics,
} from "./types";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import { streamCodesense, fetchAiHealth, CodesenseApiError } from "./stream.ts";
import { parseReview } from "./parse-review.ts";
import { parseTest } from "./parse-test.ts";
import { extractSnippet, stripCompletionFences } from "./snippet.ts";
import { analyze, LARGE_FILE, MAX_FILE } from "./analysis";
import { collectFunctionStarts, type ComplexityReport } from "./complexity.ts";
import {
  isHistoryAvailable,
  getHistoryEntries,
  saveHistoryEntry,
  deleteHistoryEntry,
  clearHistoryEntries,
  type HistoryEntry,
} from "./history.ts";
import { cloneSamples } from "./samples.ts";
import type { editor as MonacoEditor } from "monaco-editor";

export type Insight = {
  source?: FileTab;
  input?: CodesenseRequest;
  scope?: string;
  retryAt?: number;
  stopped?: boolean;
  text: string;
  status: StreamStatus;
  error: string | null;
  review: ParsedReview | null;
  test: ParsedTest | null;
};

type Store = {
  reviews: Reviews;
  focusedFinding?: string;
  ask?: { question?:string; debug?: string; insight?: string; source?: FileTab };
  preview?: { draft: Draft; resolve: (input?: CodesenseRequest) => void };
  project: Recent;
  recent: Recent[];
  loadProject: (project: Project, recent: Recent[]) => void;
  files: FileTab[];
  activeFileId: string;
  cursor: { line: number; col: number };
  selection: string;
  editor: MonacoEditor.IStandaloneCodeEditor | null;
  settings: Settings;
  panelTab: "explain" | "review" | "suggest" | "test" | "complexity";
  coachDismissed: boolean;
  hasTyped: boolean;
  feedback: Record<string, "up" | "down">;
  rateFeedback: (key: string, kind: "up" | "down") => void;
  online: boolean;
  setOnline: (online: boolean) => void;
  aiAvailable: boolean | null;
  model: string;
  provider: string;
  remaining: number | null;
  explain: Insight;
  review: Insight;
  suggest: Insight;
  test: Insight;
  complexity: ComplexityReport | null;
  complexityStatus: StreamStatus;
  complexityError: string | null;
  suggestPreview: string;
  previewSource?: FileTab;
  streaming: StreamingMetrics;
  updateWorkspace: (files: FileTab[], active?: string) => void;
  saveDraft: () => void;
  setActiveFile: (id: string) => void;
  setFileContent: (id: string, content: string) => void;
  setLanguage: (language: string) => void;
  setCursor: (line: number, col: number) => void;
  setSelection: (text: string) => void;
  setEditor: (editor: MonacoEditor.IStandaloneCodeEditor | null) => void;
  patchSettings: (patch: Partial<Settings>) => void;
  setPanelTab: (tab: "explain" | "review" | "suggest" | "test" | "complexity") => void;
  dismissCoach: () => void;
  markTyped: () => void;
  resetFiles: () => void;
  probeHealth: (keyOverride?: string) => Promise<void>;
  cancelRequest: (tool: Tool) => void;
  retryRequest: (tool: Tool) => Promise<void>;
  runExplain: (source?: "select" | "manual") => Promise<void>;
  runReview: (source?: "save" | "manual") => Promise<void>;
  runTest: (source?: "save" | "manual") => Promise<void>;
  runSuggestTab: () => Promise<void>;
  runComplexity: () => Promise<void>;
  runSuggest: (signal: AbortSignal) => Promise<string>;
  applyEdit: (source: FileTab, content: string, label: string) => boolean;
  applySuggest: (text: string, preview?: boolean) => void;
  history: HistoryEntry[];
  historyLoaded: boolean;
  loadHistory: () => Promise<void>;
  addHistoryEntry: (entry: Omit<HistoryEntry, "id" | "timestamp">) => void;
  removeHistoryEntry: (id: string) => void;
  clearHistory: () => void;
  clearInsight: () => void;
};

const emptyInsight = (): Insight => ({
  text: "",
  status: "idle",
  error: null,
  review: null,
  test: null,
});

export type Tool = "explain" | "review" | "test" | "suggest";
type Results = Pick<Store, Tool | "previewSource" | "suggestPreview" | "streaming">;
const background = new Map<string, Results>();
let profileJob: AbortController | undefined;
let storageFailed = false;
let initialized = false;
let database: IDBDatabase | undefined;
let pendingWrite = Promise.resolve(true);
const requests = new Map<string, AbortController>();

// A tab switch changes the destination of subsequent deltas, never their owner.
function requestFor(file: FileTab, tool: Tool, get: () => Store, set: (patch: Partial<Store>) => void) {
  const key = file.id + ":" + tool;
  requests.get(key)?.abort();
  const controller = new AbortController();
  requests.set(key, controller);
  function update(patch: Partial<Store>) {
    if (controller.signal.aborted) return;
    const insight = patch[tool];
    if (insight) patch[tool] = { ...insight, source: file };
    if (get().activeFileId === file.id) set(patch);
    else {
      const cached = background.get(file.id);
      if (!cached) return;
      if (insight) cached[tool] = patch[tool]!;
      if (patch.streaming) cached.streaming = patch.streaming;
    }
  }
  return { controller, update };
}

function activeFile(state: Pick<Store, "files" | "activeFileId">): FileTab {
  return state.files.find((file) => file.id === state.activeFileId) ?? state.files[0]!;
}


function errorMessage(err: unknown): string {
  if (err instanceof CodesenseApiError) {
    const codeLabel = err.code === err.message ? "" : `[${err.code}] `;
    return codeLabel + err.message;
  }
  if (err instanceof DOMException && err.name === "AbortError") return "";
  if (err instanceof Error) return err.message;
  return "Something went wrong.";
}

function describeScope(state: Store, tool: Tool, file: FileTab) {
  if (tool === "review" || tool === "test") return "Whole file";
  const selection = tool === "explain" && state.selection.trim() ? state.editor?.getSelection() : null;
  const line = selection?.startLineNumber ?? state.cursor.line;
  const end = selection?.endLineNumber ?? line;
  const lines = line === end ? "L" + line : "L" + line + "–" + end;
  const symbol = collectFunctionStarts(file.content.split("\n").slice(0, line), file.language).at(-1);
  return symbol ? symbol.name + " / " + lines : lines;
}

async function runTool(
  get: () => Store, set: (patch: Partial<Store>) => void,
  tool: Tool, automatic = false, retry?: Insight,
) {
  const state = get();
  const file = activeFile(state);
  if (automatic && file.local) return;
  if (!state.online || file.content.length > MAX_FILE || (automatic && file.content.length > LARGE_FILE)) {
    if (!automatic) toast.info(state.online ? "File too large for analysis." : "Offline. Profile is available locally.");
    return;
  }
  const previous = state[tool];
  if (retry && !matches(retry.source, file)) return;
  if (previous.retryAt && previous.retryAt > Date.now()) {
    if (!automatic) set({ panelTab: tool });
    return;
  }
  const excerpt = extractSnippet(file.content, state.cursor.line);
  const snippet = tool === "review" || tool === "test" ? file.content
    : tool === "explain" && state.selection.trim() ? state.selection
    : excerpt.snippet;
  const start = tool === "review" || tool === "test" ? 1
    : tool === "explain" && state.selection.trim() ? state.editor?.getSelection()?.startLineNumber ?? 1
    : excerpt.startLine;
  const draft = draftFor(state.files, file, {
    mode: tool, snippet, language: file.language,
    cursorLine: Math.max(1, state.cursor.line - start + 1), cursorCol: state.cursor.col,
  }, state.settings, start, automatic);
  if (!draft) {
    if (!automatic) toast.info("This file is excluded from AI requests.");
    return;
  }
  const prepared = prepare(draft, initialFiles(draft), false);
  if (automatic && (prepared.detected || state.preview)) return;
  let input = prepared.body as CodesenseRequest;
  if (!automatic && (prepared.detected || state.settings.previewRequests || state.settings.shared ||
      file.local || state.provider !== "demo" || state.settings.apiKey || state.aiAvailable === null)) {
    state.preview?.resolve();
    const approved = await new Promise<CodesenseRequest | undefined>(resolve => set({
      preview: { draft, resolve: value => { set({preview: undefined}); resolve(value); } }
    }));
    if (!approved) return;
    if (state.files !== get().files || state.settings !== get().settings || file.id !== get().activeFileId || state.provider !== get().provider || state.model !== get().model) {
      toast.info("Source or settings changed. Review the request again.");
      return;
    }
    input = approved;
  }
  if (automatic && previous.status === "streaming" && matches(previous.source, file)
    && previous.input?.snippet === input.snippet &&
    (tool !== "explain" || previous.input.cursorLine === input.cursorLine)) return;

  const { controller, update } = requestFor(file, tool, get, set);
  const initial = { ...emptyInsight(), input, scope: describeScope(state, tool, file) + (prepared.truncated ? " · Truncated" : "") };
  if (!input.snippet.trim() || state.aiAvailable === false) {
    update({ panelTab: tool, [tool]: { ...initial, status: "error",
      error: !input.snippet.trim() ? "Add code to this file before requesting analysis." : "AI unavailable." } });
    return;
  }
  const startTime = performance.now();
  let ttftMs: number | null = null;
  let outputTokens = 0;
  let raw = "";
  function result(status: StreamStatus): Insight {
    return {
      ...initial, status, text: tool === "suggest" ? stripCompletionFences(raw) : raw,
      review: tool === "review" ? parseReview(raw) : null,
      test: tool === "test" ? parseTest(raw) : null,
    };
  }
  update({
    panelTab: tool, [tool]: result("streaming"),
    streaming: { startTime, ttftMs, outputTokens, tps: null, estimatedCostUsd: null },
  });
  try {
    const keyValue = await decryptKey(state.settings.apiKey);
    const { remaining } = await streamCodesense(input, controller.signal, delta => {
      raw += delta;
      const elapsed = performance.now() - startTime;
      ttftMs ??= Math.round(elapsed);
      outputTokens += Math.max(1, Math.ceil(delta.length / 4));
      update({
        [tool]: result("streaming"),
        streaming: {
          startTime, ttftMs, outputTokens,
          tps: elapsed > 0 ? Math.round(outputTokens * 10000 / elapsed) / 10 : null,
          estimatedCostUsd: Math.round(outputTokens * 1.5) / 1000000,
        },
      });
    }, keyValue ?? "", state.provider + "/" + state.model);
    if (controller.signal.aborted) return;
    const done = result("done");
    if (!done.text.trim()) throw new Error("Empty response. Retry or adjust the selected code.");
    if (tool==="review" && done.review) {
      const risks=done.review.risks.map(risk => {
        if (!risk.fix || input.snippet.includes(risk.fix.original)) return risk;
        return {...risk,fix:undefined};
      });
      const previous=get().reviews[file.id];
      const pending={...reconcile(file,risks,[],previous),scanning:true,absent:0};
      set({reviews:{...get().reviews,[file.id]:pending}});
      void analyze(file,"audit",controller.signal).catch(()=>null).then(local=>{
        const reviews=get().reviews;
        if(reviews[file.id]!==pending)return;
        const completed = reconcile(file, risks, local, previous);
        // Preserve focus and DOM identity while adding the local scan results.
        completed.findings = [...pending.findings, ...completed.findings.slice(risks.length)];
        set({ reviews: { ...reviews, [file.id]: completed } });
      });
    }
    update({ remaining, [tool]: done });
    if (!automatic) void get().addHistoryEntry({
      mode: tool, language: file.language, fileId: file.id, fileName: file.name,
      snippet: input.snippet, text: done.text, review: done.review,
    });
  } catch (err) {
    if (controller.signal.aborted) return;
    const api = err instanceof CodesenseApiError ? err : null;
    const limited = api?.code === "RATE_LIMITED";
    const error = limited ? "Rate limit reached. Wait before retrying."
      : api?.code === "PROVIDER_TIMEOUT" || (err instanceof Error && err.name === "TimeoutError")
        ? "Request timed out. Retry or select a smaller section."
        : errorMessage(err) || "Request interrupted.";
    update({
      ...(limited ? { remaining: 0 } : {}),
      [tool]: { ...result("error"), error,
        retryAt: limited && api.retryAfter ? Date.now() + api.retryAfter : undefined },
    });
  } finally {
    const key = file.id + ":" + tool;
    if (requests.get(key) === controller) requests.delete(key);
  }
}

export const useCodesense = create<Store>()(
  persist(
    (set, get) => ({
      project: { id: "default", name: "My workspace" },
      recent: [],
      reviews: {},
      files: cloneSamples(),
      activeFileId: "retry",
      cursor: { line: 1, col: 1 },
      selection: "",
      editor: null,
      settings: DEFAULT_SETTINGS,
      panelTab: "explain",
      coachDismissed: false,
      feedback: {},
      hasTyped: false,
      online: true,
      setOnline: online => {
        set({ online });
        if (online) void get().probeHealth();
      },
      aiAvailable: null,
      model: "Demo",
      provider: "demo",
      remaining: null,
      explain: emptyInsight(),
      review: emptyInsight(),
      suggest: emptyInsight(),
      test: emptyInsight(),
      complexity: null,
      complexityStatus: "idle",
      complexityError: null,
      suggestPreview: "",
      streaming: {
        ttftMs: null,
        tps: null,
        outputTokens: 0,
        startTime: null,
        estimatedCostUsd: null,
      },
      history: [],
      historyLoaded: false,

      updateWorkspace: (files, active = get().activeFileId) => {
        const target = files.find(f => f.id === active && isOpen(f));
        if (!target) return;
        const current = activeFile(get());
        if (current.id === active && current.language !== target.language) {
          profileJob?.abort();
          set({ complexity: null, complexityStatus: "idle", complexityError: null });
        }
        // Keep the current model available until its per-file results have been parked.
        set({ files });
        get().setActiveFile(active);
        for (const file of files) {
          if (!file.deleted) continue;
          background.delete(file.id);
          for (const tool of ["review", "explain", "test", "suggest"]) {
            requests.get(file.id + ":" + tool)?.abort();
          }
        }
      },
      saveDraft: async () => {
        if (!persistent(get().settings)) return toast.info("Session only. Download your file to keep it.");
        const file = activeFile(get());
        if (file.savedContent === undefined) return;
        set(state => ({ files: state.files.map(f => f.id === file.id ? { ...f, savedContent: undefined } : f) }));
        const saved = activeFile(get());
        if ((await pendingWrite) && (!storageFailed || database)) toast.success("Saved in this browser");
        else if (get().files.includes(saved)) set(state => ({ files: state.files.map(f => f === saved ? file : f) }));
      },
      setActiveFile: (id) => {
        const { activeFileId, explain, review, suggest, test, suggestPreview, previewSource, streaming, files } = get();
        if (activeFileId === id || !files.some(f => f.id === id)) return;
        profileJob?.abort();
        background.set(activeFileId, { explain, review, suggest, test, suggestPreview, previewSource, streaming });
        const next = background.get(id);
        background.delete(id);
        set({
          activeFileId: id, selection: "", hasTyped: false, cursor: { line: 1, col: 1 },
          complexity: null, complexityStatus: "idle", complexityError: null,
          ...(next ?? {
            explain: emptyInsight(), review: emptyInsight(), suggest: emptyInsight(), test: emptyInsight(),
            previewSource: undefined, suggestPreview: "", streaming: { ttftMs: null, tps: null, outputTokens: 0, startTime: null, estimatedCostUsd: null },
          }),
        });
      },
      setFileContent: (id, content) => {
        profileJob?.abort();
        set((state) => ({
          files: state.files.map((file) =>
            file.id === id ? {
              ...file, content,
              savedContent: content === (file.savedContent ?? file.content) ? undefined : file.savedContent ?? file.content,
            } : file,
          ),
          // The profile is tied to the file's content; clear it on edit so it
          // isn't mistaken for a fresh measurement.
          complexity: null,
          complexityStatus: "idle",
          complexityError: null,
        }));
      },
      setLanguage: (language) => {
        profileJob?.abort();
        set((state) => ({
          complexity: null, complexityStatus: "idle", complexityError: null,
          files: state.files.map((file) =>
            file.id === state.activeFileId ? { ...file, language } : file,
          ),
        }));
      },
      setCursor: (line, col) => set({ cursor: { line, col } }),
      setEditor: (editor) => set({ editor }),
      setSelection: (text) => set({ selection: text }),
      patchSettings: (patch) => {
        const settings = {...get().settings, ...patch};
        configureStorage(settings);
        set({ settings });
        if ("apiKey" in patch) void get().probeHealth();
        if ("historyLimit" in patch || "responseHistory" in patch) void get().loadHistory();
      },
      setPanelTab: (tab) => set({ panelTab: tab }),
      clearInsight: () => {
        const tab = get().panelTab;
        if (tab === "complexity") {
          profileJob?.abort();
          set({ complexity: null, complexityStatus: "idle", complexityError: null });
        } else if (get()[tab].status !== "streaming") {
          if (tab === "review") {
            const reviews = { ...get().reviews };
            delete reviews[get().activeFileId];
            set({ reviews, focusedFinding: undefined });
          }
          set({ [tab]: emptyInsight(), ...(tab === "suggest" ? { suggestPreview: "" } : {}) });
        }
      },
      dismissCoach: () => set({ coachDismissed: true }),
      rateFeedback: (key, kind) =>
        set((state) => ({ feedback: { ...state.feedback, [key]: kind } })),
      markTyped: () => {
        if (!get().hasTyped) set({ hasTyped: true });
      },
      resetFiles: () => {
        const { project, files, recent } = get();
        get().loadProject({ ...project, files: [...cloneSamples(), ...files.filter(f => f.local)], activeFileId: "retry" }, recent);
      },
      loadProject: ({id, name, files, activeFileId}, recent) => {
        profileJob?.abort();
        requests.forEach(c => c.abort());
        requests.clear();
        background.clear();
        set({
          suggest: emptyInsight(),
          complexity: null, complexityStatus: "idle", complexityError: null,
          reviews: {}, focusedFinding: undefined, ask: undefined, project: { id, name }, recent, files, activeFileId,
          selection: "", previewSource: undefined, cursor: { line: 1, col: 1 },
          streaming: useCodesense.getInitialState().streaming,
          explain: emptyInsight(),
          review: emptyInsight(),
          test: emptyInsight(),
          suggestPreview: "",
          hasTyped: false,
        });
      },

      probeHealth: async () => {
        if (!get().online) return;
        const cipher = get().settings.apiKey;
        const health = await fetchAiHealth(await decryptKey(cipher) ?? "");
        if (cipher === get().settings.apiKey)
          set({ aiAvailable: health.available, model: health.model, provider: health.provider ?? "demo" });
      },

      cancelRequest: tool => {
        const state = get();
        if (state[tool].status !== "streaming") return;
        requests.get(state.activeFileId + ":" + tool)?.abort();
        set({ [tool]: { ...state[tool], status: "error", stopped: true, error: "Request cancelled." } });
      },
      retryRequest: tool => runTool(get, set, tool, false, get()[tool]),
      runExplain: async source => {
        if (source === "select" && !get().settings.explainOnSelect) return;
        await runTool(get, set, "explain", source === "select");
      },
      runReview: async source => {
        if (source === "save" && !get().settings.reviewOnSave) return;
        await runTool(get, set, "review", source === "save");
      },
      runTest: async source => {
        if (source === "save" && !get().settings.testOnSave) return;
        await runTool(get, set, "test", source === "save");
      },

      runComplexity: async () => {
        const file = activeFile(get());
        profileJob?.abort();
        const job = new AbortController();
        profileJob = job;
        set({ panelTab: "complexity", complexity: null, complexityStatus: "streaming", complexityError: null });
        try {
          const report = await analyze(file, "profile", job.signal);
          if (!job.signal.aborted) set({ complexity: report, complexityStatus: "done" });
        } catch (err) {
          if (!job.signal.aborted) set({ complexityStatus: "error", complexityError: errorMessage(err) });
        } finally {
          if (profileJob === job) profileJob = undefined;
        }
      },

      runSuggestTab: () => runTool(get, set, "suggest"),

      runSuggest: async (signal) => {
        const state = get();
        if (activeFile(state).local || !state.online || activeFile(state).content.length > LARGE_FILE || !state.settings.suggestOnIdle) return "";
        if (state.aiAvailable === false) return "";
        const file = activeFile(state);
        const { snippet, startLine } = extractSnippet(file.content, state.cursor.line);
        if (!snippet.trim() || state.preview) return "";
        const draft = draftFor(state.files, file, {
          mode: "suggest", language: file.language, snippet,
          cursorLine: state.cursor.line - startLine + 1, cursorCol: state.cursor.col,
        }, state.settings, startLine, true);
        if (!draft) return "";
        const prepared = prepare(draft, new Set(), false);
        if (prepared.detected) return "";
        let text = "";
        try {
          const { remaining } = await streamCodesense(
            prepared.body,
            signal,
            (delta) => {
              text += delta;
            },
            await decryptKey(state.settings.apiKey) ?? "",
            state.provider + "/" + state.model,
          );
          const cleaned = stripCompletionFences(text);
          if (signal.aborted || !matches(file, activeFile(get()))) return "";
          set({ remaining, suggestPreview: cleaned, previewSource: file });
          return cleaned;
        } catch {
          return "";
        }
      },

      applyEdit: (source, content, label) => {
        const state = get();
        const editor = state.editor;
        const model = editor?.getModel();
        if (!editor || !model || !matches(source, activeFile(state)) ||
            model.uri.path !== "/" + source.id || model.getValue() !== source.content) {
          toast.error("Source changed. Refresh the comparison before applying.");
          return false;
        }
        if (content.length > MAX_FILE) {
          toast.error("Edit exceeds the one million character limit.");
          return false;
        }
        if (content === source.content) return false;
        try {
          saveCheckpoint(source, label);
        } catch {
          toast.error("Could not save a checkpoint. No changes applied.");
          return false;
        }
        editor.pushUndoStop();
        const applied = editor.executeEdits("codesense", [{ range: model.getFullModelRange(), text: content }]);
        editor.pushUndoStop();
        editor.focus();
        if (applied) {
          const version = model.getAlternativeVersionId();
          toast.success(label === "Before restore" ? "Version restored" : "Edit applied", {
            action: {
              label: "Undo",
              onClick: () => {
                if (get().editor !== editor || editor.getModel() !== model ||
                    model.getAlternativeVersionId() !== version || !model.canUndo()) {
                  toast.info("The editor changed. Use File versions to restore the earlier draft.");
                  return;
                }
                editor.trigger("codesense", "undo", null);
                editor.focus();
              },
            },
          });
        }
        return applied;
      },

      applySuggest: (text, preview) => {
        const { editor, suggest, applyEdit, previewSource, suggestPreview } = get();
        const pos = editor?.getPosition();
        const model = editor?.getModel();
        const source = preview ? previewSource : suggest.source;
        if (!pos || !model || !source) return;
        if (preview ? suggestPreview !== text : suggest.status !== "done" || suggest.text !== text) return;
        const offset = model.getOffsetAt(pos);
        applyEdit(source, source.content.slice(0, offset) + text + source.content.slice(offset), "Before suggestion");
      },

      loadHistory: async () => {
        if (!isHistoryAvailable() || !historyCount(get().settings)) {
          set({ history: [], historyLoaded: true });
          return;
        }
        try {
          const entries = await getHistoryEntries();
          const limit = historyCount(get().settings);
          if (!limit) return;
          set({ history: entries.slice(0,limit), historyLoaded: true });
          await Promise.all(entries.slice(limit).map(e => deleteHistoryEntry(e.id)));
        } catch {
          set({ historyLoaded: true });
        }
      },

      addHistoryEntry: (entry) => {
        const limit = historyCount(get().settings);
        if (!limit) return;
        const full: HistoryEntry = {
          ...entry,
          snippet: get().settings.sourceHistory === false ? "" : entry.snippet,
          id: crypto.randomUUID(),
          timestamp: Date.now(),
        };
        if (isHistoryAvailable()) {
          void saveHistoryEntry(full).then(() => get().loadHistory()).catch(() => undefined);
        }
        set((state) => ({
          history: [full, ...state.history].slice(0, limit),
        }));
      },

      removeHistoryEntry: (id: string) => {
        if (isHistoryAvailable()) {
          void deleteHistoryEntry(id).catch(() => undefined);
        }
        set((state) => ({
          history: state.history.filter((entry) => entry.id !== id),
        }));
      },

      clearHistory: () => {
        if (isHistoryAvailable()) {
          void clearHistoryEntries().catch(() => undefined);
        }
        set({ history: [] });
      },
    }),
    {
      name: "codesense-v1",
      storage: createJSONStorage(() => ({
        getItem: key => localStorage.getItem(key),
        removeItem: key => localStorage.removeItem(key),
        setItem(key, value) {
          if (!initialized) return;
          try {
            localStorage.setItem(key, value);
            if (storageFailed) toast.dismiss("draft-storage");
            storageFailed = false;
          } catch {
            storageFailed = true;
            toast.error(database ? "Browser preferences could not be saved." : "Draft not saved. Copy your work before reloading.", {
              id: "draft-storage", duration: Infinity,
            });
          }
        },
      })),
      skipHydration: true,
      partialize: (state) => ({
        ...(database || !persistent(state.settings) ? {} : { files: state.files, activeFileId: state.activeFileId }),
        settings: state.settings.sessionKey || state.settings.shared ? {...state.settings, apiKey: ""} : state.settings,
        coachDismissed: state.coachDismissed,
        feedback: state.settings.shared ? {} : state.feedback,
      }),
    },
  ),
);

export function getActiveFile(state: Store = useCodesense.getState()): FileTab {
  return activeFile(state);
}



function snapshot({project, files, activeFileId}: Store): Project {
  return {...project, files, activeFileId};
}

function failedWrite() {
  toast.error("Workspace not saved. Export a ZIP before reloading or switching.", {
    id: "project-write", duration: Infinity,
  });
  return false;
}

let restoring: Promise<void> | undefined;
export function restoreProjects() {
  return restoring ??= initializeProjects();
}

function configureStorage(settings: Settings) {
  configureCheckpoints(!persistent(settings) || settings.sourceHistory === false ? 0 : Math.min(20,settings.historyLimit ?? 20));
}

async function initializeProjects() {
  await useCodesense.persist.rehydrate();
  const state = useCodesense.getState();
  if (state.settings.apiKey && !await decryptKey(state.settings.apiKey)) state.patchSettings({apiKey:""});
  configureStorage(state.settings);
  if (!persistent(state.settings)) {
    initialized = true;
    return;
  }
  try {
    const db = await openProjects();
    const recent = await recentProjects(db);
    const legacy = JSON.parse(localStorage.getItem("codesense-v1") || "{}").state?.files;
    let project = snapshot(state);
    if (recent.length && !legacy) {
      project = await readProject(db, recent[0].id);
      if (!project?.files?.some(file => file.id === project.activeFileId))
        throw Error("Invalid saved project");
    } else {
      if (recent.length) project = {...project, id: crypto.randomUUID(), name: "Recovered drafts"};
      await writeProject(db, project);
    }
    const projects = await recentProjects(db);
    database = db;
    initialized = true;
    state.loadProject(project, projects);
    useCodesense.subscribe((next, previous) => {
      if (!persistent(next.settings) || !initialized) return;
      if (next.project.id !== previous.project.id) return; // Already committed before switching.
      if (next.files === previous.files && next.activeFileId === previous.activeFileId) return;
      pendingWrite = writeProject(db, snapshot(next)).then(() => {
        toast.dismiss("project-write");
        return true;
      }, failedWrite);
    });
  } catch {
    initialized = true;
    toast.warning("Workspace storage unavailable. Using browser drafts only. Export before reloading.", { duration: Infinity });
  }
}

let switching = false;
export async function switchProject(target: Project | string) {
  const current = useCodesense.getState();
  if (!persistent(current.settings)) {
    if (typeof target !== "string" && confirm("Replace this temporary workspace? Export any files you want to keep first."))
      current.loadProject(target, []);
    return;
  }
  if (!database) return toast.error("Workspace storage unavailable. Reload and try again.");
  if (switching) return;
  switching = true;
  const state = useCodesense.getState();
  try {
    if (!await pendingWrite) await writeProject(database, snapshot(state));
    const project = typeof target === "string" ? await readProject(database, target) : target;
    if (!project?.files?.some(file => file.id === project.activeFileId)) throw Error();
    const recent = await recentProjects(database);
    if (state.files !== useCodesense.getState().files) return toast.info("Files changed. Try again.");
    await writeProject(database, project);
    if (state.files !== useCodesense.getState().files || state.activeFileId !== useCodesense.getState().activeFileId) {
      await writeProject(database, snapshot(useCodesense.getState()));
      return toast.info("Files changed. Try again.");
    }
    pendingWrite = Promise.resolve(true);
    toast.dismiss("project-write");
    state.loadProject(project, [{id: project.id, name: project.name}, ...recent.filter(p => p.id !== project.id)]);
  } catch {
    toast.error("Could not open workspace. Check browser storage and available space.");
  } finally {
    switching = false;
  }
}


export let reloadConfirmed = false;
export function reloadForPrivacy() {
  if (storageFailed && initialized) {
    toast.error("Could not save privacy preferences. Clear browser storage before leaving.");
    return;
  }
  reloadConfirmed = true;
  window.location.reload();
}

export async function clearLocalData() {
  if (!confirm("Erase all CodeSense workspaces, drafts, trash, file versions, AI history, saved keys and settings in this browser? Close other CodeSense tabs first. This cannot be undone.")) return;
  initialized = false;
  requests.forEach(controller => controller.abort());
  try {
    await pendingWrite;
    const db = database ?? await openProjects();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["projects","metadata"],"readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.objectStore("projects").clear();
      tx.objectStore("metadata").put([], "recent");
    });
    await clearHistoryEntries();
    for (const key of Object.keys(localStorage)) {
      if (key === "codesense-v1" || key.startsWith("codesense-versions:") || key.startsWith("codesense-chat:")) localStorage.removeItem(key);
    }
    reloadForPrivacy();
  } catch {
    toast.error("Could not clear all data. Clear this site's storage in your browser before leaving.", {duration:Infinity});
  }
}

