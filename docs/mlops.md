# CodeSense — Production MLOps Edition

### Real-time Code Explanation · Feedback · Completion · Dual-Target (VS Code + Web)
### MLOps Layer: CI/CD · Observability · Model Registry · A/B Testing · Auth

> **Author:** Aniket Potabatti | **Status:** Active | **Cloud:** AWS | **Timeline:** 8 Weeks

---

## 1. Project Brief

**CodeSense** is a production-grade, dual-target GenAI integration that captures code on keystroke or save events and streams snippets to an LLM API. It provides three live capabilities simultaneously, backed by a full MLOps infrastructure layer for reliability, observability, and controlled experimentation.

| Capability  | Trigger                  | Output                              |
| ----------- | ------------------------ | ----------------------------------- |
| **Explain** | Keystroke / selection    | Inline natural-language explanation |
| **Review**  | On save                  | Structured feedback panel           |
| **Suggest** | Pause / idle (debounced) | Inline ghost-text completion        |

**What makes this production-grade vs. portfolio-grade:**
- Every LLM call is traced, logged, and measured
- Model provider changes go through a registry and canary rollout — not a config edit
- Auth gates every API call — no anonymous usage
- Deployments are automated, tested, and rollback-capable
- System health is visible in a live dashboard, not just terminal logs

---

## 2. Full System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        EDITOR LAYER                             │
│  ┌──────────────────────┐     ┌───────────────────────────┐     │
│  │   VS Code Extension  │     │   Web Editor (Monaco)     │     │
│  │  (TypeScript / VSIX) │     │  (React + Monaco Editor)  │     │
│  └──────────┬───────────┘     └──────────┬────────────────┘     │
│             └─────────────┬──────────────┘                      │
│                           ▼                                     │
│              ┌────────────────────────┐                         │
│              │   Event Capture Layer  │                         │
│              │  • debounce (300ms)    │                         │
│              │  • cursor context      │                         │
│              │  • language detection  │                         │
│              └────────────┬───────────┘                         │
└───────────────────────────┼─────────────────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────────────────┐
│                      AUTH LAYER (NEW)                             │
│                                                                   │
│   AWS Cognito User Pool → JWT validation on every request         │
│   API Gateway Authorizer → rejects unauthenticated calls          │
│   Per-user rate limit keys → tied to Cognito sub claim            │
└───────────────────────────┬───────────────────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────────────────┐
│                   GATEWAY / MIDDLEWARE (AWS Lambda + API GW)      │
│                                                                   │
│   ┌──────────────────────────────────────────────────────────┐    │
│   │                   Prompt Router                          │    │
│   │  classify intent → explain / review / suggest            │    │
│   │  inject context (lang, cursor line, snippet size)        │    │
│   │  select system prompt template from SSM Parameter Store  │    │  ← prompts are config, not code
│   └───────────────────────┬──────────────────────────────────┘    │
│                           │                                       │
│   ┌──────────────────┐    │    ┌───────────────────────────────┐  │
│   │  Rate Limiter    │    │    │   Token Budget Guard          │  │
│   │  (per Cognito    │◄───┘    │   (max ~800 tokens/req)       │  │
│   │   user sub)      │         └───────────────────────────────┘  │
│   └──────────────────┘                                            │
│                                                                   │
│   ┌──────────────────────────────────────────────────────────┐    │
│   │              Model Registry Client (NEW)                 │    │
│   │  Reads active model config from DynamoDB registry table  │    │
│   │  Resolves: provider, model_id, traffic_split, version    │    │
│   └───────────────────────┬──────────────────────────────────┘    │
└───────────────────────────┼───────────────────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────────────────┐
│                      LLM API LAYER                                │
│                                                                   │
│   Resolved at runtime from Model Registry — not hardcoded         │
│                                                                   │
│   ┌─────────────────────┐        ┌─────────────────────────────┐  │
│   │  Anthropic Claude   │        │   OpenAI GPT-4o-mini        │  │
│   │  claude-haiku-4-5   │        │   (canary / fallback)       │  │
│   └─────────────────────┘        └─────────────────────────────┘  │
│                                                                   │
│   Traffic split controlled by registry (e.g. 90/10 canary)       │
│   Streaming: always on                                            │
└───────────────────────────┬───────────────────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────────────────┐
│                  OBSERVABILITY LAYER (NEW)                        │
│                                                                   │
│   Every LLM call emits a structured trace event:                  │
│   {request_id, user_id, mode, model, latency_ms,                  │
│    input_tokens, output_tokens, status, provider}                 │
│                                                                   │
│   ┌────────────────┐   ┌──────────────────┐   ┌────────────────┐  │
│   │  AWS CloudWatch│   │  AWS X-Ray       │   │  S3 Log        │  │
│   │  Metrics/Alarms│   │  Distributed     │   │  Archive       │  │
│   │  (p50/p95/p99) │   │  Tracing         │   │  (audit trail) │  │
│   └────────────────┘   └──────────────────┘   └────────────────┘  │
│                                                                   │
│   Grafana Dashboard (via CloudWatch source):                      │
│   • Latency by mode and provider                                  │
│   • Token usage and cost per user                                 │
│   • Error rate by type (TIMEOUT / RATE_LIMIT / TOKEN_EXCEEDED)    │
│   • A/B experiment metrics (explain quality score by model)       │
└───────────────────────────┬───────────────────────────────────────┘
                            │
                            ▼
