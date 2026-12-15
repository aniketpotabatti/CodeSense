# Verification

Use Node 22.17 or later in the 22.x line. Start from a checkout with no local overrides or provider credentials. Run each check separately and stop on a nonzero exit.

1. Run npm ci, npm test, npm run typecheck, npm run lint and npm run build. The build runs migrations if DATABASE_URL is set. Leave it unset for release checks.
2. Start npm run dev and run npm run smoke. Playwright uses Chromium by default. Set BROWSER_CHANNEL to chrome for installed Chrome. Keep screenshot output inside screenshots/.
3. Run npm run preview:restart, then run the comparison below. Set CODESENSE_PREVIEW_PORT if 8081 is already in use and adjust the comparison URL accordingly.

    npm run smoke -- http://127.0.0.1:8081 screenshots/codesense-built.png --baseline screenshots/codesense-preview.json

4. Review both JSON verdicts and the four screenshots. Confirm the editor displays code, the mobile controls fit, the console is clean and the comparison has no unexplained differences. Exercise actions affected by the change. Check the command palette, theme, export and mobile insights using node scripts/editor-flow.mjs against a keyless dev server.
5. Stop the managed preview with npm run preview:stop. A preview manually started with npm run preview remains under the original terminal’s control.

## Clean checkout

Use only tracked files plus the proposed release additions. Confirm no ignored local configuration or existing dependencies were copied. Install dependencies from the lockfile. Use the same checks as above. A local production preview verifies the generated build. Cloud deployment and live provider tests are separate checks.
