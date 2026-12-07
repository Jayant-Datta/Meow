# Meow — Temporal-Aware Web Search & Memory Chat Agent

**Meow** is a full-stack TypeScript AI research assistant built on **Next.js 15 (App Router)**, combining sub-2-second streaming inference, live date-bounded **Tavily web search**, and timezone-accurate **cross-chat SQLite memory** with structured claim snapshots.

Designed with **Hexagonal Architecture (Ports & Adapters)**, Meow solves three hard production agent problems without extra LLM router calls or external infrastructure:
1. **Free-Tier Speed Without Fragility:** Pairs ultra-fast Groq inference (`openai/gpt-oss-120b`) with automatic Step-1 and mid-turn Step-2 failover to Google Gemini (`gemini-3.5-flash-lite` + multi-model fallback chain).
2. **Accurate Multi-Day Temporal Recall:** Resolves relative dates (*"yesterday"*, *"last Tuesday"*, *"3 November"*) strictly in the user's browser IANA timezone, backed by deterministic pre-fetching, SQLite FTS5 full-text search, and structured `answer_snapshots`.
3. **Claim-Level Live Web Diffing:** Tracks extracted claims (`entity`, `attribute`, `value`, `sourceUrl`, `asOfLocalDate`) so follow-up verification queries run date-bounded searches (`start_date`) rather than burning tool steps re-reading old prose.

> For deep-dive engineering notes, see [DESIGN.md](./DESIGN.md) (architectural boundaries & tradeoffs) and [ARCHITECTURE.md](./ARCHITECTURE.md) (module-level specification).

---

## Key Features & Engineering Highlights

### 1. Hybrid LLM Routing & Zero-Drop Failover
- **Auto Hybrid (`auto`, Recommended) + Direct Gemini (`google`):** Simple, fast queries hit **Groq (`openai/gpt-oss-120b`)** first (~1–1.8s response time) under a token-conscious diet (`COMPACT_GROQ_HISTORY_BUDGET` capping history at 2,600 chars + compact `300`-char search snippets).
- **Smart Pre-Routing (`shouldPreferHighQuotaModel`):** Temporal delta checks (*"changed since Monday"*, *"still correct"*), multi-entity comparisons (*"shortlist 5 CRM tools"*), and payloads `> 2,600` chars skip Groq's 8K TPM ceiling and route straight to Gemini.
- **Step-1 & Mid-Turn Step-2 Failover:**
  - If Step 1 returns a `429` or stream error before headers commit, the orchestrator cleanly restarts the turn on Gemini.
  - If Groq executes `webSearch`/`searchMemory` in Step 1 and hits `429` in Step 2 before streaming text, Meow synthesizes the final response on Gemini directly from `<gathered_tool_results>` without re-running tools.
- **Gemini Upstream Resilience:** Enforces a `5s` initial-header timeout across `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-3-flash-preview` on `429`, `503`, `404`, or stalled streams while caching multi-step `thoughtSignature` tokens.

### 2. Three-Tier Temporal Memory & Structured Answer Snapshots
- **Timezone-Injected Temporal Engine (`Clock` + `Intl`):** Every request sends the client's IANA timezone (e.g., `Asia/Calcutta`), generating a **14-day local reference calendar** inside the system prompt so UTC midnight boundaries never skew *"yesterday"* or *"last Tuesday"* (resolved strictly prior to today).
- **Tier 0 — Persistent User Facts (`user_facts`):** Narrow structural regexes extract profile/preference cues (e.g., `"I'm Priya"`, `"preference: short answers"`, while filtering out verbs like `"I'm evaluating"`) in `O(1)` time.
- **Tier 1 — Deterministic Date Pre-Fetch (`<0.5 ms`):** When a prompt references a date or weekday, `detectExactDateRecallIntent` queries local-day UTC boundaries across prior sessions before invoking the LLM.
- **Tier 2 — On-Demand `searchMemory` Tool:** Exposes a bounded 45-day catalog (up to `35` items with explicit `truncated: true` and `totalInWindow` metadata so the model never hallucinates absence), cross-chat `read`, and Porter-stemmed SQLite **FTS5** keyword `search`.
- **Deterministic `answer_snapshots`:** At turn completion, Meow parses structured claims from lists, tables, and retrieved `webSearch` URLs in ~0.1 ms (zero secondary LLM call) and stores them with `asOfLocalDate`.