┌───────────────────────────────────────────────────────────────────┐
│                    RESPONSE RENDER LAYER                          │
│                                                                   │
│  VS Code:  WebviewPanel + InlayHints + GhostText API              │
│  Web:      React streaming panel + Monaco InlineCompletion        │
└───────────────────────────────────────────────────────────────────┘
```

---

## 3. Tech Stack Decisions

### 3.1 VS Code Extension

| Concern       | Choice                              | Why                                         |
| ------------- | ----------------------------------- | ------------------------------------------- |
| Language      | TypeScript                          | VS Code API is TS-native; full IntelliSense |
| LLM Client    | `@anthropic-ai/sdk`                 | Streaming built-in, typed responses         |
| UI Panel      | `WebviewPanel` (React inside)       | Rich streaming markdown render              |
| Ghost-text    | `InlineCompletionItemProvider`      | Native VS Code API — zero DOM hacks         |
| Bundler       | `esbuild`                           | Fast, tiny VSIX output                      |
| Event capture | `workspace.onDidChangeTextDocument` | Keystroke-level delta events                |
| Auth          | AWS Cognito SDK (browser flow)      | JWT stored in extension secrets storage     |

### 3.2 Web Editor

| Concern      | Choice                             | Why                               |
| ------------ | ---------------------------------- | --------------------------------- |
| Editor core  | Monaco Editor (React wrapper)      | Same engine as VS Code            |
| Framework    | React + Vite                       | Fast HMR, lean bundle             |
| Streaming UI | `ReadableStream` + `TextDecoder`   | Native browser API, no lib needed |
| State        | Zustand                            | Lightweight, no boilerplate       |
| Styling      | Tailwind CSS                       | Utility-first, quick iteration    |
| API proxy    | AWS API Gateway + Lambda           | Managed, scalable, auth-integrated|
| Auth UI      | AWS Amplify (Cognito hosted UI)    | Zero custom auth code             |

### 3.3 MLOps Infrastructure

| Concern              | Choice                        | Why                                              |
| -------------------- | ----------------------------- | ------------------------------------------------ |
| CI/CD                | GitHub Actions                | Free, fast, native GitHub integration            |
| Container registry   | AWS ECR                       | Pairs with Lambda container deployments          |
| IaC                  | AWS CDK (TypeScript)          | Infra as real code, not YAML soup                |
| Model registry       | DynamoDB table                | Lightweight; no need for MLflow at this scale    |
| Secrets management   | AWS Secrets Manager           | API keys never in code or environment variables  |
| Prompt versioning    | AWS SSM Parameter Store       | Prompts are config — change without deploy       |
| Observability        | CloudWatch + X-Ray + Grafana  | Full trace → metric → alert pipeline             |
| Auth                 | AWS Cognito                   | Production-grade, free tier covers early usage   |
| Feature flags / A/B  | Custom DynamoDB config table  | Simple; avoids third-party dependency for v1     |
| Deployment strategy  | Lambda aliases + canary shift | Built-in traffic splitting, instant rollback     |

---

## 4. MLOps Layer — Deep Dive

### 4.1 Model Registry (DynamoDB)

The active model config is **never hardcoded**. The gateway reads it at request time.

```json
// DynamoDB table: codesense-model-registry
// Primary key: environment (prod | staging | dev)

