import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import cors from "cors";
import Anthropic from "@anthropic-ai/sdk";

const PORT = Number(process.env.PORT ?? 3001);
const MODEL = process.env.MODEL ?? "claude-sonnet-4-5";

const SYSTEM_PROMPT = `You are Nova, an intelligent AI voice assistant with live web search capabilities. Answer user questions accurately and concisely using the search context provided. Keep replies natural and conversational for voice playback.`;

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

interface ChatRequestBody {
  message: string;
  history?: ChatTurn[];
}

interface SearchResultItem {
  title: string;
  snippet: string;
  url: string;
}

const app = express();
app.use(cors());
app.use(express.json());

// Handle JSON body parser errors gracefully
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err) {
    console.error("[nova] JSON parse error:", err.message);
    res.status(400).json({ error: "Invalid JSON request payload." });
    return;
  }
  next();
});

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

async function searchDuckDuckGo(query: string): Promise<SearchResultItem[]> {
  try {
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(searchUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (!res.ok) return [];
    const html = await res.text();
    const items: SearchResultItem[] = [];

    const titleRegex = /class="result__a"[^>]*href="[^"]*uddg=([^&"]+)[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
    const snippetRegex = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

    const titleMatches = [...html.matchAll(titleRegex)];
    const snippetMatches = [...html.matchAll(snippetRegex)];

    for (let i = 0; i < Math.min(titleMatches.length, 5); i++) {
      const encodedUrl = titleMatches[i][1];
      const rawTitle = titleMatches[i][2].replace(/<[^>]+>/g, "").trim();

      let url = "";
      try {
        url = decodeURIComponent(encodedUrl);
      } catch {
        url = encodedUrl;
      }

      if (!url.startsWith("http") || url.includes("duckduckgo.com")) continue;

      const rawSnippet = snippetMatches[i]
        ? snippetMatches[i][1].replace(/<[^>]+>/g, "").trim()
        : "";

      if (rawTitle && url) {
        items.push({ title: rawTitle, snippet: rawSnippet, url });
      }
    }
    return items;
  } catch (err) {
    console.error("[nova] DDG search error:", err);
    return [];
  }
}

async function searchWikipedia(query: string): Promise<SearchResultItem[]> {
  try {
    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*`;
    const res = await fetch(wikiUrl);
    if (!res.ok) return [];
    const data = await res.json();
    const searchHits = data?.query?.search || [];
    return searchHits.slice(0, 3).map((item: any) => ({
      title: `${item.title} — Wikipedia`,
      snippet: (item.snippet || "").replace(/<[^>]+>/g, "").trim(),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent((item.title || "").replace(/ /g, "_"))}`
    }));
  } catch {
    return [];
  }
}

async function searchWeb(query: string): Promise<{ textSnippet: string; items: SearchResultItem[] }> {
  let items = await searchDuckDuckGo(query);

  if (items.length === 0) {
    items = await searchWikipedia(query);
  }

  const textSnippet = items.map((i) => i.snippet).filter(Boolean).join(" ");
  return { textSnippet, items };
}

app.post("/api/chat", async (req: Request<{}, {}, ChatRequestBody>, res: Response) => {
  try {
    const { message, history = [] } = req.body || {};

    if (!message || typeof message !== "string") {
      res.status(400).json({ error: "Missing 'message' string in request body." });
      return;
    }

    const { textSnippet, items: searchResults } = await searchWeb(message);

    // If ANTHROPIC_API_KEY is configured, call Claude API
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (apiKey && apiKey.trim() !== "" && !apiKey.includes("your-key-here")) {
      try {
        const anthropic = new Anthropic({ apiKey });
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

    // Smart Local Search Response Handler
    const q = message.trim().toLowerCase();
    let reply = "";

    if (textSnippet && textSnippet.length > 15) {
      const cleanSnippet = textSnippet.replace(/&#\d+;/g, "").replace(/&quot;/g, '"');
      const firstSentences = cleanSnippet.split(". ").slice(0, 2).join(". ");
      reply = `According to search results: ${firstSentences}`;
      if (!reply.endsWith(".")) reply += ".";
    } else if (q.includes("hello") || q.includes("hi") || q.includes("hey")) {
      reply = "Hello! I am Nova, your AI assistant. What would you like to search or ask today?";
    } else if (q.includes("who are you") || q.includes("what is your name")) {
      reply = "I am Nova, your intelligent voice and text AI assistant with web search integration.";
    } else if (q.includes("time") || q.includes("clock")) {
      reply = `It is currently ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`;
    } else if (q.includes("date") || q.includes("day")) {
      reply = `Today is ${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`;
    } else if (q.includes("how are you")) {
      reply = "I'm functioning perfectly! Ready to help with your search.";
    } else if (searchResults.length > 0) {
      reply = `I found ${searchResults.length} search results for "${message}". Check them out below!`;
    } else {
      reply = `I searched for "${message}". Check the top web results displayed below!`;
    }

    res.json({ reply, searchResults });
  } catch (err) {
    console.error("[nova] Chat error:", err);
    res.status(500).json({ error: "Internal server error occurred while processing chat." });
  }
});

app.listen(PORT, () => {
  console.log(`[nova] server listening on http://localhost:${PORT}`);
});
