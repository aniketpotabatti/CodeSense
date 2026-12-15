---
name: testing
description: Diagnose tests, browser checks and clean builds in the CodeSense repository.
---

# CodeSense Testing

Follow docs/verification.md. Reproduce the failure with the narrowest test, then run npm test. Tests start in a temporary directory. Resolve fixtures relative to the test file. Read consoleErrors and pageErrors in both browser verdicts, inspect screenshots and exercise changed controls. Report any unverified behavior.
