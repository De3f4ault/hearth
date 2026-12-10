# Hearth

**Hearth** is a local-first AI workspace for [Ollama](https://ollama.com/) and cloud LLM providers, built with Next.js 15, React 19, Prisma + SQLite, and the Vercel AI SDK.

---

## Features

- **Multi-Provider Routing:** Seamless switching between local **Ollama** and cloud providers (**Groq**, **NVIDIA NIM**, **OpenRouter**, **Google Gemini**) via an isolated Provider Adapter registry.
- **Streaming Chat + Continue:** Real-time SSE streaming with **Stop**, **Retry**, **Regenerate**, and **in-place Continue** (resumes stopped or token-limited responses without creating extra chat turns).
- **Tree-Based Conversation Branching:** Edit any prompt or regenerate responses to create sibling branches with `< 1 / N >` navigation (`parentId` + `activeLeafId`).
- **Dual-Axis Cognitive Navigator:**
  - **Left Temporal Axis (`TimelineRail`):** Hierarchical timeline scrubber grouping turns into chapters (>30-minute gaps or 20-message windows) with lightweight-model 4–6 word titles, hover prompt previews, and two-pass scroll jumping.
  - **Right Semantic Axis (`CognitiveNavigator`):** Git-style parallel-lane metro map powered by a background **Semantic Concept Ledger** (`Concept` + `MessageConcept` in SQLite). A lightweight fallback chain (`Google` → `Groq` → `OpenRouter` → `Ollama`) classifies each completed turn (`anchor`, `prerequisite_dive`, `return_to_main`, `driftScore`, and one-sentence `summary`), rendering branching/merging Bézier lanes, `×N` sustained-dive collapsing, and jump-to-message popovers.
- **Transparent Thinking Blocks:** Collapsible reasoning traces with elapsed thinking duration and automatic dimming once final output begins.
- **Multimodal & File Context:** Image uploads with vision-capability gating, text & code file uploads with binary detection, per-conversation `num_ctx` warning banner, and a resizable side file viewer.
- **Mobile-Ready PWA:** Responsive touch-first mobile UI, safe-area support, versioned app-shell service worker (`public/sw.js`), and HTTPS support via `mkcert`, Caddy, or Tailscale.
- **Mandatory LAN Authentication:** HMAC-SHA256 24h sliding `HttpOnly; SameSite=Strict` session cookies, per-IP rate limiting, and instant `sessionVersion` revocation.

---

## Prerequisites & Installation

- **Node.js** `20+`
- **pnpm** (`corepack enable` or `npm install -g pnpm`)
- **Ollama** installed and running locally (`http://localhost:11434` by default)

```bash
# 1. Install dependencies
pnpm install

# 2. Configure .env (copy from .env.example and add API keys / HEARTH_PASSWORD)
cp .env.example .env

# 3. Sync database schema & generate Prisma client
pnpm prisma db push --config prisma7.config.ts
pnpm prisma generate --config prisma7.config.ts
```

---

## Deployment Modes

Hearth supports three deployment modes:

1. **Local Dev (`localhost`)** — Fast iteration (`pnpm dev`), no auth if `HEARTH_PASSWORD` is unset, HTTP only.
2. **LAN Dev (`pnpm dev:lan`)** — Accessible on your Wi-Fi, auth required (`HEARTH_PASSWORD`), HTTPS via `mkcert` (`--experimental-https`).
3. **Production (`pnpm start` / `pnpm start:https`)** — Standalone build, used for daily use and PWA installation.

---

## Local HTTPS with mkcert (Required for PWA Install)

Browsers require HTTPS to install Hearth as a Progressive Web App (PWA). Plain HTTP on LAN (`http://192.168.x.x`) will show `"This app cannot be installed"` in Chrome.

### Step 1: Install mkcert
```bash
# macOS
brew install mkcert
mkcert -install

# Linux (Debian/Ubuntu)
sudo apt install libnss3-tools
curl -JLO "https://dl.filippo.io/mkcert/latest?for=linux/amd64"
chmod +x mkcert-linux-amd64
sudo mv mkcert-linux-amd64 /usr/local/bin/mkcert
mkcert -install

# Linux (Arch)
sudo pacman -S mkcert
mkcert -install

# Windows
choco install mkcert
mkcert -install
```

### Step 2: Find your LAN IP
```bash
# macOS/Linux
ip -4 addr | grep inet

# Windows
ipconfig | findstr IPv4
```
Example: `192.168.1.50`

### Step 3: Generate Certificate
```bash
mkdir -p .certs
mkcert -key-file .certs/hearth-key.pem -cert-file .certs/hearth.pem 192.168.1.50 localhost 127.0.0.1 ::1
```
*(Replace `192.168.1.50` with your actual LAN IP. For `pnpm dev:lan`, also add `ALLOWED_DEV_ORIGINS="192.168.1.50"` to `.env`.)*

### Step 4: Trust mkcert Root CA on Mobile
Browsers on your phone need to trust the mkcert Root CA to accept the certificate.

**Export the CA:**
```bash
mkcert -CAROOT
# Copy rootCA.pem from that directory (bash/zsh):
cp "$(mkcert -CAROOT)/rootCA.pem" ./mkcert-root-ca.crt

# Fish shell:
cp (mkcert -CAROOT)/rootCA.pem ./mkcert-root-ca.crt
```

**Android:**
1. Transfer `mkcert-root-ca.crt` to your phone (email, USB, LocalSend).
2. **Settings → Security → Encryption & Credentials → Install a Certificate → CA Certificate**.
3. Tap **"Install anyway"** → select `mkcert-root-ca.crt`.

**iOS:**
1. AirDrop or email `mkcert-root-ca.crt` to your phone.
2. **Settings → Downloaded Profile → Install**.
3. **Settings → General → About → Certificate Trust Settings** → Enable full trust for the mkcert root certificate.

### Step 5: Run HTTPS
```bash
# Dev with HTTPS + LAN access
pnpm dev:lan
# → https://192.168.1.50:3000

# Production with HTTPS
pnpm build
pnpm start:https
# → https://192.168.1.50:3000
```

> **Note:** Hearth sets `NODE_OPTIONS="--use-system-ca"` automatically in `dev:lan` and `start:https` so Node.js trusts the system `mkcert` Root CA when Next.js Server Actions verify internal HTTPS requests (alternatively, pass `NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"`).

> **Alternative HTTPS Options:** You can also use **Docker + Caddy** (`docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d` for `https://hearth.local`) or **Tailscale** (`tailscale serve https / http://localhost:3000`).

---

## Authentication & Security

Hearth uses two environment variables for security:

| Variable | Purpose |
|---|---|
| `HEARTH_PASSWORD` | Required to enable auth. If unset (or empty), Hearth allows `localhost` access only. |
| `HEARTH_SESSION_SECRET` | Auto-generated on first run via `scripts/ensure-env.mjs`. Back this up. |

- **Local dev:** `HEARTH_PASSWORD` can be unset. Auth is disabled for `localhost` (an unprotected warning banner is shown, and any non-localhost request is redirected to `/setup` or blocked with `503`).
- **LAN/Production:** `HEARTH_PASSWORD` **must** be set. Every request (even from `localhost`) requires login to prevent `Host: localhost` header spoofing on your LAN.
- **Log out all devices:** Visit `/setup` and click **"Log out all devices"** to increment `sessionVersion` in SQLite and invalidate all active sessions.
- **Data at rest:** `data/hearth.db` is a plaintext SQLite database. Access control protects it over the network, but anyone with physical access to your disk can read it. If you need encryption at rest, consider full-disk encryption (FileVault, LUKS) or SQLCipher (not yet supported — v2 consideration). Back up your data by copying `data/hearth.db` while Hearth is stopped.

---

## PWA Installation (After HTTPS is live)

Once HTTPS is working (Step 5 above):
1. **Android Chrome:** Menu → **"Install app"** (or **"Add to Home Screen"**).
2. **iOS Safari:** Share → **"Add to Home Screen"**.
3. **Desktop Chrome:** Address bar install icon.

The app launches in fullscreen, respects safe areas, and caches static shell assets offline via `public/sw.js` (`hearth-static-v2`) without ever caching `/api/*`, `/login`, or `/setup`.

---

## Troubleshooting

| Error | Fix |
|---|---|
| `NET::ERR_CERT_AUTHORITY_INVALID` | mkcert root CA not trusted on this device. Repeat Step 4. |
| `ERR_CONNECTION_REFUSED` | Server not running, or wrong port. Verify `pnpm start:https` or `pnpm dev:lan`. |
| `This app cannot be installed` | You're on HTTP, not HTTPS. Complete Step 5. |
| `AUTH_NOT_CONFIGURED` | `HEARTH_PASSWORD` not set. See `Authentication & Security` above. |
| Hydration error on mobile | Clear browser cache. If persists, open a GitHub issue with the screenshot. |

---

## Running with Docker

```bash
# Local HTTP (requires HEARTH_PASSWORD & HEARTH_SESSION_SECRET in .env)
docker compose up --build -d

# HTTPS via Caddy overlay (https://hearth.local)
docker compose -f docker-compose.yml -f docker-compose.tls.yml up --build -d
```
- Hearth UI: [http://localhost:3000](http://localhost:3000)
- The default Compose port is bound to localhost and is not exposed to other devices on the LAN.
- Ollama is bound strictly to `127.0.0.1:11434` on the host so raw Ollama is never exposed to your LAN.
- Hearth reaches Ollama over the Compose network at `http://ollama:11434` (`OLLAMA_BASE_URL`).
- SQLite data persists in the `hearth_data` volume (`/app/data/hearth.db`).
- Downloaded Ollama models persist in the `ollama_data` volume (`/root/.ollama`).
- In Docker, `HEARTH_SESSION_SECRET` is not auto-generated inside the container—generate one with `openssl rand -hex 32` and add it to your `.env` before starting Compose.
