"use client";

import React, { useState } from "react";
import {
  ChevronRight,
  Globe,
  ExternalLink,
  CalendarClock,
  BookOpen,
  AlertTriangle,
  Calendar,
} from "lucide-react";
import { PawPrintIcon, CatThinkingTail } from "./cat-icons";

interface SearchResultItem {
  title: string;
  url: string;
  content: string;
  publishedDate?: string;
}

interface MemoryTurnItem {
  rowId?: number;
  internalRef?: number;
  sessionTitle?: string;
  askedAt?: string;
  askedAtUtc?: string;
  userPrompt?: string;
  turnStatus?: string;
  assistantReply?: string;
  assistantSnippet?: string;
  snapshot?: {
    asOf?: string;
    claims?: Array<{ entity: string; attribute: string; value: string; sourceUrl?: string }>;
  };
}

interface MemoryFactItem {
  key: string;
  value: string;
}

interface ToolCallBadgeProps {
  toolName: string;
  args?: {
    query?: string;
    searchDepth?: string;
    topic?: string;
    startDate?: string;
    days?: number;
    mode?: "catalog" | "read" | "search";
    rowIds?: number[];
    keywords?: string[];
    dateYmd?: string;
    browseRecent?: boolean;
  };
  state: "call" | "result" | "partial-call";
  result?: {
    query?: string;
    searchDepth?: string;
    topic?: string;
    startDate?: string;
    dateFilterRelaxed?: boolean;
    answer?: string;
    error?: string;
    results?: SearchResultItem[];
    mode?: "catalog" | "read" | "search";
    windowDays?: number;
    itemCount?: number;
    totalInWindow?: number;
    truncated?: boolean;
    catalog?: string;
    turnsCount?: number;
    turns?: MemoryTurnItem[];
    userFacts?: MemoryFactItem[];
    matchedCount?: number;
    matches?: MemoryTurnItem[];
    recentHistoryIndex?: MemoryTurnItem[];
  };
}

function parseCatalogLines(
  catalog?: string
): Array<{ rowId: string; date: string; question: string }> {
  if (!catalog) return [];
  const lines = catalog
    .split("\n")
    .filter((line) => line.includes("|") && !line.startsWith("rowId|"));
  return lines.map((line) => {
    const firstSep = line.indexOf("|");
    const secondSep = line.indexOf("|", firstSep + 1);
    return {
      rowId: line.slice(0, firstSep),
      date: line.slice(firstSep + 1, secondSep),
      question: line.slice(secondSep + 1),
    };
  });
}

function getDomain(url: string): string {
  try {
    return url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0] || url;
  } catch {
    return url;
  }
}