### 3. Direct Tavily REST Integration
- Replaces outdated SDK wrappers with direct `POST https://api.tavily.com/search` calls supporting `start_date`, `end_date`, `time_range`, `search_depth` (`basic` / `advanced`), and `topic` (`general` / `news`).
- **Auto-Relax on Strict Date Filters:** If a `start_date`-bounded query returns `0` results (common for undated SaaS pricing pages), it automatically relaxes `start_date` once and flags `dateFilterRelaxed: true` to the agent.
- **5-Minute TTL Cache:** Process-local cache (`100` entries max) prevents duplicate API calls on retries or overlapping lookups.

### 4. Zero-Login Multi-Tenancy, Security & Turn Lifecycle
- **Anonymous Browser Isolation (`meow_uid`):** Issues a `1-year`, `HttpOnly`, `SameSite=Lax` UUID v4 cookie per browser. Every query, session, snapshot, and `user_facts` row (`PRIMARY KEY (userId, factKey)`) is tenant-scoped without login friction.
- **Shared-Key Abuse Guard:** Sliding-window rate limiter enforces **30 messages / 10 minutes** per `meow_uid` when using server `.env` keys (`HTTP 429` + `Retry-After`). Users providing their own keys (**BYOK** via the Model Routing modal) bypass the limit.
- **Prompt Injection Defense:** Retrieved web snippets, past Q&As, snapshots, and user facts are strictly isolated inside `<untrusted_historical_data>` in the user turn—never interpolated into `systemPrompt`.
- **Safe Cancellation & Retry State Machine:** Tracks `status` (`pending` | `complete` | `cancelled` | `error`) and `parentUserMessageId`. Aborting mid-stream marks the prompt `cancelled` so subsequent follow-ups never pair with or answer stopped turns; retries reuse the existing user row cleanly.

### 5. Responsive UX & Client Craft
- **Ink-Sketch Opening Sequence (`MeowIntroSplash`):** Session-gated SVG stroke animation (`sessionStorage`) that draws the sitting cat mascot and wordmark, then glides and scales directly into the welcome emblem (`prefers-reduced-motion` respected; click or `Esc`/`Enter`/`Space` skips).
- **Time-Adaptive Greeting & Theme:** Automatically switches Light (`06:00–17:59`) and Dark (`18:00–05:59`) themes pre-paint (zero FOUC) and live with the local clock, with period-scoped manual overrides (`meow-theme-override`), plus morning/afternoon/evening local greetings.
- **Mobile-Pinned Shell & Desktop Sidebar:** Pinned visual viewport (`fixed inset-0 lg:static`) keeps header and composer locked on mobile while only the conversation stream scrolls; collapsible grouped history drawer (`Today`, `Yesterday`, `Previous 7 days`, `Earlier`) with live filtering and 2-step delete confirmation.
- **Transparent Execution Trace:** Renders inspectable `webSearch` source cards, `searchMemory` catalog/read/FTS badges, collapsible `<thought>` accordions, latency timers, and GitHub-Flavored Markdown tables/code blocks with one-click copy.

---

## Architecture & Data Flow Diagrams

### High-Level Hexagonal Architecture (Ports & Adapters)

```mermaid
flowchart LR
    UI["Client Workspace UI (React 19 + Browser TZ)"] -->|"POST /api/chat + meow_uid Cookie"| API["chat/route.ts + Sliding Rate Guard"]
    API -->|"Clock + Typed Ports"| Orch["Agent Orchestrator (orchestrator.ts)"]

    subgraph Ports["Core Ports (src/lib/ports.ts)"]
        P1["ModelProvider"]
        P2["SearchProvider"]
        P3["MemoryStore"]
        P4["Clock"]
    end

    Orch --> Ports
    P1 --> LLM["AiModelProvider (Groq gpt-oss-120b <-> Gemini 3.5 Flash Lite)"]
    P2 --> Web["TavilySearchProvider (REST /search + 5m TTL Cache)"]
    P3 --> DB["SqliteMemoryStore (WAL SQLite + FTS5 + answer_snapshots)"]
```

