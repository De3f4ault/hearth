# Hearth

**Hearth** is a local-first AI workspace for [Ollama](https://ollama.com/) and cloud LLM providers, built with Next.js 15, React 19, Prisma + SQLite, and the Vercel AI SDK.

---

## Features (v1.0)

- **Multi-Provider Routing:** Seamless switching between local **Ollama** and cloud providers (**Groq**, **NVIDIA NIM**, **OpenRouter**, **Google Gemini**) via an isolated Provider Adapter registry.
- **Streaming Chat + Continue:** Real-time SSE streaming with **Stop**, **Retry**, **Regenerate**, and **in-place Continue** (resumes stopped or token-limited responses without creating extra chat turns).
- **Tree-Based Conversation Branching:** Edit any prompt or regenerate responses to create sibling branches with `< 1 / N >` navigation (`parentId` + `activeLeafId`).
- **Transparent Thinking Blocks:** Collapsible reasoning traces with elapsed thinking duration and automatic dimming once final output begins.
- **Multimodal & File Context:**
  - Image uploads (drag-and-drop, clipboard paste, or unified paperclip picker) with **vision-capability gating** and mid-composition switch guards.
  - Text & code file uploads (`.py`, `.ts`, `.go`, `.rs`, `Dockerfile`, `.md`, etc.) with binary detection, per-conversation **local `num_ctx` warning banner** (`[Use 8k] [Use 16k] [Use 32k]`), and a **resizable DeepSeek-style side viewer** (with Markdown preview, syntax highlighting, and Raw toggle).
- **Rich Rendering & Performance:** Throttled streaming Markdown (`75ms` flush-on-end), Prism syntax highlighting, bounded LRU Mermaid diagram caching, `React.memo` message rows, `content-visibility: auto`, auto-folding long prompts, and a scroll-to-bottom button.
- **Resilient Background Engine:** `F5`-proof chat streams, background model pulls with layer progress, and fast background AI title generation.
- **Model Management & Usage Tracking:** Pull/delete/unload local models with RAM/VRAM stats, plus OpenRouter credit balances and Groq rate-limit tracking.
- **Production-Ready:** Multi-stage `Dockerfile`, `docker-compose.yml`, Next.js `standalone` output, and self-hosted `Inter` + `JetBrains Mono` fonts.

---

## Screenshots

<!-- Add screenshots of Hearth's chat UI, side file viewer, branching, and /models view here -->
- *Chat Workspace & Side File Viewer — coming soon*
- *Horizontal Multi-Provider Model Selector — coming soon*
- *Models & Quota Dashboard — coming soon*

---

## Prerequisites

- **Node.js** `20+`
- **pnpm** (`corepack enable` or `npm install -g pnpm`)
- **Ollama** installed and running locally (`http://localhost:11434` by default)

---

## Installation

1. **Install dependencies:**

   ```bash
   pnpm install
   ```

2. **Configure environment variables:**

   Ensure `.env` contains your SQLite database path (and optional cloud provider API keys):

   ```env
   DATABASE_URL="file:./data/hearth.db"
   # Optional overrides & cloud providers:
   # OLLAMA_BASE_URL="http://localhost:11434"
   # GROQ_API_KEY=""
   # NVIDIA_API_KEY=""
   # OPENROUTER_API_KEY=""
   # GOOGLE_GENERATIVE_AI_API_KEY=""
   ```

3. **Sync database schema & generate Prisma client:**

   ```bash
   pnpm prisma db push --config prisma7.config.ts
   pnpm prisma generate --config prisma7.config.ts
   ```

---

## Running Locally

Start the development server with Turbopack:

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Building for Production

Create an optimized production build (`output: "standalone"` is enabled in `next.config.ts`):

```bash
pnpm build
```

Run the production server locally:

```bash
# Recommended for standalone builds:
PORT=3000 node .next/standalone/server.js

# Or via Next CLI:
pnpm start
```

> **Note:** When launching `node .next/standalone/server.js` directly, ensure `DATABASE_URL` points to an existing database file (for example `DATABASE_URL="file:$(pwd)/data/hearth.db"`).

---

## Running with Docker

Hearth ships with a multi-stage `Dockerfile` (Next.js standalone output) and a `docker-compose.yml` that starts both **Hearth** and **Ollama** with persistent named volumes:

```bash
docker compose up --build -d
```

- Hearth UI: [http://localhost:3000](http://localhost:3000)
- The default Compose port is bound to localhost and is not exposed to other devices on the LAN.
- Hearth reaches Ollama over the Compose network at `http://ollama:11434` (`OLLAMA_BASE_URL`).
- SQLite data persists in the `hearth_data` volume (`/app/data/hearth.db`).
- Downloaded Ollama models persist in the `ollama_data` volume (`/root/.ollama`).

For LAN access through the Caddy HTTPS overlay, run:

```bash
docker compose -f docker-compose.yml -f docker-compose.tls.yml up --build -d
```

---

## Architecture Overview

### Tech Stack
- **Framework:** Next.js 15 App Router (Turbopack, standalone output) + React 19 + TypeScript
- **Styling & UI:** Tailwind CSS v4, shadcn/Base UI primitives, Lucide icons, Sonner toasts
- **AI & Streaming:** `ai` SDK (`streamText`, `generateText`), `@ai-sdk/react` (`Chat`), `ai-sdk-ollama`, `@ai-sdk/groq`, `@ai-sdk/openai`, `@ai-sdk/google`
- **Persistence:** Prisma 7 (`@prisma/adapter-better-sqlite3`) + SQLite
- **Client State:** SWR for conversations/models/settings + root-level React Context providers

### Decoupling Architecture

Hearth decouples long-running AI operations from transient UI components and HTTP request lifecycles so user navigation, dialog closes, and browser refreshes (`F5`) never interrupt background work:

1. **Chat Generation (`ActiveGenerationsProvider` + `lib/ai/active-streams.ts`):**
   - `ActiveGenerationsProvider` lives at the root layout and holds live `@ai-sdk/react` `Chat` instances keyed by conversation ID, keeping streams alive across `/chat`, `/models`, and `/settings` navigation.
   - `POST /api/chat` decouples `streamText` from `req.signal` using a `globalThis.__hearthActiveStreams` `AbortController` registry. Mid-stream `F5` reloads reconnect via `ChatPanel` polling while the server finishes persisting tokens and `stopReason` to SQLite (`sweepStaleStreams()` explicitly excludes active server stream IDs).
   - Explicit cancellation goes through `POST /api/chat/[id]/stop` (or `POST /api/models/unload`).

2. **Model Pulls (`ActivePullsProvider` + `lib/ollama/active-pulls.ts`):**
   - `PullModelDialog` enqueues a pull via `ActivePullsProvider` and closes immediately; progress renders in the **Active Downloads** panel on `/models`.
   - `POST /api/models/pull` manages a `globalThis.__hearthActivePulls` registry with bounded `O(layers)` snapshots and a subscriber `Set`, independent of `req.signal`. Closing the dialog or reloading the page unsubscribes the HTTP reader without aborting Ollama.
   - Explicit cancellation goes through `POST /api/models/pull/[name]/cancel`.

3. **AI Title Generation (`POST /api/conversations/[id]/title`):**
   - Deduplicates in-flight jobs via `globalThis.__hearthActiveTitleJobs` and fires a detached promise running `generateText` (using Groq if configured, falling back to local Ollama) with `think: false`, `temperature: 0.3`, and `num_predict: 20`.
   - `ActiveGenerationsProvider` polls `mutateConversations()` with exponential backoff (`1s, 2s, 3s, 5s, 8s`) and persists pending poll state across `F5` via `sessionStorage`.

4. **Branching Message Tree:**
   - Each `Message` has a self-referential `parentId` (`@relation("MessageTree")`) and `Conversation.activeLeafId` tracks the active branch tip, enabling prompt editing, regeneration, in-place continuation, and `< 1 / N >` sibling branch switching without overwriting history.

---

## What's Next (v2 Roadmap)

- **RAG & Knowledge Base:** Local document ingestion, chunking, embeddings, and retrieval.
- **MCP & Agentic Tools:** Local Model Context Protocol server integration (filesystem, terminal tools) with human-in-the-loop approval.
