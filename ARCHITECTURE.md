# Meow — Complete System Architecture

> **Note:** For the concise one-page architectural summary, see [DESIGN.md](./DESIGN.md). This document provides the implementation-level specification across layers.

---

## 1. System Overview & Core Stack

| Layer | Technology | Role |
| :--- | :--- | :--- |
| **Framework & UI** | `next` (`^15.5.29`), `react` (`^19.3.1`) | App Router API handlers, streaming Meow UI (mobile + desktop), local timezone header clock |
| **AI SDK & Providers** | `ai` (`^4.3.19`), `@ai-sdk/groq`, `@ai-sdk/google` | `streamText`, `useChat`, Step-1/Step-2 Hybrid `Groq ⇄ Gemini` failover, `maxSteps: 5` |
| **Web Search** | Direct Tavily REST `/search` (`src/lib/tavily.ts`) | `start_date`/`end_date`/`time_range`, `compact` Groq snippet budget, 5m cache |
| **Persistence & FTS5** | `better-sqlite3` + `node:sqlite` fallback | WAL SQLite (`sessions`, `messages`, composite `(userId, factKey)` `user_facts`, `answer_snapshots`, `messages_fts`) |
| **Tenancy & Guard** | `src/lib/tenant.ts`, `src/lib/rate-limit.ts` | Silent `HttpOnly` `meow_uid` browser cookie isolation + per-tenant shared-key rate guard |
| **Tests** | `node:test` (`npm test` via `tsconfig.test.json`) | Frozen-clock temporal, memory lifecycle, tenant isolation, snapshots, rate-limit, and failover tests |

---

## 2. Directory & Layer Map

```text
src/
├── app/
│   ├── page.tsx                              # Meow chat UI, client TZ clock, live date detection pill, composer & Stop flow
│   ├── layout.tsx                            # Fonts, flash-free theme init, viewport config, Meow metadata
│   ├── icon.svg                              # Browser tab cat-ear SVG icon
│   └── api/
│       ├── chat/route.ts                     # Thin HTTP boundary: cookie tenant, rate guard -> executeChatTurnStream()
│       ├── config/route.ts                   # Env key readiness (groq, google, tavily) + active Auto provider info
│       └── sessions/**                       # Tenant-scoped session listing, seeding, and cascading delete
├── components/
│   ├── api-settings-modal.tsx                # Auto Hybrid (Recommended) / Gemini routing + optional browser keys
│   ├── chat-sidebar.tsx                      # Time-grouped history drawer, instant search, inline delete confirm, Clear All
│   ├── cat-icons.tsx                         # Meow SVG brand/avatar/welcome/tail marks
│   ├── tool-call-badge.tsx                   # Visualizes webSearch (with startDate), Memory Catalog (with truncated count), Read & Search
│   └── thought-accordion.tsx                 # Collapsible <thought> block UI
└── lib/
    ├── ports.ts                              # Clock, MemoryStore, SearchProvider, ModelProvider interfaces
    ├── tenant.ts                             # Anonymous `meow_uid` cookie resolver & Set-Cookie helper
    ├── rate-limit.ts                         # Sliding-window per-tenant rate guard for shared server keys
    ├── agent/orchestrator.ts                 # Prompt builder, untrusted memory block, Step-1/Step-2 failover, stream guard
    ├── adapters/
    │   ├── sqlite-memory-store.ts            # MemoryStore adapter wrapping SQLite + snapshots
    │   ├── tavily-search-provider.ts         # SearchProvider adapter wrapping Tavily REST client
    │   └── ai-model-provider.ts              # ModelProvider adapter (Auto Hybrid Groq⇄Gemini + Gemini) & error classifier
    ├── temporal/
    │   ├── clock.ts                          # Clock interface + systemClock + createFrozenClock()
    │   ├── calendar.ts                       # resolveTimeZone(), getUtcRangeForLocalDate(), 14-day local calendar
    │   └── intent.ts                         # Exact date/weekday resolver ("last Tuesday" strictly before today)
    ├── db/
    │   ├── sqlite.ts                         # Schema + safe migrations (composite user_facts PK, status, parentUserMessageId, answer_snapshots, FTS5)
    │   ├── fact-extractor.ts                 # Tier-0 identity/preference extractor ("I'm Priya" + explicit forms)
    │   ├── snapshot-store.ts                 # Zero-LLM answer_snapshots extractor paired with tool URLs
    │   ├── memory-read.ts                    # Tenant-scoped reads, safe pairing (no cancelled bleed), truncation metadata, FTS5 mode:"search"
    │   └── memory-write.ts                   # Message status lifecycle, snapshot persistence, per-tenant demo seeder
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
    participant LLM as ModelProvider (Groq / Gemini)
    participant Search as TavilySearchProvider

    User->>UI: Submits prompt (sends browser IANA timeZone)
    UI->>API: POST { messages, sessionId, timeZone, modelProvider } + meow_uid cookie
    API->>API: Resolve meow_uid cookie & check 30/10m shared-key rate guard
    API->>Orch: executeChatTurnStream(input, abortSignal, deps)
    Orch->>DB: Reuse retry/regenerate row or save user turn (status='pending', userId)
    Orch->>Temp: detectExactDateRecallIntent(query, clock.now(), timeZone)
    opt Explicit date or weekday referenced
        Orch->>DB: findCrossChatMemoriesByDates (local day -> UTC bounds + answer_snapshots)
    end
    Orch->>Orch: Inject facts & past chats inside <untrusted_historical_data> (outside system)
    Orch->>LLM: Lightweight -> Groq (failover to Gemini on 429); heavy/delta -> Gemini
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
