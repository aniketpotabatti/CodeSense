---
name: monaco-editor
description: Change editor models, completions and diff handling in the CodeSense repository.
---

# Monaco Editor

Follow monaco-pane.tsx and the store. Preserve file identity and undo history. Dispose listeners on unmount and cancel stale completions on edits. Wait for .monaco-editor to be visible. Verify Tab acceptance, ordinary indentation, file switching, resize and diff cancellation. Check the console for worker, font or CDN errors.
