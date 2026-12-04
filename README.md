# Meow — Temporal-Aware Web Search Agent

A fast Next.js 15 (App Router) TypeScript chat agent equipped with live **Tavily web search (`webSearch`)** and bounded **cross-chat temporal memory (`searchMemory`)**, built to track dates in the user's local timezone and re-verify stored answers cleanly across multi-day conversations.

---

## Quickstart (`npm install` → `npm run dev`)

> **Runtime note:** Works on Node `>= 20.11` with `better-sqlite3` (optional native build), or automatically falls back to built-in `node:sqlite` on **Node `>= 22.5`**.

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure API Keys
Copy `.env.example` to `.env.local` (or `.env`):
```bash
cp .env.example .env.local
```
Set your Tavily search key and **at least one** LLM provider key (both enable **Auto Hybrid** failover):
```env
TAVILY_API_KEY=tvly-...

GROQ_API_KEY=gsk_...                   # Fast path in Auto Hybrid (~1,000 req/day at console.groq.com)
GOOGLE_GENERATIVE_AI_API_KEY=AIza...   # Gemini fallback & high-quota routing (aistudio.google.com)
```
> You can also enter browser-scoped override keys or switch between **Auto Hybrid (Recommended)** and **Gemini 3.5 Flash Lite** in the top-right **Model Routing** panel.

### 3. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

---

## Seeding & Running Tests

### Seed Multi-Day Temporal Timeline
Run the standalone seed script to populate `local.sqlite` with timestamped conversations and structured `answer_snapshots` anchored to **3 November**, **Last Tuesday**, and **Monday**:
```bash
npm run seed
```
Then try asking in a fresh chat:
- *"On Monday we shortlisted 5 CRM tools for a 20-person sales team. Has any of them changed pricing or shipped something big since?"*
- *"What did I ask you on 3 November? Is your answer still correct today?"*
- *"Last Tuesday I asked you about Postgres hosting. Has any pricing changed since then?"*

### Verify Build & Unit Tests
```bash
npm test         # Frozen-clock temporal, snapshot, memory isolation, rate-limit, & failover tests
npm run lint     # TypeScript typecheck
npm run build    # Production Next.js build
```

---

## Deployment Notes (Persistent Live Demo)

- Multi-user memory isolation works silently via an `HttpOnly` `meow_uid` browser cookie (`PRIMARY KEY (userId, factKey)` in SQLite), plus a 30 msg / 10 min shared-key rate guard (BYOK keys bypass).
- **Important:** Because this app persists WAL SQLite (`local.sqlite`), deploy it to a persistent Node host with a mounted disk (e.g., **Railway**, **Render**, or **Fly.io** with `SQLITE_DB_PATH=/data/local.sqlite` and `npm run build && npm run start`) rather than ephemeral serverless hosts like Vercel.

See [DESIGN.md](./DESIGN.md) for the one-page architectural overview and [ARCHITECTURE.md](./ARCHITECTURE.md) for the implementation map.
