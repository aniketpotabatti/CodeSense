![CodeSense — Explain. Review. Suggest.](public/head-image.jpg)

# CodeSense

**Explore unfamiliar code, review a file, and draft tests in a browser-based editor.**

I built CodeSense to keep a question about code next to the code itself. Select a function to get an explanation, inspect a suggested change in a diff, or check which branches make a function harder to follow. The editor stays open beside the results.

[Quick start](#quick-start) · [How it works](#how-it-works) · [Architecture](docs/architecture.md) · [Roadmap](docs/roadmap.md) · [Changelog](CHANGELOG.md)

## Quick start

Use **Node.js 22.17 or later in the 22.x series** and npm. CodeSense serves Monaco, its workers and fonts locally. After the first online visit finishes caching the production app, reopen `/` on the same origin to edit, switch languages and run **Profile** offline. Use HTTPS or localhost. AI requests pause until you reconnect. Clearing site data removes the cache and local drafts.

```sh
git clone https://github.com/aniketpotabatti/CodeSense.git
cd CodeSense
npm ci
npm run dev
```

Open [localhost:8080](http://localhost:8080). You can try the app without an account, database, or API key.

### Work with your own files

Open **File explorer** beside the tabs or press Ctrl/Cmd+Shift+E. Choose **Open files** or **Folder**, or drop files onto the editor. Select **New file** and enter a path such as `src/main.ts` to create folders. Search by path or source text to jump to a matching line.

- **Save** with Ctrl/Cmd+S to mark your browser draft saved. Your original files on disk stay unchanged. Drafts, including unsaved changes, are stored in the current browser, subject to its storage quota.
- **Manage tabs** with right-click or Shift+F10. Double-click to rename, middle-click to close, and drag within the pinned or unpinned group to reorder. Reopen a closed file from the explorer and recover deleted copies under **Trash**.
- **Import limits** are 150 workspace entries including samples and trash, 1 MB per input file, and 1.5 million UTF-16 code units across imported and existing text. Non-UTF-8 files, duplicate paths, common secrets and generated folders are skipped. Review the files you select before importing.
- **Local files** stay out of automatic AI requests and background context. Choosing an AI tool manually can send code to your provider. Profile runs locally.

### Try the retry example

![CodeSense showing the TypeScript retry example in Monaco beside its local complexity report](public/codesense-profile.png)

1. Open `retry.ts` and click **Profile**. The report scores `withRetry` at 6 for cyclomatic complexity and `sleep` at 1. Trace the loop and the early exit to see where those extra paths come from.
2. Select the `catch` block and click **Explain**. Look for the condition that stops another retry even when attempts remain.
3. Click **Review** to inspect the file, then **Test** to download a test draft. One useful case to check is whether a failed task stops immediately when `shouldRetry` returns `false`.

**Demo mode** streams sample responses for the AI tools. Connect a provider for answers based on your code. **Profile** always analyzes the current file locally, including in demo mode.

## Editor tools

| Tool | What you can do |
| --- | --- |
| **Explain** | Select a block or use the code around the cursor. Press `Ctrl/Cmd + E` to request an explanation. |
| **Review** | Read a summary, walkthrough, and risks by severity. Preview a proposed refactor in a diff before applying it. |
| **Suggest** | Pause while typing to see an inline completion. Press `Tab` to accept it. |
| **Test** | Inspect generated test cases and download the source file. Review and run it in your own test environment. |
| **Profile** | Inspect cyclomatic complexity, nesting depth, and estimated time and space complexity. Treat the estimates and warnings as heuristics. Confirm performance with benchmarks. |

Use `Ctrl/Cmd + K` for the command palette. In **Settings**, choose whether `Ctrl/Cmd + S` triggers a review, test generation, or both. You can also adjust the delay before automatic requests and choose whether other open files contribute context.

## How it works

CodeSense uses **React 19**, **TypeScript**, and **Monaco Editor** for the interface. **Zustand** manages editor state, **IndexedDB** stores local history, and **TanStack Start** handles server requests.

```mermaid
flowchart LR
    Editor[Monaco editor] --> Store[Editor state]
    Store -->|Profile| Local[Local complexity analysis]
    Store -->|Snippet and optional context| API[CodeSense API]
    API -->|Live request| Provider[Selected AI provider]
    API -->|No key| Demo[Demo responses]
    Provider --> Stream[Server-sent events]
    Demo --> Stream
    Stream --> Panel[Insight panel]
    Local --> Panel
```

- **Selecting context.** The [snippet builder](src/lib/codesense/snippet.ts) extracts code near the cursor and estimates its token cost. Explain and Review can include up to five additional open files.
- **Streaming responses.** The [API route](src/routes/api/codesense.ts) validates requests with Zod and applies rate limits. The [provider adapter](src/lib/codesense/provider.ts) handles differences between providers so the editor can consume a common stream.
- **Making output usable.** Separate parsers turn [reviews](src/lib/codesense/parse-review.ts) and [tests](src/lib/codesense/parse-test.ts) into structured results. The [profiler](src/lib/codesense/complexity.ts) runs in the browser without a model call.

## Connect an AI provider

Open **Settings → AI Provider**, enter a key, select **Test Key**, then **Save key**. Testing a key makes a small live request. Alternatively, configure a provider in the server environment before starting the app.

| Provider | Server environment variable |
| --- | --- |
| Google Gemini | `GEMINI_API_KEY` or `GOOGLE_API_KEY` |
| Anthropic | `ANTHROPIC_API_KEY` |
| OpenAI | `OPENAI_API_KEY` |
| xAI | `XAI_API_KEY` |

A key entered in the browser takes precedence over server credentials. CodeSense stores encrypted key data in local storage and keeps the decryption key in memory. After reloading the page, re-enter the key to use it again.

> [!IMPORTANT]
> Live requests send code through the CodeSense server to the selected provider. Check **Include open files as context** before working with private code. Keep credentials out of Git and public `VITE_` variables. **Clear key** removes the browser credential. A configured server key can still enable live requests.

## Development

| Command | Purpose |
| --- | --- |
| `npm test` | Run application and tooling tests using the Node.js test runner. |
| `npm run typecheck` | Check TypeScript without emitting files. |
| `npm run lint` | Run ESLint. |
| `npm run build` | Build the Vercel output. The migration step runs when `DATABASE_URL` is configured. |
| `npm run preview` | Serve the production build on port 8081. |
| `npm run smoke` | Check the running development app at desktop and mobile sizes. |

Browser checks use Playwright. Install Chromium with `npx playwright install chromium` or set `BROWSER_CHANNEL=chrome` to use an existing Chrome installation. See the [verification guide](docs/verification.md) for production comparisons and download checks.

## Project notes

- [Architecture](docs/architecture.md) and [platform dependencies](docs/platform.md) describe the current implementation.
- [Roadmap](docs/roadmap.md), [feature proposals](docs/features.md), and the [MLOps proposal](docs/mlops.md) cover future work.
- [Contributor guide](AGENTS.md) and [release process](docs/release.md) explain how to work on the project.

Built by [Aniket Potabatti](https://github.com/aniketpotabatti) · [MIT License](LICENSE)
