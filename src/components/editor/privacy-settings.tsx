import { Button } from "@/components/ui/button";
import { useCodesense, clearLocalData, reloadForPrivacy } from "@/lib/codesense/store";
import { persistent, preferences } from "@/lib/codesense/privacy";
import type { Settings } from "@/lib/codesense/types";

function download(settings: Settings) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([preferences(settings)], { type: "application/json" }));
  link.download = "codesense-preferences.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function PrivacySettings() {
  const settings = useCodesense((s) => s.settings);
  const patch = useCodesense((s) => s.patchSettings);
  function storage(change: Partial<Settings>) {
    if (
      !confirm(
        "Reload to change storage mode? Export session files first. Previously stored projects remain on this browser until cleared.",
      )
    )
      return;
    patch(change);
    reloadForPrivacy();
  }
  const toggles = [
    ["previewRequests", "Preview demo requests", false],
    ["sessionKey", "Keep API key for this session only", false],
    ["shared", "Shared computer", false],
    ["persistSource", "Persist workspace source", true],
    ["sourceHistory", "Save source checkpoints and request snippets", true],
    ["responseHistory", "Save AI response history", true],
  ] as const;
  return (
    <div className="space-y-3 text-xs">
      <p className="text-muted">
        Manual requests to live providers and requests for local files always open a preview.
        Automatic tools skip excluded files and pause on likely secrets.
      </p>
      <label className="flex items-center justify-between gap-2">
        Context character budget
        <input
          className="w-20 rounded border border-border bg-background p-2"
          type="number"
          min="0"
          max="6000"
          step="100"
          value={settings.contextLimit ?? 4000}
          onChange={(e) =>
            patch({ contextLimit: Math.max(0, Math.min(6000, Number(e.target.value))) })
          }
        />
      </label>
      {toggles.map(([key, label, fallback]) => {
        const shared = !!settings.shared;
        const history = key === "sourceHistory" || key === "responseHistory";
        const disabled =
          (shared && (key === "persistSource" || key === "sessionKey")) ||
          (history && !persistent(settings));
        return (
          <label key={key} className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={disabled}
              checked={disabled ? key === "sessionKey" : (settings[key] ?? fallback)}
              onChange={(e) => {
                const change = { [key]: e.target.checked };
                if (key === "shared" || key === "persistSource") storage(change);
                else patch(change);
              }}
            />
            {label}
          </label>
        );
      })}
      <p className="text-muted">
        Shared mode disables automatic AI, stored keys, workspace persistence and history. Turning
        off persistence starts a temporary editor on reload. Existing data stays on this browser
        until cleared. AI responses can contain source code.
      </p>
      <label className="flex items-center justify-between">
        Keep latest history entries
        <select
          className="rounded border border-border bg-background p-2"
          value={settings.historyLimit ?? 100}
          onChange={(e) => patch({ historyLimit: Number(e.target.value) })}
        >
          {[5, 10, 20, 50, 100].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <p className="text-muted">
        Up to 20 versions per file. Lowering retention removes older AI entries and trims file
        versions on the next save.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => download(settings)}>
          Export preferences
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive"
          onClick={() => void clearLocalData()}
        >
          Clear local data
        </Button>
      </div>
    </div>
  );
}
