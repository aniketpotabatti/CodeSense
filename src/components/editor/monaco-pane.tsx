import { configureMonaco } from "./local-monaco";
import Editor, { type OnMount } from "@monaco-editor/react";
import type {
  CancellationToken,
  IPosition,
  editor as MonacoEditorNs,
  languages,
} from "monaco-editor";
import { useCallback, useRef } from "react";
import { getActiveFile, useCodesense } from "@/lib/codesense/store";
import { MAX_FILE, LARGE_FILE } from "@/lib/codesense/analysis";
import { saveCheckpoint } from "@/lib/codesense/editing";
import { toast } from "sonner";
import { EditorSkeleton } from "./editor-skeleton";

type MonacoApi = Parameters<OnMount>[1];

configureMonaco();

let suggestRegistered = false;
let suggestGen = 0;

function defineTheme(monaco: MonacoApi) {
  monaco.editor.defineTheme("codesense-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "5c5e68", fontStyle: "italic" },
      { token: "string", foreground: "b7c9a8" },
      { token: "keyword", foreground: "8fb4c9" },
      { token: "number", foreground: "c4a574" },
      { token: "type", foreground: "7ec8c0" },
    ],
    colors: {
      "editor.background": "#0c0d10",
      "editor.foreground": "#e8e6e3",
      "editorLineNumber.foreground": "#3d3f48",
      "editorLineNumber.activeForeground": "#8b8d97",
      "editor.selectionBackground": "#7ec8c033",
      "editor.inactiveSelectionBackground": "#7ec8c018",
      "editor.lineHighlightBackground": "#14151a",
      "editorCursor.foreground": "#7ec8c0",
      "editorIndentGuide.background1": "#1c1d24",
      "editorWidget.background": "#14151a",
      "editorSuggestWidget.background": "#14151a",
      "editorGutter.background": "#0c0d10",
      focusBorder: "#00000000",
    },
  });
}

function registerSuggestProvider(monaco: MonacoApi) {
  if (suggestRegistered) return;
  suggestRegistered = true;
  monaco.editor.registerCommand("codesense.recordCompletion", (_accessor, file) => {
    try {
      saveCheckpoint(file, "Before completion");
    } catch {
      toast.error("Checkpoint unavailable. Use Undo to revert the completion.");
    }
  });
  monaco.languages.registerInlineCompletionsProvider(
    { pattern: "**" },
    {
      provideInlineCompletions: async (
        _model: MonacoEditorNs.ITextModel,
        position: IPosition,
        _ctx: languages.InlineCompletionContext,
        token: CancellationToken,
      ) => {
        const state = useCodesense.getState();
        const version = _model.getVersionId();
        if (state.editor?.getModel() !== _model || !state.settings.suggestOnIdle || !state.hasTyped) {
          return { items: [] };
        }
        const gen = ++suggestGen;
        await sleep(state.settings.debounceMs);
        if (token.isCancellationRequested || gen !== suggestGen || version !== _model.getVersionId()) {
          return { items: [] };
        }
        const controller = new AbortController();
        token.onCancellationRequested(() => controller.abort());
        try {
          const insertText = await state.runSuggest(controller.signal);
          if (!insertText || token.isCancellationRequested || version !== _model.getVersionId() ||
              state.editor.getModel() !== _model || gen !== suggestGen) {
            return { items: [] };
          }
          const range = new monaco.Range(
            position.lineNumber,
            position.column,
            position.lineNumber,
            position.column,
          );
          const command = {
            id: "codesense.recordCompletion",
            title: "Save previous draft",
            arguments: [getActiveFile(state)],
          };
          return { items: [{ insertText, range, command }] };
        } catch {
          return { items: [] };
        }
      },
      disposeInlineCompletions: () => {},
    },
  );
}

