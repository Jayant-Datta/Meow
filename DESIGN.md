# Architecture & Design — Meow

> Concise one-page architectural summary covering boundaries, data flow, failure policies, rejected alternatives, known limits, and next steps. For file-by-file details, see [ARCHITECTURE.md](./ARCHITECTURE.md).

## 1. System Boundaries & Data Flow

The codebase isolates HTTP transport, agent orchestration, external APIs, and SQLite behind small typed interfaces (**ports**) in [src/lib/ports.ts](./src/lib/ports.ts):

```mermaid
flowchart LR
    UI["Client UI (Browser TZ)"] -->|"POST /api/chat + meow_uid"| API["chat/route.ts + Rate Guard"]
    API -->|"Typed Ports + Clock"| Orch["orchestrator.ts"]
    Orch -->|"Auto Hybrid (Groq / Gemini)"| LLM["AiModelProvider"]
    Orch -->|"webSearch (startDate)"| Web["Tavily REST /search"]
    Orch -->|"searchMemory (catalog / FTS5)"| DB["SqliteMemoryStore (WAL)"]
    Orch -->|"Save claims + asOfLocalDate"| DB
```

| Layer | Owns | Allowed Dependencies |
| :--- | :--- | :--- |
| **HTTP Route** ([route.ts](./src/app/api/chat/route.ts)) | Request parsing, anonymous `meow_uid` cookie tenancy, per-user rate limit, adapter wiring, SSE `Response` | Orchestrator + Adapters + Tenant/RateLimit |
| **Orchestrator** ([orchestrator.ts](./src/lib/agent/orchestrator.ts)) | System prompt, sliding history window, untrusted-context wrapping, `webSearch` + bounded `searchMemory` wiring (`maxSteps: 5`), failover | `Clock`, `MemoryStore`, `SearchProvider`, `ModelProvider` interfaces only |
| **Temporal Engine** ([clock.ts](./src/lib/temporal/clock.ts), [calendar.ts](./src/lib/temporal/calendar.ts), [intent.ts](./src/lib/temporal/intent.ts)) | Injected `Clock`, IANA timezone validation (default `UTC`), 14-day local calendar, deterministic date/weekday resolution (`"last Tuesday"` = most recent Tuesday **strictly before today**) | Pure stdlib / `Intl` |
| **Adapters** | WAL SQLite + FTS5 + `answer_snapshots` ([sqlite-memory-store.ts](./src/lib/adapters/sqlite-memory-store.ts)); direct Tavily REST `/search` (`start_date`, `compact` snippet sizing) ([tavily-search-provider.ts](./src/lib/adapters/tavily-search-provider.ts)); AI SDK `Auto Hybrid (Groq ⇄ Gemini)` / `Gemini` routing ([ai-model-provider.ts](./src/lib/adapters/ai-model-provider.ts)) | SQLite, Tavily REST, Vercel AI SDK |

**Why `answer_snapshots` + Date-Bounded Search:** Multi-turn re-verification prompts (*"Has any pricing changed since Monday?"*) blow a 5-step tool budget if the model must re-read raw prose and guess which claims mattered. At answer finish, [snapshot-store.ts](./src/lib/db/snapshot-store.ts) extracts structured claims (`entity`, `attribute`, `value`, `sourceUrl`, `asOfLocalDate`) in ~0.1 ms with zero extra LLM calls. Re-verification pulls those claims directly and passes `startDate` (`YYYY-MM-DD`) to Tavily `/search` (falling back once if strict filtering hides undated vendor pricing pages).

**Why `searchMemory` Alongside `webSearch` + Regex Tradeoff:** Instead of stuffing 45 days of raw chats into every prompt, `searchMemory` exposes a bounded 35-item catalog (`truncated: true` and `totalInWindow` surfaced explicitly) plus on-demand SQLite FTS5 (`messages_fts`) deep search. Tier-0 (`user_facts`) and Tier-1 (`detectExactDateRecallIntent`) use regex strictly for **fixed structural slots** (explicit dates/weekdays, identity/preference cues like `"I'm Priya"` while excluding verb phrases like `"I'm evaluating"`), while open-ended topic recall uses the AI catalog + FTS5 instead of fragile keyword lists.

---

## 2. Tenancy, Failure & Edge-Case Policies

- **Zero-Login Multi-User Isolation:** [tenant.ts](./src/lib/tenant.ts) issues a silent `HttpOnly` `meow_uid` cookie per browser so evaluators hitting a shared deployment never leak chats, facts (`PRIMARY KEY (userId, factKey)`), or snapshots across browsers while keeping `npm run dev` frictionless. [rate-limit.ts](./src/lib/rate-limit.ts) guards shared `.env` keys (30 requests / 10 min per tenant; BYOK users bypass).
- **Cancellation (`Stop`):** User turns persist as `pending`, flip to `cancelled` on abort, and cross-chat reads join via `parentUserMessageId` plus a no-intervening-user-turn guard so stopped turns never inherit a later turn's answer.
- **Retries & Untrusted Context:** Retry/regenerate turns reuse the existing user row instead of duplicating history. Stored facts, prior answers, and snapshots enter strictly inside `<untrusted_historical_data>` in the user turn—never in `systemPrompt`.
- **Failover Policy (`Auto Hybrid` vs `Gemini`):** Standalone Groq/OpenAI/Claude toggles were intentionally removed from UI routing so users cannot lock onto Groq's 8K TPM ceiling. Heavy/delta turns pre-route to Gemini; fast turns try Groq first and fail over cleanly to Gemini on Step-1 `429` or Step-2 `429` before text starts streaming (synthesizing once from `<gathered_tool_results>`). Once text streams, the backend never swaps providers mid-turn.

---

## 3. What Was Considered & Rejected

- **Answer-time secondary LLM claim extraction:** Doubles latency and exhausts Groq's 8K TPM quota; deterministic extraction from markdown tables/lists/tool URLs is instant and free.
- **Separate pre-router LLM classifier or local vector embeddings:** Adds startup/network overhead; FTS5 + structured snapshots solve the recall problem cleanly in single-node SQLite.
- **Replacing `@tavily/core 0.0.2` wrapper constraints:** Direct REST `fetch` avoids an outdated SDK so `start_date` and compact snippet budgets work deterministically.

---

## 4. Known Limits & What I'd Do With Another Week

- **Known Limits:** Single-node WAL SQLite requires a persistent disk (e.g., Railway/Render/Fly volume; ephemeral serverless platforms like Vercel wipe `local.sqlite`); the 5-minute Tavily TTL cache and rate limiter are process-local.
- **Migration Path / Next Week:**
  1. Swap `SqliteMemoryStore` → **LibSQL/Turso or Postgres** (`MemoryStore` port stays unchanged) and move Tavily cache + rate limiting → **Upstash Redis**.
  2. Persist partial assistant output + tool calls cleanly on mid-stream `Stop` cancellation instead of keeping only the `cancelled` user turn in SQLite.
  3. Add an automated live-eval harness grading all 3 challenge temporal prompts against real Tavily/Gemini responses alongside a strict ESLint CI pipeline.
