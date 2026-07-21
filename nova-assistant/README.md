# NOVA — Voice Assistant (Jarvis-inspired)

A browser-based voice assistant, built with TypeScript end to end:

- **Client**: Vite + TypeScript. Uses the Web Speech API for speech-to-text (listening) and speech synthesis (talking back). Renders a reactive HUD-style orb that responds to your live mic input.
- **Server**: Node + Express + TypeScript. A thin proxy that forwards your message to the Anthropic API (Claude) and returns the reply. Keeps your API key on the server, never in the browser.

> Note on naming: "JARVIS" is Marvel/Disney IP, so this ships under an original name, **NOVA**. Feel free to rename it for your own personal, non-published use — just don't ship "JARVIS" branding if you ever put this in a portfolio or demo publicly.

## How it works

```
[ mic ] → Web Speech API (STT) → transcript
                                     │
                                     ▼
                        POST /api/chat  (client → server)
                                     │
                                     ▼
                     Anthropic Messages API (Claude)
                                     │
                                     ▼
                        reply text (server → client)
                                     │
                                     ▼
              Web Speech API (TTS) speaks it + shows in transcript log
```

## Setup

### 1. Server

```bash
cd server
cp .env.example .env
# open .env and paste your Anthropic API key
npm install
npm run dev
```

Runs on `http://localhost:3001`.

Get an API key at https://console.anthropic.com/settings/keys — you'll need billing set up on the account to make calls.

### 2. Client

In a second terminal:

```bash
cd client
npm install
npm run dev
```

Runs on `http://localhost:5173` and proxies `/api/*` requests to the server.

### 3. Use it

Open the client URL in **Chrome or Edge** (Web Speech API support is inconsistent in Firefox/Safari). Click the orb, allow mic access, and talk. Click again to stop listening early.

## Project structure

```
nova-assistant/
├── server/
│   ├── src/index.ts        # Express server + Anthropic API call
│   ├── .env.example
│   └── package.json
└── client/
    ├── index.html
    ├── src/
    │   ├── main.ts          # app wiring / state machine
    │   ├── speech.ts        # Web Speech API wrapper (STT + TTS)
    │   ├── api.ts            # calls the backend
    │   ├── visualizer.ts     # canvas orb, reacts to mic amplitude
    │   └── style.css
    └── package.json
```

## Where to take it next

- **Wake word** ("Hey Nova") — needs a small always-listening keyword model (e.g. Porcupine); browser Speech API alone can't do "always on" reliably.
- **Streaming responses** — swap the single `messages.create` call for a streamed response so Nova starts talking before the full reply is ready.
- **Memory** — persist conversation history (currently kept in memory per session; add a DB or `localStorage` for persistence across reloads).
- **Actions** — let Claude call tools (open a site, set a timer, run a search) via Anthropic's tool-use API.
