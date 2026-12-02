export interface TemporalThought {
  raw: string;
  thoughts: string[];
  cleanContent: string;
}

export interface SessionItem {
  id: string;
  title: string;
  createdAt: string;
  messageCount?: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  createdAt: string | Date;
}

export interface SearchToolArgs {
  query: string;
  searchDepth?: "basic" | "advanced";
  includeDomains?: string[];
  excludeDomains?: string[];
}

export interface SearchResultItem {
  title: string;
  url: string;
  content: string;
  score: number;
}

export interface SearchResponse {
  query: string;
  results: SearchResultItem[];
}

