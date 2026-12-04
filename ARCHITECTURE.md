# Temporal-Aware Web Search Agent — Complete System Architecture

> **Note:** For the concise one-page architectural summary, see [DESIGN.md](./DESIGN.md). This document provides the implementation-level specification across layers.

---

## 1. System Overview & Core Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Framework & UI** | `next` (`^15.5.29`), `react` (`^19.3.1`) | App Router API handlers, streaming chat UI, local timezone header clock |
| **AI SDK & Providers** | `ai` (`^4.3.19`), `@ai-sdk/groq`, `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic` | `streamText`, `useChat`, Step-1 Hybrid failover, `maxSteps: 5` |
| **Web Search** | Direct Tavily REST `/search` (`src/lib/tavily.ts`) | `start_date`/`end_date`/`time_range`, `compact` Groq snippet budget, 5m cache |
| **Persistence & FTS5** | `better-sqlite3` + `node:sqlite` fallback | WAL SQLite (`sessions`, `messages`, `user_facts`, `answer_snapshots`, `messages_fts`) |
| **Tests** | `node:test` (`npm test` via `tsconfig.test.json`) | Frozen-clock temporal, memory lifecycle, snapshots, and failover tests |

---

## 2. Directory & Layer Map

```text
src/
├── app/
│   ├── page.tsx                              # Client timezone sender, local clock, x-model-provider sync, table HTML sanitizer
│   └── api/
│       ├── chat/route.ts                     # Thin HTTP boundary wiring ports -> executeChatTurnStream()
│       ├── config/route.ts                   # Env key readiness + active Auto provider info
│       └── sessions/**                       # Session listing, creation/seeding, cascading delete
├── components/
│   ├── api-settings-modal.tsx                # Provider override selector (Auto Hybrid / Groq / Gemini / GPT-4o / Claude)
│   ├── chat-sidebar.tsx                      # History search, per-chat delete, 2-step Clear All
│   ├── tool-call-badge.tsx                   # Visualizes webSearch (with startDate), Memory Catalog (with truncated count), Read & Search
│   └── thought-accordion.tsx                 # Collapsible <thought> block UI
└── lib/
    ├── ports.ts                              # Clock, MemoryStore, SearchProvider, ModelProvider interfaces
    ├── agent/orchestrator.ts                 # Prompt builder, untrusted memory block, Step-1 failover, stream guard
    ├── adapters/
    │   ├── sqlite-memory-store.ts            # MemoryStore adapter wrapping SQLite + snapshots
    │   ├── tavily-search-provider.ts         # SearchProvider adapter wrapping Tavily REST client
    │   └── ai-model-provider.ts              # ModelProvider adapter + error classifier
    ├── temporal/
    │   ├── clock.ts                          # Clock interface + systemClock + createFrozenClock()
    │   ├── calendar.ts                       # resolveTimeZone(), getUtcRangeForLocalDate(), 14-day local calendar
    │   └── intent.ts                         # Exact date/weekday resolver ("last Tuesday" strictly before today)
    ├── db/
    │   ├── sqlite.ts                         # Schema + safe migrations (userId, status, parentUserMessageId, answer_snapshots, FTS5)
    │   ├── fact-extractor.ts                 # Tier-0 identity/preference extractor ("I'm Priya" + explicit forms)
    │   ├── snapshot-store.ts                 # Zero-LLM answer_snapshots extractor paired with tool URLs
    │   ├── memory-read.ts                    # Safe pairing (no cancelled bleed), truncation metadata, FTS5 mode:"search"
    │   └── memory-write.ts                   # Message status lifecycle, snapshot persistence, timezone demo seeder
    ├── tavily.ts                             # Tavily REST wrapper with startDate auto-relax & compact mode
    └── google-provider.ts                    # 5s initial header timeout + thoughtSignature preservation + fallback chain
```

---

## 3. End-to-End Request Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Client (page.tsx)
    participant API as POST /api/chat (route.ts)
    participant Orch as Orchestrator (orchestrator.ts)
    participant Temp as Temporal Engine (Clock + TZ)
    participant DB as SqliteMemoryStore (SQLite + Snapshots)
    participant LLM as Hybrid ModelProvider (Groq / Gemini)
    participant Search as TavilySearchProvider

    User->>UI: Submits prompt (sends browser IANA timeZone)
    UI->>API: POST { messages, sessionId, timeZone, providerOverride }
    API->>Orch: executeChatTurnStream(input, abortSignal, deps)
    Orch->>DB: Reuse retry/regenerate row or save user turn (status='pending')
    Orch->>Temp: detectExactDateRecallIntent(query, clock.now(), timeZone)
    opt Explicit date or weekday referenced
        Orch->>DB: findCrossChatMemoriesByDates (local day -> UTC bounds + answer_snapshots)
    end
    Orch->>Orch: Inject facts & past chats inside <untrusted_historical_data> (outside system)
    Orch->>LLM: Route lightweight turns to Groq (failover to Gemini on Step-1 429) or heavy/delta to Gemini
    opt Live web verification or search needed
        LLM->>Search: webSearch(query, startDate?, compact?)
        Search-->>LLM: Trimmed snippets + URLs (auto-relaxes empty start_date once)
    end
    opt General or older cross-chat recall needed
        LLM->>DB: searchMemory(mode='catalog') -> itemCount, totalInWindow, truncated
        LLM->>DB: searchMemory(mode='read'|'search') -> turns + FTS5 + snapshots
    end
    alt Completed
        Orch->>DB: Save assistant (parentUserMessageId, toolInvocations, snapshot) & status='complete'
    else Stop clicked or mid-stream error
        Orch->>DB: Mark pending user turn 'cancelled' or 'error' + emit classified stream error
    end
```