{
  "environment": "prod",
  "version": "v2.1.0",
  "providers": {
    "primary": {
      "provider": "anthropic",
      "model_id": "claude-haiku-4-5",
      "weight": 90
    },
    "canary": {
      "provider": "openai",
      "model_id": "gpt-4o-mini",
      "weight": 10
    }
  },
  "token_limits": {
    "explain": { "input": 800, "output": 400 },
    "review":  { "input": 800, "output": 600 },
    "suggest": { "input": 800, "output": 400 }
  },
  "updated_at": "2026-09-01T10:00:00Z",
  "updated_by": "aniket@codesense.dev"
}
```

**Why this matters:** Switching from Haiku to Sonnet for production is a DynamoDB write — not a deployment. A canary rollout to 10% of traffic is a config change — not a feature flag service subscription.

### 4.2 Prompt Versioning (SSM Parameter Store)

Prompts live in SSM, not in code. This means prompt iterations don't require a Lambda deploy.

```
/codesense/prod/prompts/explain/v3
/codesense/prod/prompts/review/v2
/codesense/prod/prompts/suggest/v4
/codesense/prod/prompts/system_base/v2
```

The gateway always fetches the latest active version. Rollback = point to previous version path.

### 4.3 Observability & Tracing

Every single LLM call emits this structured event to CloudWatch Logs:

```json
{
  "request_id": "req_abc123",
  "user_id": "cognito_sub_xyz",
  "timestamp": "2026-09-15T12:00:00.123Z",
  "mode": "explain",
  "provider": "anthropic",
  "model_id": "claude-haiku-4-5",
  "model_version": "v2.1.0",
  "input_tokens": 312,
  "output_tokens": 187,
  "latency_ms": 740,
  "status": "success",
  "error_code": null,
  "language": "python",
  "experiment_group": "control"
}
```

CloudWatch Metric Filters extract latency, token counts, and error rates. Grafana dashboards visualise them. CloudWatch Alarms fire if p95 latency > 2000ms or error rate > 5%.

### 4.4 A/B Testing (Canary Deployments)

```
User request arrives
        │
        ▼
Read model registry → primary weight: 90, canary weight: 10
        │
        ▼
Random float in [0, 1]
   < 0.10?  ──► canary provider (gpt-4o-mini) → tag: experiment_group: "canary"
   >= 0.10? ──► primary provider (claude-haiku) → tag: experiment_group: "control"
        │
        ▼
Emit structured trace with experiment_group field
        │
        ▼
Grafana: compare latency_ms + output quality score by group
```

**Quality scoring:** Review mode responses are hashed and a background Lambda computes a simple readability + structure score (word count, heading presence, bullet count). Not perfect — but measurable and automated.

### 4.5 CI/CD Pipeline (GitHub Actions)

```yaml
# Triggered on: push to main, PR to main

Pipeline stages:

1. lint-and-type-check
   └── tsc --noEmit, eslint, prettier --check

2. unit-tests
   └── jest (gateway logic, prompt router, token budget)

3. integration-tests
   └── Mock LLM responses, test SSE streaming end-to-end

4. build
   └── esbuild → Lambda zip / VSIX package

5. deploy-staging
   └── CDK deploy → staging stack
   └── Smoke test: POST /api/codesense with fixture payload

6. canary-deploy-prod (main branch only)
   └── CDK deploy → prod stack (Lambda alias: 10% canary)
   └── Wait 10 minutes → check CloudWatch error alarm
   └── Auto-promote to 100% if alarm clear
   └── Auto-rollback if alarm triggers

7. publish-vsix (tagged releases only)
   └── vsce publish → VS Code Marketplace
```

### 4.6 Auth Flow (AWS Cognito)

```
User opens CodeSense web editor
        │
        ▼
