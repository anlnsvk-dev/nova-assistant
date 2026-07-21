export interface SearchResultItem {
  title: string;
  snippet: string;
  url: string;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AskNovaResponse {
  reply: string;
  searchResults?: SearchResultItem[];
}

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string) ?? "";

export async function askNova(message: string, history: ChatTurn[]): Promise<AskNovaResponse> {
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }

  const data = (await res.json()) as AskNovaResponse;
  return data;
}
