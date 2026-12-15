import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { matches } from "@/lib/codesense/editing";
import { getActiveFile, useCodesense, type Insight, type Tool } from "@/lib/codesense/store";

function Retry({ tool, until = 0 }: { tool: Tool; until?: number }) {
  const [now, setNow] = useState(() => Date.now());
  const seconds = Math.ceil((until - now) / 1000);
  const waiting = seconds > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [waiting]);
  return (
    <Button size="sm" variant="outline" disabled={waiting}
      onClick={() => void useCodesense.getState().retryRequest(tool)}>
      {waiting ? "Retry in " + seconds + "s" : "Retry"}
    </Button>
  );
}

export function RequestFeedback({ tool, insight }: { tool: Tool; insight: Insight }) {
  const file = useCodesense(getActiveFile);
  const { source, scope, status, text, error, retryAt, input } = insight;
  if (!source) return null;
  const busy = status === "streaming";
  return (
    <div className="mb-3 space-y-2 text-xs">
      <div className="break-all font-mono text-muted">{source.name} / {scope}</div>
      {busy && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span role="status">{text ? "Receiving response" : "Waiting for response"}</span>
            <Button variant="outline" size="sm" onClick={() => useCodesense.getState().cancelRequest(tool)}>
              Cancel
            </Button>
          </div>
          {!text && <div aria-hidden="true" className="space-y-2 motion-safe:animate-pulse">
            <div className="h-2 rounded bg-surface-2" />
            <div className="h-2 w-2/3 rounded bg-surface-2" />
          </div>}
        </div>
      )}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3">
          <span role="status" className="min-w-0 flex-1 basis-40 break-words">
            {error} {text && "Partial response preserved below."}
          </span>
          {matches(source, file) && input?.snippet.trim() && <Retry tool={tool} until={retryAt} />}
        </div>
      )}
    </div>
  );
}