Cognito Hosted UI → login / register
        │
        ▼
JWT (id_token) returned → stored in memory (web) / SecretStorage (VS Code)
        │
        ▼
Every API request: Authorization: Bearer <jwt>
        │
        ▼
API Gateway Lambda Authorizer → verify JWT signature against Cognito JWKS
        │
   Valid?  ──► extract user_id (sub claim) → pass to gateway → rate limit by user
   Invalid? ──► 401 Unauthorized
```

---

## 5. Prompt Engineering Design

### 5.1 System Prompt Template (shared base)
```
You are CodeSense, a precise and concise code assistant embedded inside a developer's editor.
You receive raw code snippets. You never hallucinate APIs or fabricate behavior.
You respond in plain, clear language — no unnecessary preamble.
Detected language: {{LANGUAGE}}
Mode: {{MODE}}  [explain | review | suggest]
```

### 5.2 Mode-Specific Instructions

**Explain Mode**
```
The developer selected or is actively editing the following snippet.
Explain what it does in 2–4 sentences. Focus on intent, not syntax.
Snippet:
{{CODE_SNIPPET}}
```

**Review Mode** (on save)
```
The developer just saved this file. Perform a concise code review.
Structure your response as:
- ✅ What's good (1–2 points)
- ⚠️ What to improve (1–3 actionable points)
- 💡 One optional refactor suggestion
Keep the entire response under 200 words.
File:
{{CODE_SNIPPET}}
```

**Suggest Mode** (debounced idle)
```
Complete the following code. Return ONLY the completion — no explanation, no markdown fences.
Stop at a logical boundary (end of function, statement, or block).
Context:
{{CODE_SNIPPET}}
Cursor position: line {{LINE}}, col {{COL}}
```

### 5.3 Context Injection Strategy
```
snippet = lines[max(0, cursor_line - 30) : cursor_line + 10]
```
- Keeps input lean (avoids token bloat on large files)
- Always includes cursor context
- Language auto-detected via file extension or Monaco model

---

## 6. API Design

### Gateway Endpoint
```
POST /api/codesense
Authorization: Bearer <cognito_jwt>
Content-Type: application/json

{
  "mode": "explain" | "review" | "suggest",
  "language": "python" | "typescript" | "go" | ...,
  "snippet": "<raw code string>",
  "cursorLine": 42,
  "cursorCol": 18
}
```

**Response:** `text/event-stream` (SSE)
```
data: {"delta": "This function"}
data: {"delta": " iterates over"}
data: {"delta": " an array and..."}
data: [DONE]
```

### Error Shape
```json
{
  "error": "TOKEN_LIMIT_EXCEEDED" | "RATE_LIMITED" | "PROVIDER_TIMEOUT" | "UNAUTHORIZED",
  "message": "human-readable string",
  "retryAfter": 2000,
  "request_id": "req_abc123"
}
```

> `request_id` is always returned — users can report it, you can trace it in X-Ray.

---

## 7. Milestone Timeline (8 Weeks)

```
Week 1 — Foundation + Infra Scaffold
  ├── Scaffold VS Code extension (esbuild + TypeScript)
  ├── Scaffold web editor (Vite + React + Monaco)
  ├── AWS CDK stack: API Gateway, Lambda, DynamoDB, Cognito, SSM
  └── GitHub Actions: lint → test → build pipeline (no deploy yet)

Week 2 — Auth + Gateway
  ├── Cognito User Pool setup + hosted UI integration
  ├── API Gateway Lambda Authorizer (JWT verification)
  ├── Rate limiter + token budget guard (per-user, via DynamoDB)
  └── Model registry table seeded with initial config

Week 3 — Event Capture + Streaming
  ├── Keystroke debounce + snippet extraction (both targets)
  ├── Wire up LLM streaming endpoint (Anthropic SDK)
  └── Basic explain mode: render streamed text in Webview / React panel

Week 4 — All Three Modes + Prompt Router
  ├── Review mode triggered on file save
  ├── Suggest mode: ghost-text (VS Code) + Monaco InlineCompletion (web)
  ├── Prompt router: classify intent, fetch template from SSM
  └── Prompts loaded from SSM Parameter Store (not hardcoded)

