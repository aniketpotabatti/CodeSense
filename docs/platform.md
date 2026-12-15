# Platform integration audit

| Area | Current dependency | Project decision |
| --- | --- | --- |
| Build flags | config/app-env.json and explicit process variables | Only public VITE_ strings are loaded. Process variables take precedence. The ignored .grok directory is never consulted. |
| Contributor tools | .agents/skills and AGENTS.md | Eight project skills replace the workspace instructions. The original references stay local. |
| Preview | Vite, Node and Playwright | Managed previews communicate over a checkout-specific Windows pipe or Unix socket. No port scanning or process-tree termination is needed. |
| Build output | TanStack Start and Nitro with the Vercel preset | Keep server/middleware and the PWA plugin registered. Preview the generated output after each build. |
| Install and sharing | public/apple-touch-icon.png, public/favicon.svg, scripts/grok-pwa-*, public/og.jpg and src/lib/og/site.json | Include assets and middleware in Git. CodeSense owns its title and card. The hosted service manages attribution in project settings. |
| Embedded preview | PreviewHostBridge and allowed host origins | Preserve the bridge for managed previews. A standalone editor can start without a host. |
| Authentication and connected data | src/lib/auth and src/lib/app-data | Hosted auth and connector helpers remain for compatibility. Authentication is disabled by default. Independent account support would require its own design and tests. |
| Model gateway | src/lib/codesense/provider.ts | xAI remains an optional model provider alongside Gemini, Anthropic and OpenAI. Keyless demo mode is available. |
| Editor assets | Browser fetches Monaco assets from a CDN | A clean deployment still requires network access. Verify font and worker loading in the browser. |
| CI | .github/workflows/release.yml | Use a read-only verification job. The former experimental external AI review workflow is excluded. |

The remaining hosted integrations are intentional. An independent production preview does not establish that a cloud deployment, login or external model request works.