### Auto Hybrid Routing & Failover Pipeline

```mermaid
flowchart TD
    Q["Incoming Turn + Untrusted Memory Context"] --> Check{"Delta Check, Shortlist, or Context > 2600 chars?"}
    Check -- "Yes (High Quota)" --> GemDirect["Gemini 3.5 Flash Lite (Fallback: 3.1-flash-lite -> 3-flash-preview)"]
    Check -- "No (Fast Path)" --> Groq["Groq openai/gpt-oss-120b (Compact History + 300-char Snippets)"]

    Groq --> Step1{"Step 1 Headers / First Chunk"}
    Step1 -- "OK" --> Step2{"Step 2+ Tool Calls -> Final Synthesis"}
    Step1 -- "429 / Error before stream" --> GemRestart["Restart Turn cleanly on Gemini"]

    Step2 -- "Text Streams Normally" --> Save["Persist Assistant Turn + Answer Snapshot"]
    Step2 -- "429 Before Text Emitted" --> Synth["Synthesize once on Gemini via gathered_tool_results"]
    Synth --> Save
    GemRestart --> Save
    GemDirect --> Save
```

### End-to-End Request & Temporal Verification Sequence

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Client UI (page.tsx)
    participant API as POST /api/chat (route.ts)
    participant Orch as Orchestrator (orchestrator.ts)
    participant Temp as Temporal Engine (calendar / intent)
    participant DB as SqliteMemoryStore (SQLite + FTS5)
    participant LLM as ModelProvider (Groq / Gemini)
    participant Web as Tavily REST /search

    User->>UI: Submits query (attaches browser IANA timeZone)
    UI->>API: POST { messages, sessionId, timeZone, modelProvider } + meow_uid
    API->>API: Resolve meow_uid cookie & enforce 30/10m rate limit (if shared keys)
    API->>Orch: executeChatTurnStream(input, abortSignal, deps)
    Orch->>DB: Deduplicate retry or save user message (status = 'pending')
    Orch->>Temp: detectExactDateRecallIntent(query, clock.now(), timeZone)
    opt Explicit Date or Relative Weekday Matched
        Orch->>DB: findCrossChatMemoriesByDates (local day -> UTC bounds + snapshots)
    end
    Orch->>Orch: Wrap facts & memory inside untrusted_historical_data block
    Orch->>LLM: Stream inference (maxSteps: 5, 14-day local calendar in systemPrompt)
    opt Web Verification Needed
        LLM->>Web: webSearch(query, startDate?, compact?)
        Web-->>LLM: Snippets + URLs (auto-relaxes empty start_date once)
    end
    opt Deeper Cross-Chat Recall Needed
        LLM->>DB: searchMemory(mode = 'catalog' | 'read' | 'search' FTS5)
        DB-->>LLM: Bounded catalog (truncated flag) or matched turns + snapshots
    end
    alt Turn Completes
        Orch->>DB: Save assistant reply, toolInvocations, & Answer Snapshot; mark 'complete'
    else Aborted (Stop) or Stream Error
        Orch->>DB: Update pending user message to 'cancelled' or 'error'
    end