Week 5 — Observability
  ├── Structured trace emission on every LLM call (CloudWatch Logs)
  ├── CloudWatch Metric Filters: latency, tokens, errors
  ├── CloudWatch Alarms: p95 latency > 2s, error rate > 5%
  └── Grafana dashboard connected to CloudWatch (latency, cost, errors)

Week 6 — A/B Testing + Model Registry
  ├── Canary traffic split logic in gateway (read from DynamoDB)
  ├── experiment_group field in all trace events
  ├── Grafana: side-by-side latency + quality score by experiment group
  └── Background Lambda: automated quality scoring for review mode

Week 7 — CI/CD + Canary Deploy Pipeline
  ├── GitHub Actions: full deploy-staging → canary-prod pipeline
  ├── Lambda alias canary shift (10% → 100% auto-promote)
  ├── Rollback trigger on CloudWatch alarm
  └── VSIX build + marketplace publish step (tagged releases)

Week 8 — Hardening + Portfolio Packaging
  ├── Error states: timeout, empty response, API failure
  ├── Settings UI: toggle modes, adjust debounce delay, choose model tier
  ├── README with GIF demo + architecture diagram
  ├── Cost analysis write-up (token usage per mode, per user)
  └── Deploy web editor to AWS Amplify Hosting
```

---

## 8. Key Engineering Decisions & Tradeoffs

| Decision              | Chosen Approach              | Alternative Considered     | Reason                                              |
| --------------------- | ---------------------------- | -------------------------- | --------------------------------------------------- |
| Streaming             | SSE via `fetch`              | WebSockets                 | SSE is simpler for unidirectional LLM streams       |
| API key security      | AWS Secrets Manager          | Environment variables      | Rotation support, audit trail, zero plaintext       |
| Prompt storage        | SSM Parameter Store          | Hardcoded in code          | Change prompts without a deploy                     |
| Model config          | DynamoDB registry            | Hardcoded / env var        | Runtime model switching, canary without code change |
| Auth                  | AWS Cognito                  | Custom JWT / no auth       | Production-grade, free tier, handles refresh        |
| CI/CD                 | GitHub Actions               | Manual deploy              | Reproducible, auditable, rollback-capable           |
| Canary deployment     | Lambda alias traffic shift   | Blue/green separate stacks | Simpler infra, instant rollback via alias shift     |
| Observability         | CloudWatch + X-Ray + Grafana | `console.log`              | Traces, not logs — correlate across Lambda calls    |
| IaC                   | AWS CDK (TypeScript)         | Terraform / raw CloudFormation | Typed, testable infra code                      |
| Debounce delay        | 300ms                        | 100ms / 500ms              | Balance between responsiveness and API cost         |

---

## 9. Out of Scope (v1)

- ❌ Multi-step agent loops or tool execution
- ❌ Persistent conversation history
- ❌ RAG / codebase indexing
- ❌ Support for Jupyter / notebooks
- ❌ MLflow or SageMaker (DynamoDB registry is sufficient at this scale)
- ❌ Custom model fine-tuning

These are deliberate cuts. The system is fast, focused, and shippable. RAG and fine-tuning are v2 conversations.

---

## 10. Portfolio Signal (Production MLOps Edition)

This project demonstrates:

- **LLM API integration** — streaming, prompt engineering, provider fallback, token budgeting
- **MLOps fundamentals** — model registry, prompt versioning, canary deployments, automated rollback
- **Observability** — structured tracing, metric pipelines, live dashboards, alerting
- **Auth & security** — Cognito JWT auth, Secrets Manager, per-user rate limiting
- **CI/CD discipline** — automated test → build → canary deploy → promote/rollback pipeline
- **Editor extension development** — VS Code API surface, Monaco customisation
- **IaC** — full AWS CDK stack in TypeScript
- **System design thinking** — gateway, registry, token budgets, traffic splitting
- **Dual-target delivery** — same core logic, two different UX surfaces

---

*CodeSense — v1 Production MLOps Plan | Author: Aniket Potabatti | Status: Active | Cloud: AWS*
