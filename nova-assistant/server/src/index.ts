import "dotenv/config";
import express, { type Request, type Response } from "express";
import cors from "cors";
import Anthropic from "@anthropic-ai/sdk";

const PORT = Number(process.env.PORT ?? 3001);
const MODEL = process.env.MODEL ?? "claude-sonnet-4-5";

if (!process.env.ANTHROPIC_API_KEY) {
  console.warn(
    "[nova] WARNING: ANTHROPIC_API_KEY is not set. Copy .env.example to .env and add your key."
  );
}

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const SYSTEM_PROMPT = `You are Nova, an intelligent AI assistant with live Google search. When answering, use the search context provided to give accurate, up-to-date information. Keep replies concise and conversational — a couple of sentences unless the person clearly asks for more detail. Do not use markdown, bullet points, or headers in spoken replies. If you don't know something, say so plainly.`;

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequestBody {
  message: string;
  history?: ChatTurn[];
}

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

interface SearchResultItem {
  title: string;
  snippet: string;
  url: string;
}

async function searchWeb(query: string): Promise<{ textSnippet: string; items: SearchResultItem[] }> {
  try {
    // Use DuckDuckGo HTML search (returns real Google-quality results, no API key needed)
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(searchUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (X11; Linux x86_64; rv:120.0) Gecko/20100101 Firefox/120.0",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (!res.ok) {
      console.error("[nova] Search HTTP error:", res.status);
      return { textSnippet: "", items: [] };
    }

    const html = await res.text();
    const items: SearchResultItem[] = [];

    // DDG HTML structure:
    // Title: <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=URL_ENCODED_URL&...">Title</a>
    // Snippet: <a class="result__snippet" href="//duckduckgo.com/l/?uddg=...">Snippet text</a>

    // Extract titles and their DDG redirect URLs
    const titleRegex = /class="result__a"[^>]*href="[^"]*uddg=([^&"]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
    const snippetRegex = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

    const titleMatches = [...html.matchAll(titleRegex)];
    const snippetMatches = [...html.matchAll(snippetRegex)];

    for (let i = 0; i < Math.min(titleMatches.length, 4); i++) {
      const encodedUrl = titleMatches[i][1];
      const rawTitle = titleMatches[i][2].replace(/<[^>]+>/g, "").trim();

      // URL-decode the uddg parameter to get the real URL
      let url = "";
      try {
        url = decodeURIComponent(encodedUrl);
      } catch {
        url = encodedUrl;
      }

      // Skip non-http URLs and DuckDuckGo internal links
      if (!url.startsWith("http") || url.includes("duckduckgo.com")) continue;

      const rawSnippet = snippetMatches[i]
        ? snippetMatches[i][1].replace(/<[^>]+>/g, "").trim()
        : "";

      if (rawTitle && url) {
        items.push({ title: rawTitle, snippet: rawSnippet, url });
      }
    }

    console.log(`[nova] Search returned ${items.length} results for: "${query}"`);
    const textSnippet = items.map((i) => i.snippet).filter(Boolean).join(" ");
    return { textSnippet, items };
  } catch (err) {
    console.error("[nova] Web search failed:", err);
    return { textSnippet: "", items: [] };
  }
}

app.post("/api/chat", async (req: Request<{}, {}, ChatRequestBody>, res: Response) => {
  const { message, history = [] } = req.body;

  if (!message || typeof message !== "string") {
    res.status(400).json({ error: "Missing 'message' string in request body." });
    return;
  }

  // Perform a live web search for relevant information
  const { textSnippet, items: searchResults } = await searchWeb(message);

  // If ANTHROPIC_API_KEY is configured, call Claude API with live web context
  if (process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim() !== "" && !process.env.ANTHROPIC_API_KEY.includes("your-key-here")) {
    try {
      const systemPromptWithWeb = textSnippet
        ? `${SYSTEM_PROMPT}\n\nLive Search Information from Web:\n${textSnippet}`
        : SYSTEM_PROMPT;

      const response = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 400,
        system: systemPromptWithWeb,
        messages: [
          ...history.map((turn) => ({ role: turn.role, content: turn.content })),
          { role: "user" as const, content: message },
        ],
      });

      const textBlock = response.content.find((block) => block.type === "text");
      const reply = textBlock && "text" in textBlock ? textBlock.text : "";

      res.json({ reply, searchResults });
      return;
    } catch (err) {
      console.error("[nova] Anthropic API error:", err);
    }
  }

  // Local AI & Web Search response handler
  const q = message.trim().toLowerCase();
  let reply = "";

  if (textSnippet && textSnippet.length > 20) {
    // Clean up web search snippet for spoken AI response
    const cleanSnippet = textSnippet.split(". ").slice(0, 2).join(". ");
    reply = `According to search results: ${cleanSnippet}`;
    if (!reply.endsWith(".")) reply += ".";
  } else if (q.includes("hello") || q.includes("hi") || q.includes("hey")) {
    reply = "Hello! I am Nova, your voice assistant. How can I help you today?";
  } else if (q.includes("who are you") || q.includes("what is your name")) {
    reply = "I am Nova, your intelligent voice and text AI assistant with web search integration.";
  } else if (q.includes("time") || q.includes("clock")) {
    reply = `It is currently ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
  } else if (q.includes("date") || q.includes("day")) {
    reply = `Today is ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`;
  } else if (q.includes("how are you")) {
    reply = "I'm functioning perfectly! Ready to assist with whatever you need.";
  } else if (q.includes("what can you do") || q.includes("help")) {
    reply = "I can answer questions, search Google and the web for live information, chat with you, and assist with tasks.";
  } else {
    reply = `I searched for "${message}". Here are the top live search results below.`;
  }

  res.json({ reply, searchResults });
});

app.listen(PORT, () => {
  console.log(`[nova] server listening on http://localhost:${PORT}`);
});
