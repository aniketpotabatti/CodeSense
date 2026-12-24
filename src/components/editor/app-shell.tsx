import { ReviewAnnotations } from "./review-findings";
import { Assistant } from "./assistant";
import { RequestPreview } from "./request-preview";
import { useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { PanelBoundary } from "./panel-boundary";
import { EditorCanvas } from "@/components/editor/editor-canvas";
import { Workspace } from "./workspace";
import { InsightPanel } from "@/components/editor/insight-panel";
import { StatusBar } from "@/components/editor/status-bar";
import { Toolbar } from "@/components/editor/toolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MarkdownStyles } from "./markdown";
import { useMediaQuery } from "@/hooks/use-media-query";
import { restoreProjects, useCodesense } from "@/lib/codesense/store";
import { Drawer } from "vaul";

export function AppShell() {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [insightOpen, setInsightOpen] = useState(false);

  useEffect(()=>{
    const close=()=>setInsightOpen(false);
    window.addEventListener("codesense-review-jump",close);
    return ()=>window.removeEventListener("codesense-review-jump",close);
  },[]);
  const [ready, setReady] = useState(false);
  const preview = useCodesense(s => s.preview);
  const project = useCodesense(s => s.project);
  useEffect(() => {
    const sync = () => useCodesense.getState().setOnline(navigator.onLine);
    void restoreProjects().then(() => { sync(); setReady(true); });
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/offline.js").catch(() => {
        if (navigator.onLine) console.warn("Offline caching unavailable.");
      });
    }
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!ready) return <div role="status">Opening workspace…</div>;
  return (
    <TooltipProvider key={project.id}>
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground">
        <MarkdownStyles />
        <Toolbar />
        <ReviewAnnotations />
        <Assistant key={project.id} />
        {preview && <RequestPreview />}
        <Workspace>
          <Group
            orientation={isMobile ? "vertical" : "horizontal"}
            className="min-h-0 flex-1"
            id="codesense-split"
          >
            <Panel
              id="editor"
              defaultSize={isMobile ? "100%" : "64%"}
              minSize={isMobile ? "100%" : "28%"}
            >
              <div className="h-full min-h-0 bg-background">
                <PanelBoundary name="editor"><EditorCanvas /></PanelBoundary>
              </div>
            </Panel>
            {!isMobile && (
              <>
                <Separator className="codesense-handle" aria-label="Resize editor and insights" title="Resize with Left and Right arrows, Home or End" />
                <Panel
                  id="insight"
                  defaultSize="36%"
                  minSize="270px"
                >
                  <PanelBoundary name="insights"><InsightPanel /></PanelBoundary>
                </Panel>
              </>
            )}
          </Group>
        </Workspace>
        {isMobile ? (
          <>
            <StatusBar openInsight={() => setInsightOpen(true)} />
            <Drawer.Root open={insightOpen} onOpenChange={setInsightOpen}>
              <Drawer.Portal>
                <Drawer.Overlay className="fixed inset-0 z-40 bg-background/70" />
                <Drawer.Content
                  aria-describedby={undefined}
                  className="fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] flex-col rounded-t-xl border border-border bg-surface pb-[env(safe-area-inset-bottom)]"
                >
                  <div className="flex items-center justify-between border-b border-border px-4">
                    <Drawer.Title className="text-sm font-semibold">Insights</Drawer.Title>
                    <Drawer.Close className="min-h-11 px-2 text-sm">Close</Drawer.Close>
                  </div>
                  <div className="min-h-0 flex-1">
                    <PanelBoundary name="insights"><InsightPanel /></PanelBoundary>
                  </div>
                </Drawer.Content>
              </Drawer.Portal>
            </Drawer.Root>
          </>
        ) : (
          <StatusBar />
        )}
      </div>
    </TooltipProvider>
  );
}
