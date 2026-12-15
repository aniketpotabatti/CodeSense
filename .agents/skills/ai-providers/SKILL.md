---
name: ai-providers
description: Change provider detection, keys or streaming adapters in the CodeSense repository.
---

# AI Providers

Compare provider.ts, stream.ts and apiKeyMiddleware.ts in src/lib/codesense with settings and the test-key route. Honor explicit provider selection. Preserve the no-key demo. Never log keys or source. Use fake keys and mocked responses to test fragmented events, upstream errors, cancellation and timeouts in provider.detect.test.ts and stream.test.ts.
