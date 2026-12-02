# Architecture & Design — Temporal-Aware Web Search Agent

## How It Works

This application is a Next.js 15 (App Router) TypeScript chat agent with **one tool (`webSearch`)**, built to give fast live-web answers while resolving relative and exact dates both within a chat and across prior chats.

1. **Persistent Timestamped Memory ([src/lib/db.ts](src/lib/db.ts))**: Every session (`title`, `createdAt`) and message (`role`, `content`, `createdAt`, `toolInvocations`, `latencyMs`) is persisted in SQLite (`local.sqlite`, WAL mode) with immutable ISO-8601 UTC timestamps. Retries deduplicate identical consecutive user rows.
2. **Gemini-Style Sidebar + On-Demand Cross-Chat Recall ([src/components/chat-sidebar.tsx](src/components/chat-sidebar.tsx), [src/lib/temporal.ts](src/lib/temporal.ts))**:
   - Opening `/` starts a clean **New Chat** (`/?c=<id>` updates once active; past chats live chronologically in the collapsible left sidebar).
   - Normal queries send **only** the active session's history (`0ms` overhead).
   - When a user references a past date or session (*"last Tuesday"*, *"3 November"*, *"Monday"*), `detectCrossChatRecallIntent` detects it in `<1ms` and runs a `<2ms` SQLite lookup across past chats by UTC date and keywords—injecting only the 1–4 matching turns.
3. **Speed-First Search Loop ([src/lib/tavily.ts](src/lib/tavily.ts), [src/app/api/chat/route.ts](src/app/api/chat/route.ts))**:
   - Skips `webSearch` on timeless trivia or pure memory recall; otherwise executes `basic`-first Tavily queries (`maxResults: 3`, 600-char trimmed snippets, 5-minute TTL cache, `maxSteps: 3`).
   - Supports `Groq (openai/gpt-oss-120b)` and `Gemini 3.1 Flash Lite` (with `429`/`503` failover + `thoughtSignature` preservation in [src/lib/google-provider.ts](src/lib/google-provider.ts)), plus `GPT-4o` and `Claude 3.5 Sonnet`.

---

## Why I Built It This Way

- **On-demand cross-chat lookup instead of dumping all history:** A user starting a clean `+ New Chat` should still be able to ask *"Last Tuesday I asked you about Postgres hosting. Has pricing changed?"*, yet dumping 20 old chats into every prompt kills latency and blows token limits. A `<1ms` trigger + `<2ms` SQLite date/keyword query gives cross-chat recall with `0ms` cost on normal queries.
- **Fast `basic` search first + 5-min cache:** Heavy `"advanced"` multi-hop scraping inflated latency (~2 min) and token usage (~38K TPM). Defaulting to `basic` + 3 trimmed snippets cuts live web search latency down to ~2–5 seconds.
- **Pre-computed 14-day calendar + `[ISO | Weekday, Date UTC]` message prefixing:** Eliminates off-by-one weekday arithmetic errors when resolving relative dates.
- **SQLite with `node:sqlite` fallback:** Runs cleanly via `npm install && npm run dev` with zero external database setup.

---

## What I Considered and Rejected

- **Strictly session-isolated memory:** Rejected because asking *"What did I ask you on 3 November?"* from a fresh chat would fail unless the user manually clicked back into the Nov 3 chat.
- **Mandatory `<thought>` tags / heavy reasoning models by default:** Rejected because internal reasoning added 30–120s per turn and rapidly hit free-tier daily caps.
- **Vector-only RAG for conversation history:** Rejected because embeddings lose exact chronological date precision (`substr(createdAt, 1, 10)` SQL filtering is deterministic and `<2ms`).

---

## What I Would Do With Another Week

1. **SQLite FTS5 + Rolling Session Summaries:** Index past chats with SQLite FTS5 full-text search and compact rolling summaries for 500+ turn threads.
2. **Distributed Redis Search Cache:** Share normalized `(query, date_bucket)` Tavily results across server workers to cut repeat query latency below 20ms.
3. **Automated Temporal Eval Harness:** Replay frozen-clock multi-day benchmarks (*"3 November"*, *"last Tuesday"*, *"Monday 5-CRM shortlist"*) in CI.
