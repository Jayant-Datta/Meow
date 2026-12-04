import { LanguageModelV1 } from "ai";
import { Clock } from "./temporal/clock";
import {
  CrossChatMemoryMatch,
  MessageRecord,
  MessageStatus,
  StoredToolInvocation,
  UserFactRecord,
} from "./db/sqlite";
import { SearchOptions, SearchResult } from "./tavily";

export type { Clock };

export type ProviderId = "groq" | "google" | "openai" | "anthropic";

export interface ResolvedModel {
  model: LanguageModelV1;
  providerId: ProviderId;
  modelId: string;
  isTokenConstrained: boolean;
}

export interface SearchProvider {
  searchWeb(query: string, options: SearchOptions, apiKeyOverride?: string): Promise<SearchResult>;
}

export interface MemorySearchToolParams {
  currentSessionId: string;
  mode?: "catalog" | "read" | "search";
  rowIds?: number[];
  dateYmd?: string;
  query?: string;
  clock?: Clock;
  timeZone?: string;
  userId?: string;
}

export interface MemoryStore {
  createSession(customId?: string, createdAt?: Date | string, title?: string, userId?: string): void;
  getMessagesBySession(sessionId: string): MessageRecord[];
  saveUserMessage(params: {
    id: string;
    sessionId: string;
    content: string;
    createdAt: Date;
    timeZone: string;
    userId?: string;
  }): MessageRecord;
  updateMessageStatus(messageId: string, status: MessageStatus): void;
  saveAssistantMessage(params: {
    id: string;
    sessionId: string;
    parentUserMessageId?: string;
    content: string;
    createdAt: Date;
    timeZone: string;
    toolInvocations?: StoredToolInvocation[];
    latencyMs?: number;
    userId?: string;
  }): MessageRecord;
  getAllUserFacts(limit: number, userId?: string): UserFactRecord[];
  findCrossChatMemoriesByDates(params: {
    excludeSessionId: string;
    targetDatesYmd: string[];
    limit: number;
    timeZone: string;
    userId?: string;
  }): CrossChatMemoryMatch[];
  executeMemorySearch(params: MemorySearchToolParams): unknown;
}

export interface ModelResolveParams {
  modelProvider?: string;
  groqApiKey?: string;
  googleApiKey?: string;
  openaiApiKey?: string;
  anthropicApiKey?: string;
  preferHighQuota?: boolean;
}

export interface ModelProvider {
  resolveModels(params: ModelResolveParams): {
    primary: ResolvedModel | null;
    fallback: ResolvedModel | null;
  };
  classifyError(error: unknown): string;
}

