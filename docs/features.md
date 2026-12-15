# CodeSense — Proposed Features & Roadmap

This document outlines suggested features, enhancements, and architectural upgrades for future iterations of **CodeSense**.

---

## 1. ⚡ Intelligent Developer Experience & Code Actions

### 1.1 One-Click "Apply Suggestion / Refactor" (Diff View)
- When CodeSense provides actionable suggestions or a recommended refactor in the review panel, display an interactive **side-by-side or inline diff preview**.
- Provide an **"Apply Fix"** button that automatically patches the editor document with full undo/redo (`Ctrl+Z` / `Ctrl+Y`) compatibility.

### 1.2 Automated Unit Test Generator
- A dedicated **"Generate Tests"** quick action on the toolbar / context menu.
- Analyzes the currently selected function or class and produces unit tests with framework detection:
  - TypeScript/JavaScript: Jest / Vitest
  - Python: PyTest / unittest
  - Go: `testing` package
  - Rust: `#[cfg(test)]` modules

### 1.3 Real-Time Security & Vulnerability Scanner (CVE / OWASP)
- Passive audit running in parallel during reviews:
  - Detects hardcoded secrets, API tokens, and credentials.
  - Identifies SQL injection patterns, unvalidated inputs, unsafe evals, and prototype pollution.
  - Flags ReDoS (Regular Expression Denial of Service) and insecure dependencies.
- Displays risk severity badges (`Critical`, `High`, `Medium`, `Low`) directly in the review tab.

### 1.4 Complexity & Performance Profiler
- Estimates algorithm complexity: Big-O Time and Space complexity ($O(1)$, $O(n)$, $O(n \log n)$, $O(n^2)$).
- Computes cyclomatic complexity score to flag deeply nested logic and maintainability issues.
- Highlights memory leak hazards (uncleaned event listeners, circular references, unclosed streams).

---

## 2. 🎛️ Provider Selection & BYOK (Bring Your Own Key)

### 2.1 Multi-Provider & Model Selector
- Expand beyond environment defaults to allow interactive in-app selection among:
  - **Google Gemini**: Gemini 1.5 Flash, Gemini 1.5 Pro, Gemini 2.0 Flash
  - **Anthropic**: Claude 3.5 Haiku, Claude 3.5 Sonnet
  - **OpenAI**: GPT-4o, GPT-4o-mini
  - **xAI**: Grok-2, Grok-3-mini
  - **Local / Self-Hosted**: Ollama (`http://localhost:11434`), LM Studio, vLLM

### 2.2 Live Key Validation & Latency Ping
- A **"Test Key"** button within Settings to ping the selected provider endpoint.
- Displays model status, round-trip ping time (latency), and active token quotas.

### 2.3 Reviewer Persona & Custom Prompt Presets
- Selectable persona presets that tailor tone and depth:
  - **Staff Software Engineer**: Architectural integrity, scalability, concurrency, edge cases.
  - **Security Auditor**: Threat modeling, vulnerability prevention, zero-trust patterns.
  - **Beginner Friendly / Mentor**: Explanations with conceptual analogies and constructive guidance.
  - **Performance Specialist**: Memory efficiency, cache locality, CPU utilization.

---

## 3. 📊 MLOps, Metrics & Observability Dashboard

### 3.1 Real-Time Streaming Performance HUD
- Live streaming telemetry in the status bar:
  - **Tokens per Second (TPS)**: Real-time generation throughput.
  - **Time To First Token (TTFT)**: End-to-end responsiveness benchmark.
  - **Estimated Cost**: Live request cost based on input/output token counters.

### 3.2 Review History & Session Timeline
- Persist previous explanations and code reviews in session storage or IndexedDB.
- Navigate a chronological timeline of reviews across different edits to track code quality evolution.

### 3.3 Prompt Versioning & Quality Feedback Loop
- 👍 / 👎 thumbs rating on individual review remarks.
- Collect quality signals to evaluate system prompt iterations, canary model versions, and regression tests.

---

## 4. 📁 Project & Context Awareness

### 4.1 Multi-File Context & Dependency Graph
- Enable multi-file workspace awareness:
  - Parse imported modules and type definitions to provide holistic feedback.
  - Upload or reference project schema files (e.g., Prisma, OpenAPI specs, TypeScript declarations).

### 4.2 Export Review & Pull Request Integration
- **Export to Markdown**: Generate a formatted review summary file.
- **Copy PR Comment**: Output ready-to-paste GitHub / GitLab markdown comments for pull request reviews.