```

---

## Tech Stack & Languages

| Category | Technologies & Exact Versions |
| :--- | :--- |
| **Languages** | **TypeScript `^5.9.3`** (strict mode), **SQL / SQLite FTS5**, **CSS3** (Tailwind + custom keyframes), **HTML / JSX**, **JavaScript (Node.js ESM)** |
| **Web Framework** | **Next.js `^15.5.29`** (App Router, API Route Handlers), **React `^19.3.1`**, **React DOM `^19.3.1`** |
| **AI & Streaming** | **Vercel AI SDK (`ai ^4.3.19`)**, **`@ai-sdk/groq ^1.2.9`**, **`@ai-sdk/google ^1.2.22`**, **`zod ^3.24.2`** |
| **Web Search** | Direct **Tavily REST API** (`/search`) via native `fetch` |
| **Database & Search** | **SQLite** in `WAL` mode via **`better-sqlite3 ^13.2.0`** (with automatic fallback to Node's native **`node:sqlite`**) + **FTS5** (`porter unicode61`) |
| **UI & Styling** | **Tailwind CSS `^3.4.19`**, **`lucide-react ^0.475.0`**, **`react-markdown ^9.1.0`**, **`remark-gfm ^4.0.1`**, **`clsx ^2.1.1`**, **`tailwind-merge ^3.7.1`** |
| **Utilities & Testing** | **`uuid ^11.1.1`**, **`date-fns ^4.4.0`**, **`dotenv ^16.6.1`**, **Node Test Runner (`node --test`)** |

---

## Exact Project Structure

```text
.
├── .env.example                                  # Environment variable template (Tavily, Groq, Gemini, overrides)
├── DESIGN.md                                     # Concise one-page architectural boundaries & tradeoffs
├── ARCHITECTURE.md                               # Detailed layer map & system sequence diagrams
├── README.md                                     # Project documentation (this file)
├── package.json                                  # Scripts (dev, build, start, lint, seed, test) & dependencies
├── next.config.ts                                # Next.js configuration
├── tailwind.config.ts                            # Tailwind CSS theme & font configuration
├── tsconfig.json                                 # Application TypeScript config
├── tsconfig.test.json                            # Isolated TypeScript test build config (.test-dist/)
├── scripts/
│   └── seed.mjs                                  # Standalone multi-day temporal demo seeder (3 Nov, Last Tuesday, Monday)
├── tests/
│   ├── temporal.test.ts                          # Frozen-clock timezone, IST midnight, & weekday resolution tests
│   ├── memory-store.test.ts                      # SQLite FTS5, snapshot claims, cancellation isolation, & tenant tests
│   └── orchestrator-and-tavily.test.ts           # Hybrid Step-1/Step-2 failover, Tavily start_date, & prompt tests
└── src/
    ├── app/
    │   ├── globals.css                           # Typography tokens, scrollbars, markdown prose, intro & landing animations
    │   ├── icon.svg                              # Minimalist cat-ear vector favicon
    │   ├── layout.tsx                            # Root HTML shell, pre-paint time-based theme + intro guard, fonts
    │   ├── page.tsx                              # Workspace client UI, TZ clock, live date pill, composer & Stop flow
    │   └── api/
    │       ├── chat/route.ts                     # Thin HTTP boundary: cookie tenant, rate guard -> executeChatTurnStream
    │       ├── config/route.ts                   # Reports server-side env readiness without leaking API keys
    │       └── sessions/
    │           ├── route.ts                      # GET/POST/DELETE tenant-scoped sessions & demo seeding
    │           └── [id]/route.ts                 # GET/DELETE individual session messages & cascading cleanup
    ├── components/
    │   ├── api-settings-modal.tsx                # Auto Hybrid / Gemini router selector + optional browser-scoped BYOK keys
    │   ├── cat-icons.tsx                         # Custom vector SVG marks (MeowBrandMark, CalmCatWelcomeMark, PawPrintIcon, etc.)
    │   ├── chat-sidebar.tsx                      # Time-grouped history drawer, instant search filter, & Clear All flow
    │   ├── meow-intro-splash.tsx                 # Full-viewport line-art cat sketch intro & target-coordinate glide
    │   ├── thought-accordion.tsx                 # Collapsible <thought> reasoning block renderer
    │   └── tool-call-badge.tsx                   # Expandable live trace cards for webSearch & searchMemory invocations
    └── lib/
        ├── db.ts                                 # Public DB barrel export
        ├── ports.ts                              # Hexagonal interfaces: Clock, MemoryStore, SearchProvider, ModelProvider
        ├── types.ts                              # Shared domain type definitions
        ├── tenant.ts                             # Anonymous `meow_uid` cookie resolver & `Set-Cookie` builder
        ├── rate-limit.ts                         # Sliding-window per-tenant rate guard (30 req / 10 min)
        ├── tavily.ts                             # Direct Tavily REST client with `start_date`, auto-relax, compact & 5m cache
        ├── temporal.ts                           # Temporal module barrel export
        ├── google-provider.ts                    # 5s header timeout wrapper, thoughtSignature cache, & Gemini fallback chain
        ├── adapters/
        │   ├── ai-model-provider.ts              # `ModelProvider` implementation (Auto Hybrid Groq <-> Gemini + error classifier)
        │   ├── sqlite-memory-store.ts            # `MemoryStore` implementation delegating to SQLite + snapshots
        │   └── tavily-search-provider.ts         # `SearchProvider` implementation wrapping Tavily REST client
        ├── agent/
        │   └── orchestrator.ts                   # Prompt builder, untrusted memory framing, tool wiring, & failover streaming
        ├── db/
        │   ├── sqlite.ts                         # Schema, WAL setup, composite PK migrations, & FTS5 trigger initialization
        │   ├── fact-extractor.ts                 # Tier-0 identity/preference extraction with non-name verb filtering
        │   ├── snapshot-store.ts                 # Zero-LLM claim extraction paired with webSearch URLs & `asOfLocalDate`
        │   ├── memory-read.ts                    # Tenant-scoped catalog (45d/35-item cap), safe turn pairing, & FTS5 search
        │   └── memory-write.ts                   # Session/message persistence, status lifecycle, & per-tenant demo seeder
        └── temporal/
            ├── clock.ts                          # Injectable `Clock` port (`systemClock` & `createFrozenClock`)
            ├── calendar.ts                       # IANA timezone validation, local-day UTC range mapping, & 14-day calendar
            └── intent.ts                         # Deterministic date & relative weekday resolver (`detectExactDateRecallIntent`)
