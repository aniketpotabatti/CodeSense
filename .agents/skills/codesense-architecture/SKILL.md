---
name: codesense-architecture
description: Trace changes across the editor, store and API gateway in the CodeSense repository.
---

# CodeSense Architecture

Read docs/architecture.md. Follow the triggering action from src/components/editor through src/lib/codesense/store.ts and stream.ts to src/routes/api. Keep request validation on the server and UI state in the store. Test manual and automatic triggers, including switching files during a response. Review docs/platform.md for build changes.
