# CodeSense roadmap

## Released in v0.5.4

Editor status and resize controls, confirmed key removal, debounce presets, insight exports and clearing, and narrow toolbar improvements shipped in commit 17997fcb. The standalone server was retired. The active implementation lives in src/.

## Released in v0.5.5

- CodeSense package identity, portable test discovery and browser checks that wait for the editor.

## v0.5.6 repository repair
- Include the public defaults, install assets, README screenshot, documentation and verification workflow missing from the v0.5.5 tag.
- Eight project skills in .agents/skills and an audit of remaining hosted integrations in [Platform dependencies](platform.md).
- The [release checklist](release.md) covers clean installation, verification and tagging.

## Next product decisions

Prioritize undo for applied changes, streaming placeholders and scope breadcrumbs. Provider diagnostics remain deferred. Evaluate local models and per-mode model selection separately. The [MLOps proposal](mlops.md) describes future infrastructure.

## Historical plans

The notes below preserve the original decisions and task breakdown. The release summary above supersedes older status labels and paths.

## 0. Merge decision — DECIDED 2026-10-17: Option B

**Survivor: the React app (**`src/`**).** `server.cjs` becomes a pure API gateway —
its provider/rate-limit/SSE logic is preserved, its inline UI
(`INDEX_HTML`/`STYLES_CSS`/`APP_JS`) is retired after the port.

Why: React shell is the production-grade surface (tokens, shadcn UI, Zustand,
tests, Vercel path). Legacy UI stays only as reference until demos are ported.

- [x] **Q1. Which shell survives?** → (b) React app; `server.cjs` → API gateway.
- [x] **Q2. Where do viewers meet the demos?** → (b) Dedicated Demo tab/route: guided
  Explain → Review → Suggest walkthrough. Keep "Try a sample" buttons as quick entry.
  Support all six language samples (port missing Rust/Java/JS into `samples.ts`).
- [x] **Q3. Single launch command?** → `npm run dev` for development, Vercel
  (`npm run build`) for production. Archive legacy `node server.cjs` UI launch path.
  BEFORE archiving: migrate + test 4-provider support, BYOK headers, demo streaming
  into the React/TanStack backend. Keep `server.cjs` only if standalone Node deploy
  is genuinely needed.



## 1. Shipped history (from Antigravity — preserved)

### 1.1 Custom API Key Input in Settings & Signal Indicator — DONE in `server.cjs`

Status: shipped. Do not re-implement; reuse during merge.

What was asked (verbatim from original plan):
Add an API key input option field in the Settings overlay/sheet:

1. By default, CodeSense runs in "demo" mode with an orange/tan signal dot.
2. In Settings, add an "API Key" input field where the user can enter an API key from any supported provider (Gemini, OpenAI, Anthropic, xAI / Grok, or custom OpenAI-compatible).
3. Optionally allow selecting or auto-detecting the provider (or passing the custom key in request headers / body).
4. Persist the API key in `localStorage`.
5. When an API key is entered / saved:
  - The signal pill on the UI switches from "demo" (orange/tan) to "Got API Key" with a green signal indicator dot.
  - When the user clears the API key, it reverts back to "demo" with orange/tan signal color.
6. Support sending the user-provided API key from the client to `/api/codesense`, dynamically using the provided key for live LLM streaming.
7. Restart/verify `server.cjs` and test on `http://localhost:8080`.
8. Create `features.md` to catalog all suggested future features and roadmap items.

Correction (2026-10-17): item 7 documents the LEGACY entry only. After the §0 merge,
there is exactly one launch command — update this line then.

### 1.2 One-Click "Apply Suggestion / Refactor" (Diff View) — PARTIAL

Status: DONE. Monaco DiffEditor "Apply Refactor" wired in InsightPanel
(RefactorBlock → RefactorDiffDialog → setFileContent), verified in browser.

1. **Extend Review Parsing & Prompt Extraction**:
  - Parse code blocks or refactored snippets extracted from review recommendations.
  - If a suggested replacement or refactor is present, extract it cleanly into structured refactor/diff metadata.
