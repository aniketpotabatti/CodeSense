import Editor, { loader, type OnMount } from "@monaco-editor/react";
import type {
  CancellationToken,
  IPosition,
  editor as MonacoEditorNs,
  languages,
} from "monaco-editor";
import { useCallback, useRef } from "react";
import { getActiveFile, useCodesense } from "@/lib/codesense/store";
import { saveCheckpoint } from "@/lib/codesense/editing";
import { toast } from "sonner";
import { EditorSkeleton } from "./editor-skeleton";

type MonacoApi = Parameters<OnMount>[1];


const MONACO_VS =
  "https://cdn.jsdelivr.net/npm/monaco-editor@0.56.0/min/vs";

if (typeof window !== "undefined") {
  loader.config({ paths: { vs: MONACO_VS } });
}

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
    function cancelPending() {
      suggestGen++;
      if (selectTimer.current) window.clearTimeout(selectTimer.current);
      lastSelection.current = "";
    }
    editor.onDidChangeModel(cancelPending);
    editor.onDidDispose(() => {
      cancelPending();
      setEditor(null);
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      const state = useCodesense.getState();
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
        wordWrap: "on",
        renderLineHighlight: "line",
        cursorBlinking: "smooth",
        smoothScrolling: true,
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        inlineSuggest: { enabled: true },
        quickSuggestions: false,
        suggestOnTriggerCharacters: false,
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
