# CodeSense — local bug memory

Reported/fixed bugs are tracked here so they are not re-investigated or re-reported.

| Date       | Location & root cause                                                                                                                                                                                                   | Status |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 2026-09-24 | `server.cjs` → `streamLLM()`: the `geminiKey` declaration was duplicated/lost while editing, so `if (geminiKey)` referenced a non-declared binding (SyntaxError, then ReferenceError on every request). Declared exactly once; verified with a local SSE smoke check (demo stream completes). | Fixed  |