```

---

## Database Schema (SQLite WAL + FTS5)

All tables run inside a single WAL-mode SQLite file (`local.sqlite` by default or `SQLITE_DB_PATH`) with safe in-place column and composite primary-key migrations on boot.

```mermaid
erDiagram
    sessions ||--o{ messages : "contains (ON DELETE CASCADE)"
    sessions ||--o{ answer_snapshots : "scopes"
    messages ||--o{ answer_snapshots : "captures claims for"
    messages ||--o{ messages_fts : "indexed via triggers into"

    sessions {
        TEXT id PK
        TEXT userId "Indexed tenant ID (meow_uid)"
        TEXT title
        DATETIME createdAt
    }

    messages {
        TEXT id PK
        TEXT sessionId FK
        TEXT userId "Indexed with createdAt"
        TEXT role "user | assistant | system | tool"
        TEXT content
        DATETIME createdAt
        TEXT toolInvocations "JSON tool call traces"
        INTEGER latencyMs
        TEXT status "pending | complete | cancelled | error"
        TEXT parentUserMessageId "Explicit Q-A turn link"
    }

    user_facts {
        TEXT userId PK "Composite PK (userId, factKey)"
        TEXT factKey PK
        TEXT factValue
        TEXT sourceSessionId
        DATETIME updatedAt
    }

    answer_snapshots {
        TEXT id PK
        TEXT messageId FK
        TEXT sessionId FK
        TEXT userId
        TEXT asOfUtc
        TEXT asOfLocalDate "YYYY-MM-DD in user TZ"
        TEXT timeZone
        TEXT claimsJson "Up to 12 entity/attribute/value claims"
        TEXT sourceUrlsJson
        DATETIME createdAt
    }

    messages_fts {
        TEXT content "FTS5 porter unicode61"
        TEXT message_id UNINDEXED
        TEXT session_id UNINDEXED
        TEXT role UNINDEXED
    }
```

---

## HTTP API Reference

| Method & Path | Purpose | Tenancy & Protection |
| :--- | :--- | :--- |
| `POST /api/chat` | Streams assistant output (`text/event-stream` Data Stream), runs `webSearch` / `searchMemory` (`maxSteps: 5`), and persists snapshots. | Resolves/sets `meow_uid` cookie; enforces `30` req / `10` min rate guard on server keys (bypassed when BYOK keys provided). |
| `GET /api/config` | Returns booleans indicating which providers (`groq`, `google`, `tavily`) are configured server-side without exposing secrets. | Read-only env check. |
| `GET /api/sessions` | Lists conversation metadata (`id`, `title`, `createdAt`, `lastActivityAt`, `messageCount`, `lastMessage`) ordered by activity. | Strictly scoped to `meow_uid` (`userId`). |
| `POST /api/sessions` | Creates a new session, or seeds a multi-day temporal timeline when `{ action: "seed" }` is passed. | Scoped to `meow_uid`. |
| `DELETE /api/sessions` | Clears all saved sessions, messages, snapshots, and extracted `user_facts` for the caller. | Scoped to `meow_uid`. |
| `GET /api/sessions/[id]` | Fetches chronological message history and tool invocations for a session. | Requires matching `sessionId` AND `userId`. |
| `DELETE /api/sessions/[id]` | Deletes a single session and cascades to its messages and snapshots. | Requires matching `sessionId` AND `userId`. |

---

## Getting Started

### Prerequisites
- **Node.js `>= 20.11`** (uses `better-sqlite3`, or falls back automatically to built-in `node:sqlite` on **Node `>= 22.5`**)
- A **Tavily API key** ([app.tavily.com](https://app.tavily.com))
- At least one LLM API key: **Groq** ([console.groq.com](https://console.groq.com)) and/or **Google Gemini** ([aistudio.google.com](https://aistudio.google.com))

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` (or `.env`):
```bash
cp .env.example .env.local
```

```env
# Web Search (Required for live webSearch tool)
TAVILY_API_KEY=tvly-...

# LLM Providers (Provide at least one; both enable Auto Hybrid failover)
GROQ_API_KEY=gsk_...
GOOGLE_GENERATIVE_AI_API_KEY=AIza...

# Optional Overrides
# GROQ_MODEL=openai/gpt-oss-120b
# GOOGLE_MODEL=gemini-3.5-flash-lite
# SQLITE_DB_PATH=local.sqlite
```

> **Browser-Level BYOK:** Users can also paste temporary Groq, Gemini, or Tavily keys and switch between **Auto Hybrid** and **Gemini 3.5 Flash Lite** inside the UI's **Model Routing** modal without editing `.env`.

### 3. Run the Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### 4. Seed Multi-Day Temporal Demo History (Optional)
Populate `local.sqlite` with timestamped cross-chat conversations and `answer_snapshots` anchored to **3 November**, **Last Tuesday**, and **Monday**:
```bash
npm run seed
```

---

## Testing & Verification

The project includes **24 deterministic unit and integration tests** written with Node's native test runner (`node --test`), using an injected frozen `Clock` (`createFrozenClock`) and mocked fetch/provider adapters so tests run offline in under a second:

| Command | Script | What It Verifies |
| :--- | :--- | :--- |
| `npm test` | `tsc -p tsconfig.test.json && node --test .test-dist/tests/*.test.js` | IST midnight boundaries, relative weekday math, FTS5 search, catalog truncation, snapshot claim pairing, cancelled `Stop` turn isolation, retry deduplication, multi-tenant SQLite isolation, `meow_uid` rate limiting, Tavily `start_date` auto-relax, and Step-1/Step-2 Hybrid failover |
| `npm run lint` | `npx tsc --noEmit` | Full strict TypeScript check across app, API routes, and components |
| `npm run build` | `next build` | Production Next.js optimization & route compilation |
| `npm run start` | `next start` | Production Node server |

---

## Deployment & Scaling Considerations

- **Persistent Volume Requirement:** Because Meow persists WAL-mode SQLite (`local.sqlite`), deploy to a persistent Node runtime with attached storage rather than ephemeral serverless functions:
  - **Recommended Hosts:** Railway, Render, or Fly.io with a mounted disk at `/data`.
  - **Environment Setup:** Set `SQLITE_DB_PATH=/data/local.sqlite`, build with `npm install && npm run build`, and start with `npm run start`.
- **Scaling Beyond One Node:** Process-local components (`local.sqlite`, in-memory 5m Tavily cache, and rate-limit buckets) are isolated behind clean abstractions in [ports.ts](./src/lib/ports.ts) (`MemoryStore`, `SearchProvider`, `ModelProvider`, `Clock`). Moving to multi-instance horizontal scaling only requires swapping `SqliteMemoryStore` for **LibSQL/Turso or Postgres** and backing the cache/rate-limiter with **Redis/Upstash**—without modifying `orchestrator.ts` or the HTTP routes.
