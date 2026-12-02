# Temporal-Aware Web Search Agent

A fast Next.js 15 (App Router) TypeScript chat agent with **one tool (`webSearch`)**, built to answer live-web questions and resolve relative or exact temporal references across multi-day conversations.

---

## Quickstart

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure API Keys
Copy `.env.example` to `.env.local` (or `.env`):
```bash
cp .env.example .env.local
```
Set your Tavily search key and **at least one** LLM provider key:
```env
TAVILY_API_KEY=tvly-...

# Recommended fast free tiers:
GROQ_API_KEY=gsk_...                   # Fastest free tier (~1,000/day at console.groq.com)
GOOGLE_GENERATIVE_AI_API_KEY=AIza...   # Gemini 3.1 Flash Lite (500/day free at aistudio.google.com)

# Optional paid providers:
OPENAI_API_KEY=sk-proj-...
ANTHROPIC_API_KEY=sk-ant-...
```
> You can also enter or switch keys and model providers directly in the UI via the top-right **Settings (⚙)** modal.

### 3. Run the App
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

---

## Testing Temporal + Web Search Queries

Click **"Load Demo Timeline"** on the welcome card (or run `npm run seed`) to seed `local.sqlite` with timestamped conversations anchored to **3 November**, **Last Tuesday**, and **Monday**, then test:

- *"On Monday we shortlisted 5 CRM tools for a 20-person sales team. Has any of them changed pricing or shipped something big since?"*
- *"What did I ask you on 3 November? Is your answer still correct today?"*
- *"Last Tuesday I asked you about Postgres hosting. Has any pricing changed since then?"*

See [DESIGN.md](DESIGN.md) for the architectural breakdown.
