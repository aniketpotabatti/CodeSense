import { useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { EditorCanvas } from "@/components/editor/editor-canvas";
import { FileTabs } from "@/components/editor/file-tabs";
import { InsightPanel } from "@/components/editor/insight-panel";
import { StatusBar } from "@/components/editor/status-bar";
import { Toolbar } from "@/components/editor/toolbar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MarkdownStyles } from "./markdown";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useCodesense } from "@/lib/codesense/store";
import { Drawer } from "vaul";

export function AppShell() {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [insightOpen, setInsightOpen] = useState(false);

  useEffect(() => {
    void useCodesense.persist.rehydrate();
    void useCodesense.getState().probeHealth();
  }, []);

  return (
    <TooltipProvider>
      <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground">
        <MarkdownStyles />
        <Toolbar />
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-border bg-surface">
            <FileTabs />
          </div>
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
                <EditorCanvas />
              </div>
            </Panel>
            {!isMobile && (
              <>
                <Separator className="codesense-handle" aria-label="Resize editor and insights" title="Resize with Left and Right arrows, Home or End" />
                <Panel
                  id="insight"
                  defaultSize="36%"
                  minSize="22%"
                >
                  <InsightPanel />
                </Panel>
              </>
            )}
          </Group>
        </div>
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
                    <InsightPanel />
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