export function ToolCallBadge({ toolName, args, state, result }: ToolCallBadgeProps) {
  const [expanded, setExpanded] = useState(false);
  const isComplete = state === "result";

  // Dedicated trace card for Bounded Temporal Memory (`searchMemory`)
  if (toolName === "searchMemory") {
    const resolvedMode =
      result?.mode || args?.mode || (args?.rowIds?.length || args?.dateYmd ? "read" : "catalog");
    const isReadMode = resolvedMode === "read";
    const isSearchMode = resolvedMode === "search";
    const isCatalogMode = !isReadMode && !isSearchMode;
    const catalogRows = parseCatalogLines(result?.catalog);
    const turns = result?.turns || result?.matches || result?.recentHistoryIndex || [];

    let headerDetail = "last 45 days";
    if (isReadMode) {
      if (args?.dateYmd) {
        headerDetail = args.dateYmd;
      } else if (args?.rowIds?.length) {
        headerDetail = `turns #${args.rowIds.join(", #")}`;
      } else {
        headerDetail = "selected turns";
      }
    } else if (isSearchMode) {
      headerDetail = args?.query || result?.query || "archive keyword search";
    } else if (args?.keywords?.length) {
      headerDetail = args.keywords.slice(0, 4).join(", ");
    }

    const totalItems = result?.totalInWindow ?? result?.itemCount ?? catalogRows.length;
    const shownItems = result?.itemCount ?? catalogRows.length;
    const turnCount = result?.turnsCount ?? result?.matches?.length ?? turns.length;
    const hasExpandableDetails =
      isComplete &&
      (catalogRows.length > 0 ||
        turns.length > 0 ||
        Boolean(result?.userFacts && result.userFacts.length > 0));

    return (
      <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#FFFFFF] dark:bg-[#111827]/80 transition-colors duration-150">
        <button
          type="button"
          onClick={() => hasExpandableDetails && setExpanded((v) => !v)}
          disabled={!hasExpandableDetails}
          aria-expanded={expanded}
          className={`w-full flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 gap-y-1 sm:gap-3 px-3 py-2 text-left text-xs ${
            hasExpandableDetails
              ? "cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#172033]/70 rounded-xl transition-colors duration-150"
              : "cursor-default"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {!isComplete ? (
              <CatThinkingTail className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C] shrink-0" />
            ) : isReadMode ? (
              <CalendarClock className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C] shrink-0" />
            ) : isSearchMode ? (
              <PawPrintIcon className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C] shrink-0" />
            ) : (
              <BookOpen className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8] shrink-0" />
            )}

            <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap shrink-0">
              {!isComplete
                ? isReadMode
                  ? "Reading memory"
                  : isSearchMode
                    ? "Searching archive"
                    : "Scanning memory"
                : isReadMode
                  ? "Date Recall"
                  : isSearchMode
                    ? "Memory Search"
                    : "Memory Catalog"}
            </span>

            <span className="text-[#94A3B8] shrink-0" aria-hidden="true">
              ·
            </span>

            <span className="text-[#475569] dark:text-[#94A3B8] truncate font-mono text-[11px] tabular-nums">
              {headerDetail}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
            {isComplete && isCatalogMode && (
              <>
                {result?.windowDays && (
                  <>
                    <span className="hidden sm:inline whitespace-nowrap">
                      {result.windowDays}d window
                    </span>
                    <span className="hidden sm:inline" aria-hidden="true">
                      ·
                    </span>
                  </>
                )}
                <span className="whitespace-nowrap">
                  {result?.truncated && totalItems
                    ? `${shownItems} of ${totalItems} prompts`
                    : `${shownItems} ${shownItems === 1 ? "prompt" : "prompts"}`}
                </span>
                {result?.truncated && (
                  <span className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-[#D97706] dark:text-[#F59E0B] whitespace-nowrap">
                    <AlertTriangle className="w-3 h-3" />
                    <span className="hidden sm:inline">Truncated</span>
                  </span>
                )}
              </>
            )}

            {isComplete && !isCatalogMode && (
              <span className="whitespace-nowrap">
                {turnCount} {turnCount === 1 ? "turn" : "turns"}
              </span>
            )}

            {!isComplete && <span className="text-[11px] font-sans">Working…</span>}

            {hasExpandableDetails && (
              <ChevronRight
                className={`w-3.5 h-3.5 text-[#94A3B8] transition-transform duration-200 ${
                  expanded ? "rotate-90" : ""
                }`}
              />
            )}
          </div>
        </button>

        {isComplete && expanded && (
          <div className="px-3 pb-2.5 pt-2 border-t border-[#F1F5F9] dark:border-[#1E293B] space-y-2 animate-meow-fade-up">
            {result?.userFacts && result.userFacts.length > 0 && (
              <div className="px-2.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0B1120]/50 text-xs text-[#475569] dark:text-[#CBD5E1]">
                <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC] mr-1.5">
                  Remembered profile:
                </span>
                {result.userFacts.map((f) => `${f.key}: ${f.value}`).join(" · ")}
              </div>
            )}

            {result?.truncated && result?.totalInWindow && (
              <div className="px-2.5 py-1.5 rounded-lg border border-[#F59E0B]/30 bg-[#FEF3C7]/45 dark:bg-[#78350F]/20 text-[11px] text-[#92400E] dark:text-[#FCD34D]">
                Showing newest {result.itemCount} of {result.totalInWindow} questions in the 45-day
                window (older entries remain searchable via archive keyword search).
              </div>
            )}

            {catalogRows.length > 0 && (
              <div className="space-y-1 max-h-52 overflow-y-auto meow-scroll">
                {catalogRows.map((row, idx) => (
                  <div
                    key={`${row.rowId}-${idx}`}
                    className="px-2.5 py-1.5 rounded-lg border border-[#F1F5F9] dark:border-[#1E293B] bg-[#F8FAFC]/70 dark:bg-[#0B1120]/40 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-[#0F172A] dark:text-[#E2E8F0] truncate">
                      <span className="font-mono text-[11px] text-[#C67D2E] dark:text-[#E5A95C] mr-1.5">
                        #{row.rowId}
                      </span>
                      {row.question}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#94A3B8] shrink-0">
                      {row.date}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {turns.length > 0 && (
              <div className="space-y-1.5 max-h-56 overflow-y-auto meow-scroll">
                {turns.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-lg border border-[#F1F5F9] dark:border-[#1E293B] bg-[#F8FAFC]/70 dark:bg-[#0B1120]/40 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                        {item.sessionTitle || "Past Chat"}
                      </span>
                      {(item.askedAt || item.askedAtUtc) && (
                        <span className="font-mono text-[11px] tabular-nums text-[#64748B] dark:text-[#94A3B8] shrink-0">
                          {(item.askedAt || item.askedAtUtc || "").split("|")[0].trim()}
                        </span>
                      )}
                    </div>
                    {item.userPrompt && (
                      <p className="text-[#334155] dark:text-[#CBD5E1] line-clamp-2">
                        Q: {item.userPrompt}
                      </p>
                    )}
                    {(item.assistantReply || item.assistantSnippet) && (
                      <p className="text-[#64748B] dark:text-[#94A3B8] line-clamp-2">
                        A: {item.assistantReply || item.assistantSnippet}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // Standard Tavily Web Search Trace Card
  const query = args?.query || result?.query || "web search";
  const topic = args?.topic || result?.topic;
  const startDate = args?.startDate || result?.startDate;
  const hasError = Boolean(result?.error);
  const sources = result?.results ?? [];
  const hasDetails = isComplete && (sources.length > 0 || Boolean(result?.answer) || hasError);

  return (
    <div
      className={`rounded-xl border transition-colors duration-150 ${
        hasError
          ? "border-[#FECACA] dark:border-[#7F1D1D]/70 bg-[#FEF2F2]/60 dark:bg-[#450A0A]/25"
          : "border-[#E2E8F0] dark:border-[#1E293B] bg-[#FFFFFF] dark:bg-[#111827]/80"
      }`}
    >
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        disabled={!hasDetails}
        aria-expanded={expanded}
        className={`w-full flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 gap-y-1 sm:gap-3 px-3 py-2 text-left text-xs ${
          hasDetails
            ? hasError
              ? "cursor-pointer hover:bg-[#FEE2E2]/50 dark:hover:bg-[#7F1D1D]/20 rounded-xl transition-colors duration-150"
              : "cursor-pointer hover:bg-[#F8FAFC] dark:hover:bg-[#172033]/70 rounded-xl transition-colors duration-150"
            : "cursor-default"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {!isComplete ? (
            <CatThinkingTail className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C] shrink-0" />
          ) : hasError ? (
            <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] dark:text-[#F59E0B] shrink-0" />
          ) : (
            <Globe className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C] shrink-0" />
          )}

          <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap shrink-0">
            {!isComplete ? "Searching the web" : hasError ? "Search Issue" : "Web Search"}
          </span>

          <span className="text-[#94A3B8] shrink-0" aria-hidden="true">
            ·
          </span>

          <span className="text-[#475569] dark:text-[#94A3B8] truncate">{query}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
          {topic === "news" && (
            <>
              <span className="font-sans text-[#C67D2E] dark:text-[#E5A95C] whitespace-nowrap">
                news
              </span>
              <span aria-hidden="true">·</span>
            </>
          )}
          {startDate && (
            <>
              <span className="whitespace-nowrap">since {startDate}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          {isComplete ? (
            hasError ? (
              <span className="font-sans font-medium text-[#B91C1C] dark:text-[#FCA5A5] whitespace-nowrap">
                Search error
              </span>
            ) : (
              <span className="whitespace-nowrap">
                {sources.length} {sources.length === 1 ? "source" : "sources"}
              </span>
            )
          ) : (
            <span className="font-sans whitespace-nowrap">Fetching…</span>
          )}
          {hasDetails && (
            <ChevronRight
              className={`w-3.5 h-3.5 text-[#94A3B8] transition-transform duration-200 ${
                expanded ? "rotate-90" : ""
              }`}
            />
          )}
        </div>
      </button>

      {isComplete && expanded && (
        <div className="px-3 pb-2.5 pt-2 border-t border-[#F1F5F9] dark:border-[#1E293B] space-y-2 animate-meow-fade-up">
          {result?.error && (
            <div className="p-2.5 rounded-lg border border-[#FECACA] dark:border-[#7F1D1D]/60 bg-[#FEF2F2] dark:bg-[#450A0A]/40 text-xs text-[#B91C1C] dark:text-[#FCA5A5]">
              {result.error}
            </div>
          )}

          {result?.answer && (
            <div className="p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0B1120]/50 text-xs text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
              <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC] block mb-0.5">
                Quick summary
              </span>
              {result.answer}
            </div>
          )}

          {sources.length > 0 && (
            <div className="space-y-1 max-h-56 overflow-y-auto meow-scroll">
              {sources.map((src, i) => (
                <a
                  key={src.url || i}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block py-1.5 px-2.5 rounded-lg hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/60 transition-colors duration-150"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                      {src.title}
                    </span>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
                      {src.publishedDate && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3 h-3 opacity-70" />
                          <span>{src.publishedDate}</span>
                        </span>
                      )}
                      {src.url && (
                        <span className="inline-flex items-center gap-1">
                          <span>{getDomain(src.url)}</span>
                          <ExternalLink className="w-3 h-3 opacity-70" />
                        </span>
                      )}
                    </div>
                  </div>
                  {src.content && (
                    <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] line-clamp-2 mt-0.5 leading-snug">
                      {src.content}
                    </p>
                  )}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
