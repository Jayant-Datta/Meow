# Architecture & Design — Temporal-Aware Web Search Agent

## How It Works

This application is a Next.js 15 (App Router) TypeScript chat agent with **one tool (`webSearch`)**, engineered to answer live-web questions and resolve relative or absolute temporal queries quickly across multi-day conversations.

1. **Persistent Timestamped Memory ([src/lib/db.ts](src/lib/db.ts))**: Every message and its `toolInvocations` are stored in SQLite (`local.sqlite`, WAL mode) with an immutable ISO-8601 UTC `createdAt` timestamp and unique UUID. Consecutive identical retries are deduplicated so failed attempts never pollute conversation history.
2. **Annotated `CoreMessage` Hydration & Calendar Anchor ([src/lib/temporal.ts](src/lib/temporal.ts), [src/app/api/chat/route.ts](src/app/api/chat/route.ts))**: On each `POST /api/chat` request, the server injects:
   - The current UTC datetime and a pre-computed **14-day UTC reference calendar** (`Today`, `Yesterday`, exact weekday-to-`YYYY-MM-DD`).
   - Prior SQLite messages formatted once as `CoreMessage[]` with each user message prefixed by `[ISO | Weekday, Date UTC]` (avoiding duplicating history in both `system` and `messages`).
3. **Speed-First Search Loop ([src/lib/tavily.ts](src/lib/tavily.ts), [src/lib/google-provider.ts](src/lib/google-provider.ts))**:
   - Skips `webSearch` for timeless trivia or pure history recall; otherwise executes parallel/focused Tavily queries defaulting to `searchDepth: "basic"`, `maxResults: 3`, 600-char trimmed snippets, and a 5-minute in-memory cache (`maxSteps: 3`).
   - Supports ultra-fast free-tier providers (`Groq Llama 3.3 70B`, `Gemini 3.1 Flash Lite` with automatic `429`/`503` model failover and `thoughtSignature` preservation) plus `GPT-4o` and `Claude 3.5 Sonnet`.

---

## Why I Built It This Way

- **Fast, token-light `basic` search first (escalating to `advanced` only when needed)**: Returning 6 full `"advanced"` scrapes across 3 sequential hops inflated latency (~2 min) and token usage (~38K TPM). Using `basic` + 3 trimmed snippets + 1 parallel search pass cuts end-to-end latency to a few seconds while keeping accuracy high.
- **Pre-computed 14-day calendar + weekday-annotated user turns**: LLMs frequently make off-by-one errors converting raw ISO timestamps (`2026-11-24T...`) into *"last Tuesday"*. Pre-computing weekday anchors in TypeScript makes date lookup deterministic.
- **Tavily (`@tavily/core`) over raw SERP APIs**: Provides clean content, `publishedDate` (critical to verify whether pricing changed *after* a prior conversation), `topic: "news"` + `days` filtering, and direct answers in one API call.
- **SQLite with `node:sqlite` fallback**: Meets `npm install && npm run dev` with zero external database setup. Keeping `better-sqlite3` in `optionalDependencies` with a `node:sqlite` fallback ensures clean installation even without C++ build tools.

---

## What I Considered and Rejected

- **Mandatory `<thought>` tags and heavy reasoning models by default**: Rejected because hidden/verbose reasoning added 30–120s of latency per query and quickly exhausted strict 20 RPD free-tier caps. Streaming the final answer directly (while optionally rendering `<thought>` if emitted) makes the agent feel instant.
- **Passing raw `{role, content}` arrays or duplicating history in the system prompt**: Rejected because raw messages are time-blind, while putting full history in both `system` and `messages` doubles input tokens.
- **Vector-only RAG for conversation history**: Rejected because embeddings lose strict chronological order needed for *"What did I ask on 3 November?"*.
- **Silent error swallowing or hardcoded search mocks**: Rejected; surfacing explicit rate-limit/auth errors with one-click retry and key switching makes failures transparent and recoverable.

---

## What I Would Do With Another Week

1. **Hybrid Temporal + Semantic Memory**: Keep SQLite/Postgres as the chronological index for date-scoped queries while adding vector embeddings + rolling summaries so 500+ turn conversations stay lean.
2. **Shared Distributed Cache (Redis)**: Cache normalized `(query, date_bucket)` Tavily responses across instances to save API quota and cut repeated lookup latency to <20ms.
3. **Automated Temporal Eval Suite**: Replay frozen-clock multi-day test suites (*"3 November"*, *"last Tuesday"*, *"Monday 5-CRM shortlist"*) in CI to guard against date-math or citation regressions.
