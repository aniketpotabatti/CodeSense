import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { initialFiles, prepare } from "@/lib/codesense/privacy";
import { useCodesense } from "@/lib/codesense/store";

export function RequestPreview() {
  const preview = useCodesense((s) => s.preview);
  const provider = useCodesense((s) => s.provider);
  const model = useCodesense((s) => s.model);
  const [included, include] = useState(() =>
    preview ? initialFiles(preview.draft) : new Set<string>(),
  );
  const [mask, setMask] = useState(false);
  if (!preview) return null;
  const { draft, resolve } = preview;
  const result = prepare(draft, included, mask);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) resolve();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/60" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[81] flex max-h-[90dvh] w-[min(94vw,42rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-xl border border-border bg-surface p-4 text-sm text-foreground shadow-xl">
          <Dialog.Title className="font-semibold">
            Review AI request · {draft.input.mode}
          </Dialog.Title>
          <Dialog.Description className="text-xs text-muted">
            {provider === "demo"
              ? "Demo · Sent to the CodeSense server only"
              : provider + " · " + model}{" "}
            · ~{result.tokens} input tokens
          </Dialog.Description>
          <div className="min-h-0 space-y-3 overflow-y-auto break-words">
            <p>{draft.input.mode === "debug" ? "Error report" : draft.input.mode === "ask" ? "Conversation" : "Active file · " + draft.file.name}</p>
            {!!draft.candidates.length && (
              <fieldset className="space-y-1">
                <legend className="text-xs font-medium">Additional files for this request</legend>
                {draft.candidates.map((f) => (
                  <label key={f.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={included.has(f.id)}
                      onChange={(e) => {
                        const next = new Set(included);
                        if (e.target.checked) next.add(f.id);
                        else next.delete(f.id);
                        include(next);
                      }}
                    />
                    <span className="min-w-0 break-all">{f.name}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="text-xs text-muted">
              {result.ranges.map((range) => (
                <p key={range}>{range}</p>
              ))}
            </div>
            {result.truncated && (
              <p role="status">
                Some text or files were omitted. Limits are 3,200 active characters, five context
                files, 1,200 characters each and {draft.limit} context characters total.
              </p>
            )}
            {result.detected && (
              <label className="flex gap-2 font-medium">
                <input type="checkbox" checked={mask} onChange={(e) => setMask(e.target.checked)} />
                Redact likely secrets before sending
              </label>
            )}
            {Object.entries(result.messages).map(([role, text]) => (
              <div key={role}>
                <h3 className="mb-1 text-xs font-semibold capitalize">{role} message</h3>
                <pre className="rounded bg-background p-3 text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {text}
                </pre>
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => resolve()}>
              Cancel
            </Button>
            <Button disabled={result.detected && !mask} onClick={() => resolve(result.body)}>
              Send request
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
