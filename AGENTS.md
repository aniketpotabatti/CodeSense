# CodeSense contributor guide

CodeSense is a React 19 and TanStack Start code editor. Read README.md and docs/architecture.md first. Use docs/roadmap.md for priorities and docs/release.md for release steps.

Use the relevant project skill in .agents/skills. See docs/platform.md for the integration audit and docs/verification.md for test steps.

## Development

- Use Node 22.17 or later in the Node 22 line. Install with npm ci. Start with npm run dev. Keep the development port at 8080 and the preview port at 8081.
- Use the npm scripts so development, build and preview resolve identical client flags. Keep startup.sh idempotent.
- Keep components under src/components/editor and shared behavior in src/lib/codesense. Use the existing design tokens and accessible controls. Verify narrow and wide layouts.
- Keep provider credentials on the server or in the existing user key flow. Never log keys, prompts or source code. Only public flags belong in config/app-env.json.
- Preserve the keyless demo. Keep account and database features disabled unless explicitly requested.
- Preserve the hosted preview bridge, install assets, middleware and branding integration. Manage hosted attribution through project settings.
- Keep compatibility files local. Do not introduce dependencies on a developer’s absolute paths.

## Verification

- Run npm test, npm run typecheck, npm run lint and npm run build. Check the actual exit status.
- Run npm run smoke against the development app and the production preview as described in README.md. Inspect both screenshots and verify affected interactions.
- Record work in progress under Unreleased. When a set of improvements is complete and verified, update package.json and both root versions in package-lock.json, then move its notes into a dated CHANGELOG.md section. Keep Unreleased available. Use the next sequential patch version unless the user specifies a release version. Roadmap numbers are proposals. Leave commits and tags to the user unless explicitly requested.
