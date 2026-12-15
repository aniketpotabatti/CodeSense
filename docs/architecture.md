# CodeSense architecture

## Request flow

1. Monaco sends selections, edits and save events to the editor store in src/lib/codesense/store.ts. Settings control automatic triggers and the delay between edits and requests.
2. The store selects the relevant snippet and optional file context. The server validates the request and applies limits before calling the selected provider.
3. The provider adapter streams output to the client through server-sent events. With no configured key, demo mode returns sample responses.
4. The insight panel renders explanations, reviews, suggestions and generated tests. Review and test parsers handle structured output. The complexity profiler runs locally.
5. Applying an edit goes through the diff dialog. Browser storage holds preferences and IndexedDB stores history. Clearing a displayed result preserves history.

## Configuration and deployment

Use config/app-env.json for public defaults. Explicit process variables win. Never put provider secrets in client flags.

The production build targets the Vercel Nitro preset. Keep public install assets and server middleware in the checkout. The database migration step skips when DATABASE_URL is absent. Run production checks without live credentials unless intentionally testing a connected environment.

## Boundaries

The AWS infrastructure and extension in [the MLOps proposal](mlops.md) are future work. The current deliverable is the web editor. Provider keys used for live requests travel through the server. Review source and context before sending private code to a provider.

## API reference

| Endpoint | Behavior |
| --- | --- |
| GET /api/codesense | Reports gateway health and active provider information. |
| POST /api/codesense | Accepts the mode, language, snippet and optional cursor context. Streams results as server-sent events. |
| POST /api/review and POST /api/detect | Compatibility routes that delegate to the same gateway. |
| POST /api/test-key | Checks an explicitly supplied provider credential with a small live request. |

The client supplies a browser key in the X-Codesense-Key and x-api-key headers. Never include those headers in diagnostics. Handle HTTP 429 by respecting Retry-After.

## Deployment dependencies

The web build uses the hosted install integration, including the preview bridge and PWA middleware. The install guide uses the CodeSense favicon and Apple touch icon. The manifest is served at /manifest.webmanifest. The local .grok directory is optional and ignored. Its configuration is never loaded. The original managed preview controls attribution in project settings.
