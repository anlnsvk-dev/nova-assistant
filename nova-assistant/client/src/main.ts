import "./style.css";
import { isSpeechSupported, listenOnce, speak, stopSpeaking } from "./speech";
import { askNova, type ChatTurn, type SearchResultItem } from "./api";
import { OrbVisualizer, type OrbState } from "./visualizer";

const micBtnEl = document.getElementById("mic-btn") as HTMLButtonElement;
const chatFormEl = document.getElementById("chat-form") as HTMLFormElement;
const chatInputEl = document.getElementById("chat-input") as HTMLInputElement;
const canvasEl = document.getElementById("orb-canvas") as HTMLCanvasElement;
const statusEl = document.getElementById("status-label") as HTMLSpanElement;
const logEl = document.getElementById("log") as HTMLDivElement;

const visualizer = new OrbVisualizer(canvasEl);
visualizer.start();

let state: OrbState = "idle";
let stopListening: (() => void) | null = null;
let history: ChatTurn[] = [];
let micStream: MediaStream | null = null;
let audioCtx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let ampRaf = 0;

function setState(next: OrbState) {
  state = next;
  visualizer.setState(next);
  statusEl.textContent = next;
  statusEl.dataset.active = String(next !== "idle");
  if (micBtnEl) {
    micBtnEl.dataset.listening = String(next === "listening");
  }
}

function removeWelcomeCard() {
  const welcomeCard = logEl.querySelector(".welcome-card");
  welcomeCard?.remove();
}

function logLine(tag: "you" | "nova" | "system", text: string, searchResults?: SearchResultItem[]) {
  removeWelcomeCard();

  const turnEl = document.createElement("div");
  turnEl.className = "turn";

  const msgLine = document.createElement("div");
  msgLine.className = `message-line ${tag === "you" ? "user" : tag === "nova" ? "nova" : "system"}`;
  msgLine.innerHTML = `<span class="tag">${tag}</span><span class="text"></span>`;
  msgLine.querySelector(".text")!.textContent = text;
  turnEl.appendChild(msgLine);

  // If search results are returned, render search cards in the main stage above
  if (searchResults && searchResults.length > 0) {
    const gridEl = document.createElement("div");
    gridEl.className = "search-results-grid";

    for (const item of searchResults) {
      const card = document.createElement("div");
      card.className = "search-card";
      card.innerHTML = `
        <a class="search-card-title" href="${item.url}" target="_blank" rel="noopener noreferrer">
          ${item.title} ↗
        </a>
        <span class="search-card-url">${item.url}</span>
        <div class="search-card-snippet">${item.snippet}</div>
      `;
      gridEl.appendChild(card);
    }
    turnEl.appendChild(gridEl);
  }

  logEl.appendChild(turnEl);
  logEl.scrollTop = logEl.scrollHeight;
}

async function startMicAnalyser() {
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(micStream);
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!analyser) return;
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((sum, v) => sum + v, 0) / data.length / 255;
      visualizer.setAmplitude(avg * 1.8);
      ampRaf = requestAnimationFrame(tick);
    };
    tick();
  } catch {
    // Mic amplitude is visual only
  }
}

function stopMicAnalyser() {
  cancelAnimationFrame(ampRaf);
  analyser = null;
  micStream?.getTracks().forEach((t) => t.stop());
  micStream = null;
  audioCtx?.close().catch(() => { });
  audioCtx = null;
  visualizer.setAmplitude(0);
}

async function handleTurn(transcript: string) {
  logLine("you", transcript);
  setState("thinking");

  try {
    const res = await askNova(transcript, history);
    history.push({ role: "user", content: transcript });
    history.push({ role: "assistant", content: res.reply });
    history = history.slice(-12);

    logLine("nova", res.reply, res.searchResults);
    setState("speaking");
    await speak(res.reply);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Something went wrong.";
    logLine("system", `error — ${msg}`);
  } finally {
    setState("idle");
  }
}

async function startListening() {
  if (!isSpeechSupported()) {
    logLine(
      "system",
      "Speech recognition is not supported in this browser. You can type search queries in the chat bar below!"
    );
    return;
  }

  setState("listening");
  await startMicAnalyser();

  const { promise, stop } = listenOnce();
  stopListening = stop;

  const result = await promise;
  stopMicAnalyser();
  stopListening = null;

  if (!result.ok) {
    if (result.reason === "denied") {
      logLine("system", "Microphone access denied. Please allow mic permission in your browser address bar.");
    } else if ((result as any).reason === "network") {
      logLine("system", "Speech service network error. You can type your query in the search bar below!");
    } else if (result.reason !== "no-speech" && result.reason !== "aborted") {
      logLine("system", `Listening note — ${result.reason}. You can also type your query below.`);
    }
    setState("idle");
    return;
  }

  if (!result.transcript) {
    setState("idle");
    return;
  }

  await handleTurn(result.transcript);
}

function toggleVoice() {
  if (state === "idle") {
    void startListening();
  } else if (state === "listening") {
    stopListening?.();
    stopMicAnalyser();
    setState("idle");
  } else if (state === "speaking") {
    stopSpeaking();
    setState("idle");
  }
}

micBtnEl?.addEventListener("click", toggleVoice);

chatFormEl?.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = chatInputEl.value.trim();
  if (!text || state === "thinking") return;

  if (state === "listening") {
    stopListening?.();
    stopMicAnalyser();
  } else if (state === "speaking") {
    stopSpeaking();
  }

  chatInputEl.value = "";
  void handleTurn(text);
});

setState("idle");

if (!isSpeechSupported()) {
  logLine(
    "system",
    "Web Speech API isn't supported in this browser. Type any query in the input bar below!"
  );
}