export function MonacoPane() {
  const file = useCodesense(getActiveFile);
  const setFileContent = useCodesense((s) => s.setFileContent);
  const setCursor = useCodesense((s) => s.setCursor);
  const setSelection = useCodesense((s) => s.setSelection);
  const setEditor = useCodesense((s) => s.setEditor);
  const markTyped = useCodesense((s) => s.markTyped);

  const selectTimer = useRef<number | null>(null);
  const lastSelection = useRef("");

  const handleMount: OnMount = useCallback((editor, monaco) => {
    defineTheme(monaco);
    monaco.editor.setTheme("codesense-dark");
    registerSuggestProvider(monaco);
    setEditor(editor);
    const explainError = editor.addAction({
      id: "codesense.explainError",
      label: "Explain Error",
      contextMenuGroupId: "navigation",
      run: () => {
        const model = editor.getModel();
        const file = getActiveFile();
        if (!model || model.uri.path !== "/" + file.id) return;
        const line = editor.getPosition()?.lineNumber ?? 1;
        const marker = monaco.editor.getModelMarkers({ resource: model.uri })
          .find(m => m.startLineNumber <= line && m.endLineNumber >= line);
        const code = typeof marker?.code === "object" ? marker.code.value : marker?.code;
        const debug = marker ? file.name + ":" + marker.startLineNumber + ":" + marker.startColumn +
          " " + [marker.source, code, marker.message].filter(Boolean).join(" ") : "";
        useCodesense.setState({ ask: { debug, source: marker ? file : undefined } });
      },
    });
    function cancelPending() {
      suggestGen++;
      if (selectTimer.current) window.clearTimeout(selectTimer.current);
      lastSelection.current = "";
    }
    // The model view is replaced on tab changes. The editor container survives.
    const host = editor.getContainerDomNode();
    const warnOversized = () => toast.error("Edit too large. The previous draft has been preserved.");
    function checkPaste(event: ClipboardEvent) {
      const model = editor.getModel();
      const selection = editor.getSelection();
      const text = event.clipboardData?.getData("text/plain");
      if (!model || !selection || !text || editor.getSelections()?.length !== 1) return;
      if (model.getValueLength() - model.getValueLengthInRange(selection) + text.length > MAX_FILE) {
        event.preventDefault();
        event.stopPropagation();
        warnOversized();
      }
    }
    host.addEventListener("paste", checkPaste, true);
    // Keep document positions without replaying transient Monaco highlight jobs.
    const views = new Map<string, { position: IPosition; scrollTop: number; scrollLeft: number }>();
    editor.onWillChangeModel(() => {
      const key = editor.getModel()?.uri.path;
      const position = editor.getPosition();
      if (key && position) views.set(key, {
        position, scrollTop: editor.getScrollTop(), scrollLeft: editor.getScrollLeft(),
      });
    });
    editor.onDidChangeModel(() => {
      cancelPending();
      const view = views.get(editor.getModel()?.uri.path ?? "");
      if (!view) return;
      editor.setPosition(view.position);
      editor.setScrollPosition({ scrollTop: view.scrollTop, scrollLeft: view.scrollLeft }, monaco.editor.ScrollType.Immediate);
    });
    editor.onDidDispose(() => {
      explainError.dispose();
      host.removeEventListener("paste", checkPaste, true);
      cancelPending();
      setEditor(null);
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const state = useCodesense.getState();
      state.saveDraft();
      void state.runReview("save");
      if (state.settings.testOnSave) void state.runTest("save");
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyE, () => {
      void useCodesense.getState().runExplain("manual");
    });

    editor.onDidChangeCursorPosition((event) => {
      setCursor(event.position.lineNumber, event.position.column);
    });

    editor.onDidChangeCursorSelection((event) => {
      const model = editor.getModel();
      if (!model) return;
      const text = model.getValueInRange(event.selection);
      setSelection(text);
      if (selectTimer.current) window.clearTimeout(selectTimer.current);
      const trimmed = text.trim();
      if (trimmed.length < 8 || trimmed === lastSelection.current) return;
      const { settings, explain } = useCodesense.getState();
      const wait = settings.debounceMs;
      selectTimer.current = window.setTimeout(() => {
        // A manual explanation (even one already cancelled) supersedes this pending selection.
        if (useCodesense.getState().explain !== explain) return;
        lastSelection.current = trimmed;
        void useCodesense.getState().runExplain("select");
      }, wait);
    });

    editor.onDidChangeModelContent(() => {
      const model = editor.getModel();
      if (!model) return;
      suggestGen++;
      markTyped();
      const state = useCodesense.getState();
      const id = state.activeFileId;
      if (model.uri.path !== "/" + id) return;
      const current = state.files.find((f) => f.id === id)?.content ?? "";
      if (model.getValueLength() > MAX_FILE) {
        // Let Monaco finish updating its line projections before restoring the draft.
        const version = model.getVersionId();
        queueMicrotask(() => {
          if (model.isDisposed() || model.getVersionId() !== version) return;
          model.setValue(current);
          warnOversized();
        });
        return;
      }
      if (current !== model.getValue()) {
        setFileContent(id, model.getValue());
      }
    });

    const pos = editor.getPosition();
    if (pos) setCursor(pos.lineNumber, pos.column);
  }, [setCursor, setSelection, markTyped, setEditor, setFileContent]);

  return (
    <Editor
      height="100%"
      theme="codesense-dark"
      language={file.language}
      saveViewState={false}
      path={"file:///" + file.id}
      value={file.content}
      loading={<EditorSkeleton />}
      beforeMount={defineTheme}
      onMount={handleMount}
      options={{
        fontFamily: '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace',
        fontSize: 13.5,
        lineHeight: 22,
        minimap: { enabled: false },
        padding: { top: 16, bottom: 16 },
        scrollBeyondLastLine: false,
        automaticLayout: true,
        tabSize: 2,
        wordWrap: file.content.length > LARGE_FILE ? "off" : "on",
        renderLineHighlight: "line",
        cursorBlinking: "smooth",
        smoothScrolling: true,
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        inlineSuggest: { enabled: file.content.length <= LARGE_FILE },
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
        // Monaco 0.53 rejects pending occurrence scans when a tab switches models.
        // Keep selected-text highlighting without the asynchronous symbol scan.
        occurrencesHighlight: "off",
        selectionHighlight: true,
        wordBasedSuggestions: "off",
        folding: true,
        glyphMargin: false,
        renderWhitespace: "none",
        contextmenu: true,
        ariaLabel: "CodeSense editor",
      }}
    />
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
