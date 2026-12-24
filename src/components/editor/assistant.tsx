import { specification } from "@/lib/codesense/evidence";
import { boundedReport, locations, nearby } from "@/lib/codesense/debug";
import { openFile } from "./workspace";
import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCodesense, getActiveFile } from "@/lib/codesense/store";
import {
  attachments,
  conversation,
  proposal,
  retained,
  type Attachment,
  type Thread,
  type Turn,
} from "@/lib/codesense/chat";
import { exclusions, historyCount, redact } from "@/lib/codesense/privacy";
import { streamCodesense } from "@/lib/codesense/stream";
import { decryptKey } from "@/lib/codesense/crypto";
import type { CodesenseRequest } from "@/lib/codesense/types";
import { RefactorDiffDialog } from "./refactor-diff-dialog";
import { Markdown } from "./markdown";

const state = useCodesense.getState;
type Edit = NonNullable<ReturnType<typeof proposal>>;
export function Assistant() {
  const ask = useCodesense((s) => s.ask);
  const settings = useCodesense((s) => s.settings);
  const files = useCodesense((s) => s.files);
  const key = "codesense-chat:" + state().project.id;
  const remember = historyCount(settings) > 0 && settings.sourceHistory !== false;
  const [threads, save] = useState<Thread[]>(() => {
    if (!remember) return [];
    try {
      return retained(JSON.parse(localStorage.getItem(key) ?? "[]"), settings);
    } catch {
      return [];
    }
  });
  const [id, select] = useState(threads[0]?.id ?? "");
  const [question, type] = useState("");
  const [ids, choose] = useState<string[]>([]);
  const [selection, attach] = useState<Attachment>();
  const [partial, stream] = useState<string | null>(null);
  const [edit, compare] = useState<Edit>();
  const edits = useRef(new WeakMap<Turn, Edit>());
  const retryContext = useRef(
    new WeakMap<Turn, { ids: string[]; selection?: Attachment; insight?: string }>(),
  );
  const job = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const debugging = ask?.debug !== undefined;
  const message = ask?.debug ?? ask?.question ?? question;
  const currentId = ask?.insight || debugging ? "" : id;
  const turns = threads.find((t) => t.id === currentId)?.turns ?? [];
  const busy = partial !== null;
  useEffect(() => () => job.current?.abort(), []);
  useEffect(() => {
    if (debugging) {
      choose([]);
      attach(undefined);
    }
  }, [debugging]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [partial, id, turns.length]);
  function persist(next: Thread[]) {
    save(next);
    const current = state().settings;
    if (!historyCount(current) || current.sourceHistory === false) return;
    try {
      localStorage.setItem(key, JSON.stringify(retained(next, current)));
    } catch {
      toast.error("Conversation is available in memory only. Browser storage is full.");
    }
  }
  function reset(next = "") {
    select(next);
    type("");
    choose([]);
    attach(undefined);
    useCodesense.setState({ ask: {} });
  }
  function branch(index: number) {
    const next = crypto.randomUUID();
    persist([{ id: next, turns: turns.slice(0, index + 1) }, ...threads]);
    reset(next);
  }
  function addSelection() {
    const editor = state().editor;
    const range = editor?.getSelection();
    const model = editor?.getModel();
    const file = getActiveFile();
    if (
      !model ||
      !range ||
      range.isEmpty() ||
      model.uri.path !== "/" + file.id ||
      model.getValue() !== file.content
    )
      return toast.info("Select code in the editor before opening Ask.");
    if (exclusions(files)(file)) return toast.error("This file is excluded from AI.");
    attach({
      file,
      name: file.name + " L" + range.startLineNumber + "–" + range.endLineNumber,
      content: model.getValueInRange(range),
      offset: model.getOffsetAt(range.getStartPosition()),
    });
  }
  async function send(text: string, regen = false) {
    if (!text.trim() || busy || job.current) return;
    const s = state();
    if (!s.online || !s.aiAvailable) return toast.info("AI is unavailable. Check your connection.");
    const prior = regen ? turns.slice(0, -1) : turns;
    const controller = new AbortController();
    job.current = controller;
    try {
      const blocked = exclusions(files);
      const sourceIds = new Set(prior.flatMap((t) => t.sources));
      if (ask?.source) sourceIds.add(ask.source.id);
      for (const source of sourceIds) {
        const f = files.find((f) => f.id === source && !f.deleted);
        if (!f || blocked(f))
          throw Error("Previous context is now excluded or unavailable. Start a new chat.");
      }
      const retry = regen ? retryContext.current.get(turns[turns.length - 1]) : undefined;
      const selected = selection ?? retry?.selection;
      const insight = ask?.insight ?? retry?.insight;
      if (regen && retry) {
        for (const source of turns[turns.length - 1].sources) {
          const f = files.find((f) => f.id === source && !f.deleted);
          if (!f || blocked(f)) throw Error("Previous context is no longer available.");
          sourceIds.add(source);
        }
      }
      const debug = debugging || !!(regen && turns.at(-1)?.debug);
      if (debug) text = boundedReport(text);
      const items = attachments(
        files,
        debug ? "" : text,
        ids.length ? ids : (retry?.ids ?? []),
        selected,
      );
      const { snippet, trimmed } = conversation(prior, text, insight);
      if (trimmed) toast.info("Only the most recent conversation text fits. Check the preview.");
      const draft = {
        file: getActiveFile(),
        start: 1,
        limit: settings.contextLimit ?? 4000,
        candidates: items.map((a) => ({ ...a.file, name: a.name, content: a.content })),
        input: {
          mode: debug ? ("debug" as const) : ("ask" as const),
          snippet,
          language: "plaintext",
          cursorLine: 1,
          cursorCol: 1,
        },
      };
      const input = await new Promise<CodesenseRequest | undefined>((resolve) =>
        useCodesense.setState({
          preview: {
            draft,
            resolve: (value) => {
              useCodesense.setState({ preview: undefined });
              resolve(value);
            },
          },
        }),
      );
      if (!input) return;
      const cipher = await decryptKey(settings.apiKey);
      if (
        state().files !== files ||
        state().settings !== settings ||
        state().project.id !== s.project.id ||
        state().model !== s.model ||
        state().provider !== s.provider
      )
        throw Error("Context changed. Review the request again.");
      const sent = input.contextFiles ?? [];
      for (const item of items)
        if (sent.some((f) => f.name === item.name)) sourceIds.add(item.file.id);
      const next = currentId || crypto.randomUUID();
      let answer = "";
      stream("");
      let incomplete = false;
      try {
        await streamCodesense(
          input,
          controller.signal,
          (delta) => {
            answer += delta;
            stream(answer);
          },
          cipher ?? "",
          s.provider + "/" + s.model,
        );
        if (!answer.trim()) throw Error();
      } catch {
        incomplete = true;
        answer += controller.signal.aborted
          ? "\n\nStopped."
          : "\n\nResponse interrupted. Try regenerating.";
      }
      if (state().project.id !== s.project.id) return;
      const turn = { debug, question: redact(text), answer, sources: [...sourceIds], incomplete };
      retryContext.current.set(turn, {
        ids: items
          .filter((item) => item !== selected && sent.some((f) => f.name === item.name))
          .map((item) => item.file.id),
        selection: selected && sent.some((f) => f.name === selected.name) ? selected : undefined,
        insight,
      });
      const proposed = !incomplete && proposal(answer, sent, items);
      if (proposed) edits.current.set(turn, proposed);
      turn.answer = answer.replace(
        /\x60{3}codesense-edit[\s\S]*?\x60{3}/g,
        proposed
          ? "Proposed edit for " + proposed.file.name + "."
          : "This edit could not be matched to the attached source.",
      );
      persist([{ id: next, turns: [...prior, turn] }, ...threads.filter((t) => t.id !== next)]);
      select(next);
      type("");
      choose([]);
      attach(undefined);
      if (state().ask) useCodesense.setState({ ask: {} });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start request.");
    } finally {
      job.current = null;
      stream(null);
    }
  }
  if (!ask) return null;
  const excluded = exclusions(files);
  function jump(file: Attachment["file"], line: number) {
    useCodesense.setState({ ask: undefined });
    requestAnimationFrame(() => openFile(file, line));
  }
  const available = files.filter((f) => !f.deleted && !excluded(f));
  const field = "w-full min-w-0 rounded-md border border-border bg-background p-2 text-sm";
  return (
    <>
      <Dialog.Root
        open
        onOpenChange={(open) => {
          if (!open) {
            job.current?.abort();
            useCodesense.setState({ ask: undefined });
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col gap-3 border-l border-border bg-surface p-4 text-sm text-foreground shadow-xl">
            <div className="flex items-center gap-2">
              <Dialog.Title className="mr-auto font-semibold">
                {debugging ? "Explain Error" : "Ask CodeSense"}
              </Dialog.Title>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => reset()}>
                New chat
              </Button>
              <Dialog.Close asChild>
                <Button size="sm" variant="ghost">
                  Close
                </Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="text-xs text-muted">
              {state().project.name} · {remember ? "Workspace history" : "Session only"}
            </Dialog.Description>
            {!!threads.length && (
              <select
                className={field}
                aria-label="Conversations"
                disabled={busy}
                value={currentId}
                onChange={(e) => reset(e.target.value)}
              >
                <option value="">New chat</option>
                {threads.map((t, i) => (
                  <option key={t.id} value={t.id}>
                    {i + 1} · {t.turns[0].question.slice(0, 55)}
                  </option>
                ))}
              </select>
            )}
            <div
              ref={log}
              className="min-h-0 flex-1 space-y-4 overflow-auto [overflow-wrap:anywhere]"
            >
              {debugging && (
                <div className="space-y-2">
                  <p className="text-muted">
                    Paste a stack trace, compiler diagnostic or failed test. Attach the relevant
                    lines below or choose workspace files. Review paths and sensitive values before
                    sending.
                  </p>
                  {message.length > 3100 && (
                    <p role="status">Long report. Only the beginning and end will be sent.</p>
                  )}
                  {locations(message, available).map(({ file, line }) => (
                    <button
                      type="button"
                      key={file.id + ":" + line}
                      className="block max-w-full break-all text-left text-accent underline"
                      onClick={() => attach(nearby(file, line))}
                    >
                      Attach around {file.name}:{line}
                    </button>
                  ))}
                </div>
              )}
              {!debugging && !turns.length && !busy && (
                <p className="text-muted">
                  Ask a question or reference a file with @src/main.ts. Quote paths with spaces.
                  Review each request before sending.
                </p>
              )}
              {turns.map((turn, i) => (
                <div key={i} className="space-y-2">
                  <p className="rounded-lg bg-surface-2 p-3 whitespace-pre-wrap">{turn.question}</p>
                  <Markdown text={turn.answer} />
                  {turn.debug &&
                    locations(turn.question + "\n" + turn.answer, available).map(
                      ({ file, line }) => (
                        <button
                          type="button"
                          key={file.id + ":" + line}
                          disabled={busy}
                          className="block max-w-full break-all text-accent underline"
                          onClick={() => jump(file, line)}
                        >
                          Open {file.name}:{line}
                        </button>
                      ),
                    )}
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => branch(i)}>
                      Branch
                    </Button>
                    {i === turns.length - 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void send(turn.question, true)}
                      >
                        Regenerate
                      </Button>
                    )}
                    {edits.current.has(turn) && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => compare(edits.current.get(turn))}
                      >
                        Preview edit
                      </Button>
                    )}
                  </div>
                </div>
              ))}
              {busy && (
                <div role="status" className="whitespace-pre-wrap">
                  {partial || "Waiting for answer…"}
                </div>
              )}
            </div>
            {ask.insight && (
              <p className="text-xs">Following up on {ask.source?.name} · Insight attached</p>
            )}
            <fieldset disabled={busy} className="min-w-0 space-y-2">
              {!debugging && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    choose([]);
                    attach(undefined);
                    useCodesense.setState({ ask: { debug: "" } });
                  }}
                >
                  Explain Error
                </Button>
              )}
              {available.some((f) => specification(f.name)) && (
                <details>
                  <summary className="cursor-pointer">Schema and API context</summary>
                  <div className="max-h-28 overflow-auto">
                    {available
                      .filter((f) => specification(f.name))
                      .map((f) => (
                        <label key={f.id} className="flex gap-2 break-all">
                          <input
                            type="checkbox"
                            checked={ids.includes(f.id)}
                            onChange={(e) =>
                              choose(
                                e.target.checked ? [...ids, f.id] : ids.filter((x) => x !== f.id),
                              )
                            }
                          />
                          {f.name}
                        </label>
                      ))}
                  </div>
                </details>
              )}
              <details>
                <summary className="cursor-pointer">Workspace files ({ids.length})</summary>
                <div className="max-h-28 overflow-auto">
                  {available
                    .filter((f) => !specification(f.name))
                    .map((f) => (
                      <label key={f.id} className="flex gap-2 break-all">
                        <input
                          type="checkbox"
                          checked={ids.includes(f.id)}
                          onChange={(e) =>
                            choose(
                              e.target.checked ? [...ids, f.id] : ids.filter((x) => x !== f.id),
                            )
                          }
                        />
                        {f.name}
                      </label>
                    ))}
                </div>
              </details>
              <textarea
                className={field}
                rows={debugging ? 5 : 3}
                aria-label={debugging ? "Error report" : "Question"}
                placeholder={debugging ? "Paste error or test output…" : "Ask about your code…"}
                value={message}
                onChange={(e) =>
                  debugging
                    ? useCodesense.setState({ ask: { ...ask, debug: e.target.value } })
                    : ask?.question !== undefined ? useCodesense.setState({ask:{...ask,question:e.target.value}}) : type(e.target.value)
                }
              />
            </fieldset>
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                className="min-w-0 max-w-[52%] truncate"
                title={selection?.name}
                onClick={() => (selection ? attach(undefined) : addSelection())}
              >
                {selection ? "Remove " + selection.name : "Attach selection"}
              </Button>
              {busy ? (
                <Button size="sm" onClick={() => job.current?.abort()}>
                  Stop
                </Button>
              ) : (
                <Button size="sm" disabled={!message.trim()} onClick={() => void send(message)}>
                  Review request
                </Button>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {edit && (
        <RefactorDiffDialog
          file={edit.file}
          original={edit.file.content}
          modified={edit.modified}
          onClose={() => compare(undefined)}
          onApply={(text) => {
            if (state().applyEdit(edit.file, text, "Before Ask edit")) compare(undefined);
          }}
        />
      )}
    </>
  );
}
