# Architecture & Design — Temporal-Aware Web Search Agent

> Concise one-page architectural summary covering system boundaries, data flow, failure policies, known limits, and migration path. For file maps and sequence diagrams, see [ARCHITECTURE.md](./ARCHITECTURE.md).

## 1. System Boundaries & Data Flow

The codebase separates HTTP transport, orchestration, external capabilities, and local storage behind typed **ports** ([src/lib/ports.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/ports.ts)):

| Layer | Owns | Allowed Dependencies |
| :--- | :--- | :--- |
| **HTTP Route** ([route.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/app/api/chat/route.ts)) | Request parsing, abort signal, wiring concrete adapters, returning SSE `Response` | Orchestrator + Adapters |
| **Agent Orchestrator** ([orchestrator.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/agent/orchestrator.ts)) | System prompt construction, sliding history window, untrusted-context isolation, tool wiring (`maxSteps: 5`), Step-1 failover | `Clock`, `MemoryStore`, `SearchProvider`, `ModelProvider` interfaces only |
| **Temporal Engine** ([clock.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/temporal/clock.ts), [calendar.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/temporal/calendar.ts), [intent.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/temporal/intent.ts)) | Injected `Clock`, IANA timezone validation (defaulting explicitly to `UTC`), 14-day local calendar, deterministic date/weekday resolution (`"last Tuesday"` = most recent Tuesday **strictly before today** in the user's zone) | Pure stdlib / `Intl` |
| **Adapters** | SQLite WAL persistence + FTS5 + `answer_snapshots` ([sqlite-memory-store.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/adapters/sqlite-memory-store.ts)); Tavily REST `/search` (`start_date`, `compact` Groq mode) ([tavily-search-provider.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/adapters/tavily-search-provider.ts)); AI SDK provider routing & Step-1 Hybrid `Groq ⇄ Gemini` failover ([ai-model-provider.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/adapters/ai-model-provider.ts)) | SQLite, Tavily REST, Vercel AI SDK |

**Data Flow & Answer Snapshots:** Normal live-web prompts incur zero cross-chat DB queries. At answer finish, factual lists/tables/web-backed summaries are distilled deterministically (zero extra LLM call) into compact `answer_snapshots` (`entity`, `attribute`, `value`, `sourceUrl`, `asOfLocalDate`) linked to `messageId`. Re-verification prompts pull the snapshot and pass `startDate` (`YYYY-MM-DD`) to Tavily `/search` (with a 1-shot fallback if strict `start_date` hides undated vendor pricing pages).

**Why Deterministic Slot Regex vs. AI Catalog:** Tier-0 (`user_facts`, handling `"my name is"` and safe `"I'm <Name>"` filtering verbs like `"I'm evaluating"`) and Tier-1 (`detectExactDateRecallIntent`) use regex strictly for **fixed structural slots** (names, roles, cities, explicit calendar dates). Open-ended/multilingual topic recall uses the **45-day / 35-item AI catalog** (`truncated: true` + `totalInWindow` surfaced explicitly) plus on-demand **FTS5 (`messages_fts`)** `mode: "search"` instead of brittle keyword/stopword lists.

---

## 2. Failure & Edge-Case Policies

- **Cancellation (`Stop`):** User turns persist as `pending`; clicking Stop marks the user turn `cancelled`. Cross-chat reads join primarily via `parentUserMessageId` and enforce a no-intervening-user-turn guard so cancelled or failed prompts never inherit a subsequent turn's answer.
- **Retries & Regeneration Idempotency:** Retrying a failed prompt or regenerating a completed answer checks message position/user-turn count and reuses the existing user row instead of duplicating it.
- **Untrusted Data Boundary:** Stored `user_facts`, past answers, and `answer_snapshots` are injected inside `<untrusted_historical_data>` in the user turn payload—kept strictly outside `systemPrompt`. Raw `<br>` HTML inside tables is stripped/disallowed safely without enabling `rehype-raw`.
- **Provider Failover:** In `Auto` mode, heavy multi-item/delta turns pre-route to Gemini (`5s` header timeout in [google-provider.ts](file:///c:/Users/ASUS/Learning/Minimi-Chat-Cat-antigravity/src/lib/google-provider.ts)), while fast lightweight turns start on Groq (`compact` 300-char Tavily snippets + 2.6K history budget). If Step 1 fails before emitting output (`429`), Step 1 fails over cleanly to Gemini. If `Step >= 2` hits `429` **after** tool calls completed and **before** any answer text starts streaming, `Auto` synthesizes the answer once on Gemini from the already-fetched `<gathered_tool_results>` (avoiding mixed provider tool-call schemas and duplicate searches); once text starts or in explicit provider mode, errors never swap mid-turn and instead surface a classified error and mark the pending user row `error`.

---

## 3. What Was Rejected & Known Limits → Migration Path

- **Rejected:** Answer-time secondary LLM claim extraction (doubles latency and blows Groq `8K TPM`); separate pre-router classifier LLM call; local embedding model downloads; rewriting history into `system`.
- **Known Limits:**
  1. Single-user default (`userId = "default"` stamped across schema, ready for session auth).
  2. Local file SQLite WAL (`better-sqlite3` / `node:sqlite`) assumes single-instance execution (ephemeral on serverless platforms like Vercel).
  3. Process-local 5-minute Tavily TTL cache resets on deploy and isn't shared across workers; no per-user Tavily rate budget guard.
- **Migration Path:** Swap `SqliteMemoryStore` -> **LibSQL/Turso or Postgres** with composite tenant keys (`(userId, factKey)` + row-level filtering), replace in-memory Tavily cache with **Redis / Upstash** (alongside per-`userId` search quotas), and wire auth middleware to pass verified `userId` into `ChatTurnInput`.