2. **Build Interactive Diff / Refactor Action UI**:
  - Create a dedicated `DiffModal` / `DiffPreview` component using Monaco Diff Editor (`monaco.editor.createDiffEditor` or `@monaco-editor/react`'s `<DiffEditor />`).
  - In `InsightPanel`, show an **"Inspect & Apply Refactor"** or **"Preview Diff"** button alongside refactor recommendations.
3. **Editor Document Patching with Undo / Redo**:
  - Provide an "Apply to Editor" action that updates the active file content.
  - Use editor `pushEditOperations` or update file state in Zustand store so that changes are seamlessly reflected in Monaco with standard `Ctrl+Z` / `Ctrl+Y` undo/redo history.
4. **Standalone** `server.cjs` **Integration**:
  - Add inline code suggestion / refactor apply buttons and diff preview modal to `server.cjs` web client (`APP_JS`, `STYLES_CSS`, `INDEX_HTML`).
5. **Testing & Verification**:
  - Test on `http://localhost:8080`, verify that saving or reviewing produces refactor suggestions with a "Preview Diff" button, opens the diff modal, and applying updates the editor flawlessly.

Correction (2026-10-17): item 4 ("Standalone `server.cjs` integration") was scoped to the
legacy client only and is SUPERSEDED by the §0 merge — do not build it separately.

---


## 2. P0 polish — where the work actually landed (corrected 2026-10-17)

> Correction: every P0.1–P0.5 item below shipped in the **React app (**`src/`**)** unless
> noted. The earlier draft implied some items touched `server.cjs` — that was wrong
> and is fixed here. The browser-visible legacy UI still needs the §0 merge.


### 2.1 Header / Toolbar — DONE in `src/components/editor/toolbar.tsx`

- [x] Remove duplicate actions: single Explain / Review / Suggest group only
- [x] Make language a single DropdownMenu with file icon (LANGUAGES type)
- [x] Promote Explain / Review to primary actions with kbd hints: Ctrl+E, Ctrl+S, Tab
- [x] Lift provider pill to header: Demo Bring Key (amber) vs model + ms (green)
- [x] Verify responsive: toolbar collapses to icons on mobile, no overflow at 390px


### 2.2 Hint bar / Coachmark — DONE in `src/` (`insight-panel.tsx` + `store.ts`)

Note: the screenshot's permanent hint bar lives in legacy `server.cjs:INDEX_HTML`
(`.editor-toolbar`), which was NOT touched. The `src/` app has no hint strip — it uses
a coachmark card instead. The §0 merge decides which pattern survives.

- [x] Move permanent hint text into dismissible coachDismissed coachmark
- [x] Auto-hide coachmark after first successful Explain/Review run
- [x] Keep Dismiss button working + persisted in Zustand store


### 2.3 Samples — DONE in `src/lib/codesense/` (+ guard test)

Correction: the `outc` / `fn main() {c` typos from the screenshot were NEVER in the repo
(live-typing artifact / stale editor state). Both sources audited clean: `server.cjs`
SAMPLES (TS/JS/Python/Go/Rust/Java) and `src/lib/codesense/samples.ts` (retry.ts,
graph.py, pool.go). Test added: `samples.test.ts` (7 pass). `graph.py` keeps its
mutable-default-arg bug intentionally as review fodder.

- [x] Fix Rust sample line 16: outc -> out
- [x] Fix Rust sample line 19: fn main() {c -> fn main() {
- [x] Audit all SAMPLES (TS/JS/Python/Go/Rust/Java) must typecheck/compile
- [x] Add test that loads each sample


### 2.4 Insight Panel — DONE in `src/` (new `markdown.tsx` + `insight-panel.tsx` + `store.abortActive`)

Zero-dependency safe renderer (no `react-markdown` install). Truncation at 1200 chars +
Show more. Explain → Summary/Walkthrough/Edge cases. Review keeps badges + Markdown +
Export MD + Copy + stage-1 Apply fix + Stop button + ErrorCard retry + action empty states.

- [x] Add react-markdown: headers, inline code, fenced blocks, lists
- [x] Fix truncation bug Vec::with_ cut off, handle budget + Show more
- [x] Reuse ReviewBody sections for Explain: Summary / Walkthrough / Edge cases
- [x] Keep Whats good / What to improve / Optional refactor Badges
- [x] Add streaming states: skeleton + shimmer + caret + Abort button
- [x] Add actions: Copy / Export MD / Apply Fix with sonner toasts
- [x] Improve empty states: No review yet + illustration + Try Sample button


### 2.5 Editor — DONE in `src/components/editor/monaco-pane.tsx` + `src/styles.css`

- [x] Increase line-height / padding, enable bracket colorization, guides, line highlight
- [x] Minimap off on mobile via isMobile in app-shell.tsx
- [x] Ghost Suggest as dim italic + inline Tab hint, not solid text
- [x] Show review issues as squiggles via setModelMarkers


### 2.6 Status bar — OPEN, in `src/components/editor/status-bar.tsx`

Target: VS Code pattern `Ln/Col | Lang | UTF-8 | tok | ms | left | Streaming`, tooltips +
icons, tabular-nums, collapse on mobile. Depends on §0 (legacy footer vs React bar).

- [x] Replace cryptic text with VS Code pattern: Ln/Col | Rust | UTF-8 | tok | ms | left | Streaming
- [x] Add Tooltip + lucide icons, tabular-nums for numbers
- [x] Hide tok / debounce on small screens, keep Ln/Col + AI dot always visible
- [x] Keep aiLabel / aiTone logic: Checking AI / Streaming / model / AI unavailable


## 3. After the merge (P1/P2 — build once, in the surviving shell)


### P1 — Professional feel

### 7. Tokens and consistency (`src/styles.css` @theme — or legacy `STYLES_CSS` if §0 picks A)

- [x] Enforce 8pt grid, radius-md 10px cards, radius-sm 6px buttons
- [x] Use single shadow-border + hover everywhere, no flat grey panels
- [x] Fix contrast: muted #8b8d97 fails AA at 12px -> bump body to #a1a3ad
- [x] Verify Outfit + IBM Plex Mono, accent #7ec8c0, border #2a2b32 consistent


### 8. Command palette + feedback (cmdk, sonner, vaul already installed)

- [x] Add Cmd+K: Explain, Review, Switch Language, Toggle Theme, Export
- [x] Add sonner toasts for Copied, Applied, Key saved, Rate limited
- [x] Mobile: Group vertical + Insight bottom sheet via vaul, test 390px



## P2 — Production engineering (paths updated to `src/`; legacy `lib/*.mjs` names were wrong)

### 9. Prompt quality (`src/lib/codesense/prompts.ts`, `store.ts`)

- [x] Return strict JSON: summary, walkthrough, risks[line,severity,msg], refactor{diff}
- [x] Parse to ParsedReview in store, no vague filler text
- [x] Add thumbs feedback to feed prompt iterations (features.md 3.3)



### 10. Reliability / API (`src/routes/api/codesense.ts` + `src/lib/codesense/provider.ts` + `stream.ts`)

- [x] Surface each error distinctly with retry: INVALID_MODE, EMPTY_SNIPPET, RATE_LIMITED, TOKEN_LIMIT_EXCEEDED, PROVIDER_TIMEOUT
- [x] Add AbortController, 30s timeout, exponential backoff
- [x] Keep probeHealth polling, show AI paused empty state correctly
- [x] Proxy provider keys via server env; if BYOK encrypt + Test Key ping (features.md 2.2)



### 11. Quality gates

- [x] Keep green: npm run build + typecheck + lint + test  (build ✓, typecheck clean, lint 0 errors, all 58 tests pass)
- [x] Add tests: snippet.test.ts, prompts.test.ts, rateLimit.test.ts, providers.stream.test.ts  (all four exist; `npm test` — all 58 pass)
- [x] Add Playwright smoke: load sample -> Explain -> Review -> Apply  (`tests/codesense-smoke.mjs` — SMOKE PASS on desktop 1280x800 and mobile 390x844 against dev server :8080)



### 12. Ops / Security / Docs (single entry — decided in §0; port contract `0.0.0.0:8080`)

- [x] Keep `startup.sh` + surviving entry + `vite.config.ts` port `0.0.0.0:8080` in sync (legacy `server.cjs` entry resolved in §0 — not two entries)
- [x] Add streaming HUD in status bar: TTFT, TPS, cost (features.md 3.1)
- [x] Security: zod validation, CSP, CORS allowlist, secret-scan (features.md 1.3), never log snippets/keys
- [x] Docs: README API table + CHANGELOG.md, footer v1 link, consolidate roadmap



## 4. Merge execution — Phase 1: backend port (IN PROGRESS 2026-10-17)

Target: `src/lib/codesense/provider.ts` + `src/routes/api/codesense.ts` match legacy
`server.cjs` capabilities: 4 providers (Gemini → Anthropic → xAI → OpenAI priority),
BYOK headers (`X-Codesense-Key` / `X-Codesense-Provider`), demo streaming fallback.

- [x] 4.1 Multi-provider upstream in `provider.ts` (env keys + model overrides)
- [x] 4.2 BYOK: `detectProvider` + `readKeyOverride` + `callUpstream`; client sends stored key headers; Settings key UI comes next
- [x] 4.3 Demo streaming fallback (port `demoResponse`), health reports `provider: demo`
- [x] 4.4 Tests: provider-detect matrix + demo fallback + key-override plumbing
- [x] 4.5 Verify: `npm run dev` with no keys (demo) + with test key (BYOK) in browser
- [x] P0 this week: dedupe toolbar, markdown panel, fix samples, status-bar labels, abort+error states
- [x] P1: JSON prompts, Apply Diff via Monaco DiffEditor, history in IndexedDB, Cmd+K, export MD/PR comment — done, browser-verified on dev + built output
- [ ] P2 later:
  - [x] 1. multi-file context
  - [x] 2. test generator
  - [x] 3. security badges
  - [x] 4. complexity profiler



### Goal

Let CodeSense include other open file tabs as background context when running
Explain or Review on the active file. The AI sees the full workspace picture �
imports, shared types, helper modules � so its analysis is accurate and
cross-file aware instead of snippet-isolated.

### Design decisions

- Context files are sent as **optional extra snippets** via a new contextFiles
field in CodesenseRequest (array of {name, language, content}).
- Only **non-active** tabs are included, capped to keep total tokens in budget.
- A settings toggle **"Include open files as context"** (default: on) controls it.
- The API route/server accepts and forwards contextFiles to uildMessages.
- uildMessages appends a ### Context files section after the main snippet.
- The UI shows a small **"N files in context"** badge on the Toolbar when context
is active so users know it's running.



### Tasks

- [x] Add contextFiles to CodesenseRequest type (optional)
- [x] Add includeContext to Settings + DEFAULT_SETTINGS
- [x] Extend CodesenseRequestSchema in API route to accept contextFiles
- [x] Update uildMessages in prompts.ts to append context file section
- [x] Update

unExplain +
unReview in store.ts to collect & send context files

- [x] Add **context badge** in Toolbar (shows "2 files in context")
- [x] Add toggle in SettingsSheet ("Include open files as context")
- [x] Tests: prompts.test.ts — verify context section is appended
- [x] QA: dev server smoke, build + typecheck -->



## Task Plan: Add Dedicated "Suggest" Panel Tab to UI

### Goal

Provide a dedicated "Suggest" tab in the Insight Panel and Toolbar alongside Explain, Review, Test, and Profile, allowing users to view, trigger, copy, and apply inline/block suggestions with full streaming status and diff/replacement capabilities.

### Steps

1. **Update** `plan.md`: Record this feature request and technical tasks in `plan.md`.
2. **Update Store (**`src/lib/codesense/store.ts`**)**:
  - Expand `panelTab` type to `"explain" | "review" | "suggest" | "test" | "complexity"`.
  - Add `suggest: Insight` state to store.
  - Wire `runSuggestManual` or adapt manual triggering of `suggest` to stream directly into `state.suggest` while keeping inline ghost completions working.
  - Add abort controller for `suggest` tab stream.
3. **Update UI Components**:
  - `src/components/editor/insight-panel.tsx`: Add `Suggest` tab button with icon (e.g. `Sparkles` or `Lightbulb`), `SuggestBody` component with "Apply completion" and diff preview, copy button, feedback buttons.
  - `src/components/editor/toolbar.tsx`: Add `Suggest` action button with keyboard hint/tooltip.
  - `src/components/editor/command-palette.tsx`: Add `Suggest completion` command item.
4. **Verification**:
  - Run type checks / tests (`npx vitest run`).
  - Smoke test via browser or dev server.

---

# ---Fixes of P1-P2 work ----

### Problem Analysis & Diagnosis

1. **Client does not forward API Key**: `streamCodesense` in `src/lib/codesense/stream.ts` posts to `/api/codesense` with only `{"Content-Type": "application/json"}`, omitting the stored API key (`X-Codesense-Key` / `x-api-key`).
2. **Gemini Streaming format is not transformed to SSE**: Upstream returns Gemini-formatted SSE `candidates[0].content.parts[0].text`, but the server passes it straight to `mapOpenAiStream` which only parses OpenAI delta objects, dropping all Gemini text.
3. **Demo Mode fallback missing in React gateway**: When no server env key or client key is provided, the API endpoint throws `503 AI_UNAVAILABLE` instead of streaming `demoResponse`.
4. **Health & Status Bar out of sync**: The status bar only checks `aiAvailable` and doesn't display `Got API Key` (green dot) or `Demo mode` (orange/tan dot) with the detected provider label (e.g. Google Gemini).


### Tasks

- [x] 1. **Update provider.ts**:
  - Add Gemini SSE stream mapper (`mapGeminiStream`) and Anthropic stream mapper (`mapAnthropicStream`).
  - Route upstream SSE through provider-specific stream transformers.
  - Fix Gemini endpoint URL (`streamGenerateContent?alt=sse`) and request schema.
  - Implement full streaming demo mode fallback in `handleCodesense` when no key is present instead of returning 503.
  - Update `healthResponse` to accept key headers and return provider details.
- [x] 2. **Update stream.ts & store.ts**:
  - Decrypt and send `X-Codesense-Key` and `X-Codesense-Provider` on both `fetchAiHealth` and `streamCodesense`.
  - Re-probe health whenever the user saves or clears an API key in Settings.
- [x] 3. **Update Status Bar & Signal Indicator**:
  - Display green signal dot with "Got API Key" + detected provider name (e.g., "Got API Key � Google Gemini") when a key is present.
  - Display orange/tan signal dot with "Demo mode" when running in demo mode.
  - Keep active streaming state, token counts, and error toasts intact.
- [x] 4. **Testing & QA Verification**:
  - Run `npm test` to ensure no regression.
  - Verify demo mode in browser on `http://localhost:8080/` for Explain, Review, Suggest, Test.
  - Verify with Gemini API key: verify green signal dot, accurate provider label, and live LLM streaming response.

-------

# --------New Plan generated by gemini 3.8 flash-medium---------------

## Production-Ready Roadmap: Beyond MVP to Enterprise-Grade CodeSense

This roadmap defines the architectural, functional, security, and observability milestones required to elevate CodeSense from an interactive developer tool to a hardened, enterprise-grade, production-ready GenAI code intelligence platform.

---


### Phase 3: Enterprise Provider Flexibility & Local AI Engine (P3 - Q4 2026)

#### 3.1 Local & Offline Model Support (Ollama & vLLM Integration)

- **Problem**: Developers in privacy-sensitive or air-gapped environments cannot transmit proprietary code to third-party cloud APIs.
- **Goal**: First-class support for local LLM runtimes (Ollama at `http://localhost:11434` or vLLM/LM Studio).
- **Tasks**:
  - Add Local Provider option in Settings with customizable base URL and model selector (e.g., `codellama`, `qwen2.5-coder`, `deepseek-coder`).
  - Implement streaming OpenAI-compatible client endpoint adapter without requiring external API keys.
  - Implement local connectivity health ping and fallback detection.


#### 3.2 Granular Model Selection & Model Switching Per Mode

- **Goal**: Enable developers to configure distinct models for different tasks:
  - Fast, low-latency model for **Suggest** (e.g., `gemini-2.5-flash` or `gpt-4o-mini`).
  - Deep-reasoning, high-parameter model for **Review** & **Security Audit** (e.g., `claude-3-5-sonnet` or `gemini-1.5-pro`).
- **Tasks**:
  - Add per-mode model override preferences in Settings sheet.
  - Extend `CodesenseRequest` and `callUpstream` to honor per-mode model targets.


#### 3.3 Interactive Key Validator & Latency Telemetry Ping

- **Goal**: Provide instant feedback when adding API keys, avoiding runtime failures mid-edit.
- **Tasks**:
  - Add a "Test Connection" button in the Settings sheet next to the API Key input.
  - Test the key with a minimal 1-token query, measuring exact round-trip ping time (latency in ms) and confirming quota/permission status.

---


### Phase 4: AST-Driven Deep Code Intelligence & In-Editor Lint Diagnostics (P4 - Q1 2027)

#### 4.1 In-Editor Monaco Squiggles & Inline Code Actions

- **Goal**: Render review findings directly on the code lines inside Monaco editor rather than keeping them solely in the right panel.
- **Tasks**:
  - Convert `ParsedReview.risks` directly into Monaco editor markers (`monaco.editor.setModelMarkers`).
  - Render color-coded squiggles (Red = Critical/High, Yellow = Medium, Blue = Low/Info) under affected lines.
  - Implement Monaco Code Action Provider (`registerCodeActionProvider`) so hovering over a squiggle reveals "CodeSense: Apply suggested fix" lightbulb.


#### 4.2 Reviewer Personas & Context Tuning

- **Goal**: Allow users to tailor review focus depending on project stage.
- **Personas**:
  - **Staff Architect**: Focuses on design patterns, modularity, abstraction boundaries, and backward compatibility.
  - **Security Auditor (OWASP Top 10)**: Focuses strictly on sanitization, authorization bypasses, secrets, and injection vectors.
  - **Performance & Concurrency Specialist**: Focuses on memory churn, algorithmic bottlenecks, deadlocks, and race conditions.
  - **Pedagogical Mentor**: Explains the underlying *why* with diagrams and step-by-step guidance.
- **Tasks**:
  - Persona selector dropdown in Toolbar/Settings.
  - Dynamically prepend system persona prompt templates in `prompts.ts`.


#### 4.3 Git & GitHub / GitLab Integration

- **Goal**: Bridge CodeSense directly with production version control workflows.
- **Tasks**:
  - "Generate PR Summary & Description" action analyzing diff between current file and git base.
  - "Copy as GitHub PR Review Comment" with formatted markdown diff blocks and suggested change tags (```suggestion).
  - Ability to import directly from a public GitHub file URL or Gist.

---


### Phase 5: Production Hardening, Resiliency & Observability (P5 - Q1 2027)

#### 5.1 Enterprise Caching & Cost Optimization Layer

- **Goal**: Drastically reduce token usage, costs, and latency for identical or repeatedly inspected code blocks.
- **Tasks**:
  - Implement SHA-256 semantic hash caching on `(model, mode, snippet_hash)`.
  - Cache responses in browser IndexedDB (client cache) and in-memory LRU on the gateway.
  - Instant cache hits (0ms TTFT, $0.00 cost) with a subtle "Cached" badge in the status bar.


#### 5.2 Resilient Multi-Provider Automatic Failover

- **Goal**: Zero-downtime availability for developers.
- **Tasks**:
  - If a primary provider (e.g., Anthropic or OpenAI) experiences a 5xx outage or rate limit (429), automatically fail over to a configured secondary provider (e.g., Gemini or xAI).
  - Seamless fallback notification toast: *"Anthropic rate-limited; automatically completed via Google Gemini."*


#### 5.3 Full OpenTelemetry (OTel) & Audit Logging

- **Goal**: Production readiness for self-hosted or SaaS deployment.
- **Tasks**:
  - Structured JSON logs for all gateway interactions with zero snippet/key logging (strict data privacy guarantee).
  - OpenTelemetry traces tracking gateway TTFT, chunk duration, and provider latency percentiles (p50, p95, p99).
  - Prometheus metrics endpoint (`/metrics`) exporting active streams, token throughput, and error rates.

---

### Phase 6: Production Infrastructure & Distribution (P6 - Q2 2027)

#### 6.1 Containerization & Production Helm / Docker Stack

- **Tasks**:
  - Production multi-stage `Dockerfile` (distroless/Alpine Node runtime, non-root user, optimized production build).
  - `docker-compose.yml` for single-command full-stack spin-up (React frontend + API Gateway + local Ollama container).
  - Kubernetes manifests & Helm chart with horizontal pod autoscaling (HPA) based on active SSE connection counts.


#### 6.2 VS Code & JetBrains Companion Extensions

- **Goal**: Meet developers directly in their daily IDE workflows while using the same CodeSense intelligence backend.
- **Tasks**:
  - Lightweight VS Code extension wrapping CodeSense's streaming gateway.
  - Share the same settings, encrypted BYOK credentials, and custom personas.

---


# --------- UI improvements after P1-P2 Done.  date: 25/10/26----

### 1. Comprehensive UI/UX Audit & Observations (Current Flaws)

#### 1.1 Header & Toolbar Issues

- [x] 1. **Search Icon Misplacement & Floating Alignment**
  - Currently, the `CommandPalette` search icon is placed between `<Toolbar />` and the split panel in `app-shell.tsx`, causing it to float oddly in the center of the screen above the file tabs.
  - *Fix*: Move the Search button inside the Toolbar's right-side action group, placed cleanly in between the **Context Files** button and the **Settings** gear icon with a polished `Ctrl+K` badge.

- [x] 2. **"N files in context" Cluttered Text Button**
  - Currently displays full text: `"5 files in context"`, creating visual clutter in the toolbar.
  - *Fix*: Replace the bulky text button with a clean **Context Layers icon with a subtle numeric pill badge** (e.g. icon + small `5` badge).
  - *Fix*: Clicking this button opens an interactive **Dropdown Menu / Popover** displaying the list of active background context files (names, language, size, and per-file inclusion checkboxes or preview).

- [x] 3. **Action Button Redundancy & Cognitive Load**
  - The toolbar at the top displays **Explain, Review, Suggest, Test, Profile**, and immediately below it, the Insight Panel header duplicates **Explain, Suggest, Review, Test, Profile**.
  - *Fix*: Visually delineate the top actions (e.g., as primary run actions or keyboard shortcuts) vs. the right side tabs (navigation/views), or give the active panel tab clear visual synchronization with the triggered action.

#### 1.2 Settings Sidebar / Sheet Flaws

- [x] 1. **Provider Input Field Polish**
  - Changed placeholder from `sk-…` → `Enter Gemini, OpenAI, Claude, or xAI key…`
  - Added client-side provider auto-detection chip/badge inside the input field (Gemini `AIza…`, Anthropic `sk-ant-…`, xAI `xai-…`, OpenAI default)
  - Added password masking with Eye/EyeOff toggle for show/hide

- [x] 2. **Missing Live Key Connection Test**
  - Saving a key gives a toast, but doesn't show connection latency or ping status in the settings sheet.
  - *Fix*: Add a **"Test Key"** button that displays instant round-trip latency (e.g. `? Connected to Google Gemini (142ms)`).

- [x] 3. **Settings Grouping & Density**
  - The settings toggles are plain text switches. Modern production tools (like VS Code Web, Cursor, Linear) use rounded card containers with subtle borders and clear section icons.

#### 1.3 Main Editor & File Tabs

- [x] 1. **File Tabs Polish**
  - Add language/file icons (TypeScript, Python, Go, JS, Rust, Java icons) next to filenames.
  - Add an active indicator bar (top or bottom accent border) to make the active tab distinctly pop.

- [x] 2. **Insight Panel Empty States & Onboarding**
  - Replace plain text empty states with modern, beautifully styled empty state cards featuring subtle gradients, action shortcuts, and keybindings.

#### 1.4 Deep Dive: Additional High-Impact UI & Settings Sidebar Polish

##### A. Settings Sidebar / Sheet Modernization

- [ ] 1. **Provider Selector Dropdown with Auto-Detect Default** (Ignore this point for now)
  - Rather than forcing pure regex auto-detection on prefixes, provide a segmented toggle or dropdown: `[Auto-Detect | Gemini | OpenAI | Claude | Grok | Custom/Local]`.
  - Allows users with custom OpenAI-compatible proxies (e.g. OpenRouter, Ollama, LM Studio, vLLM) to point to custom base URLs.

- [ ] 2. **Live Connection Status & Quota/Rate Limit Card** (Ignore this point for now)
  - In Settings under the key input, display a live diagnostics card showing:
    - Provider status dot & detected tier (e.g., *Google Gemini 2.5 Flash – Active*).
    - Live round-trip ping time (e.g., *Latency: 98ms*).
    - Requests remaining in the current rate limit bucket (*e.g. 58 / 60 requests remaining*).

- [x] 3. **Theme Customizer (Dark / Light)**
  - Theme switching is no longer buried in the command palette.
  - Added a Dark/Light toggle (Moon/Sun icons) as an Appearance row inside the Settings sheet body � header kept clean (title + close only) � with live preview via `document.documentElement.dataset.theme`.
  - Trimmed `Settings.theme` to `"dark" | "light"` (default: Dark); removed Dracula / Nord / Midnight OLED variants and their CSS overrides.

- [ ] 4. **Debounce Visual Feedback Slider with Presets**
  - Rather than just a raw millisecond slider, add quick presets:
    - `Fast (300ms)` - for snappy typing and quick ghost suggestions.
    - `Balanced (600ms - Default)` - optimal balance of cost and speed.
    - `Relaxed (1000ms)` - saves API tokens and avoids frequent re-triggers.

- [ ] 5. **Per-Mode Toggle Controls & Token Budget Limits**
  - Allow users to set max output length per mode (e.g., Concise vs Detailed explanations) directly from Settings.

##### B. Editor Canvas & Insight Panel Production Polish

- [ ] 1. **Insight Panel Streaming Skeleton & Shimmer Polish**
  - Replace the generic text *"Reading the snippet"* with an animated gradient pulse skeleton simulating markdown paragraphs and diff lines while waiting for the first token.

- [x] 2. **Synchronized Tab Order Between Toolbar and Insight Panel**
  - Ensure the toolbar action buttons and insight panel tabs follow the exact same logical workflow order:
   `Explain -> Review -> Suggest -> Test -> Profile`.

- [ ] 3. **Copy & Export Action Cluster in Insight Panel**
  - Add a quick action toolbar on the top-right of the active insight panel:
    - **Copy Raw Text / Markdown** with instant checkmark feedback.
    - **Export to File** (`.md` review report or `.test.ts` unit test file).
    - **Clear Panel** to return to clean state.

- [ ] 4. **Monaco Status Pill & Mini Breadcrumbs**
  - Right above the editor, show a lightweight breadcrumb bar: `src > components > debounce.js > debounce()`.
  - Indicates current function or class scope under the cursor.

- [ ] 5. **Floating "Diff Applied" Toast with Undo Option**
  - When a user applies a refactor or suggestion, display an interactive toast with an instant `[Undo Change]` button that triggers Monaco undo stack.

---

### 2. Actionable Implementation Tasks

- [x] **Task 1: Relocate Search to Toolbar Action Group**
  - Moved `<CommandPalette />` out of the middle split bar in `app-shell.tsx` into `toolbar.tsx`.
  - Positioned between the Context Files button and Settings icon with an aesthetic `Ctrl+K` keyboard shortcut pill.

- [x] **Task 2: Context Files Compact Icon + Dropdown Popover**
  - In `toolbar.tsx`, replace the text button `5 files in context` with an icon-only button (`<Layers />`) with a floating counter badge.
  - Implemented a clean Dropdown/Popover showing:
    - Context status title (`Active Background Context (N files)`).
    - List of included file tabs with file name, language badge, and character count.
    - Quick toggle to enable/disable multi-file context directly from the dropdown.

- [x] **Task 3: Modernize Settings Sheet (Production Polish)**
  - Add provider logo badges (Gemini, Anthropic, OpenAI, xAI) dynamically detected as the user types their key.
  - Add an inline "Test Key" ping action that verifies the key and shows ping latency in milliseconds.
  - Restructure settings into card-style sections (`Modes`, `Performance`, `AI Provider`).

- [x] **Task 4: File Tabs & Editor Chrome Enhancement**
  - Add active tab accent bar and language-specific colored dots or badges to tab items in `file-tabs.tsx`.
  - Enhance visual hierarchy of status bar and split panel resizer handle.

- [x] **Task 5: Settings Sheet Security & Masking**
  - Add password masking (`type="password"`) with an Eye toggle button.
  - Add "Clear Key" with confirmation dialog to prevent accidental deletion.

- [ ] **Task 6: Live Provider Diagnostics Card in Settings**
  - Render an active status chip showing detected model, ping latency, and rate-limit remaining.

- [x] **Task 7: Debounce Presets**
  - Add quick preset pills (`Fast (300ms)`, `Balanced (600ms)`, `Relaxed (1000ms)`) alongside the slider.

- [x] **Task 8: Insight Panel Export & Quick Actions Bar**
  - Add Copy, Export to Markdown, and Clear buttons directly inside the active insight view header.

- [x] **Task 9: Harmonize Toolbar & Insight Tab Order**
  - Standardize on: `Explain` -> `Review` -> `Suggest` -> `Test` -> `Profile` across both panels.
