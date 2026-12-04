import { Clock, systemClock } from "../temporal/clock";
import { MemorySearchToolParams, MemoryStore } from "../ports";
import {
  createSession,
  DEFAULT_USER_ID,
  executeMemorySearchTool,
  findCrossChatMemoriesByDates,
  getAllUserFacts,
  getMessagesBySession,
  saveMessage,
  StoredToolInvocation,
  updateMessageStatus,
} from "../db";

export class SqliteMemoryStore implements MemoryStore {
  constructor(private readonly clock: Clock = systemClock) {}

  createSession(
    customId?: string,
    createdAt?: Date | string,
    title?: string,
    userId: string = DEFAULT_USER_ID
  ): void {
    createSession(customId, createdAt, title, this.clock, userId);
  }

  getMessagesBySession(sessionId: string, userId?: string) {
    return getMessagesBySession(sessionId, userId);
  }

  saveUserMessage(params: {
    id: string;
    sessionId: string;
    content: string;
    createdAt: Date;
    timeZone: string;
    userId?: string;
  }) {
    return saveMessage(
      params.sessionId,
      "user",
      params.content,
      params.id,
      params.createdAt,
      undefined,
      undefined,
      {
        status: "pending",
        userId: params.userId ?? DEFAULT_USER_ID,
        clock: this.clock,
        timeZone: params.timeZone,
      }
    );
  }

  updateMessageStatus(messageId: string, status: "pending" | "complete" | "cancelled" | "error") {
    updateMessageStatus(messageId, status);
  }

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
  }) {
    return saveMessage(
      params.sessionId,
      "assistant",
      params.content,
      params.id,
      params.createdAt,
      params.toolInvocations,
      params.latencyMs,
      {
        status: "complete",
        parentUserMessageId: params.parentUserMessageId ?? null,
        userId: params.userId ?? DEFAULT_USER_ID,
        clock: this.clock,
        timeZone: params.timeZone,
        captureSnapshot: true,
      }
    );
  }

  getAllUserFacts(limit: number, userId: string = DEFAULT_USER_ID) {
    return getAllUserFacts(limit, userId);
  }

  findCrossChatMemoriesByDates(params: {
    excludeSessionId: string;
    targetDatesYmd: string[];
    limit: number;
    timeZone: string;
    userId?: string;
  }) {
    return findCrossChatMemoriesByDates(
      params.excludeSessionId,
      params.targetDatesYmd,
      params.limit,
      params.timeZone,
      params.userId ?? DEFAULT_USER_ID
    );
  }

  executeMemorySearch(params: MemorySearchToolParams) {
    return executeMemorySearchTool({
      ...params,
      clock: params.clock ?? this.clock,
    });
  }
}

