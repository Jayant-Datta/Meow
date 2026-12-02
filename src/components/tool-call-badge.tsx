"use client";

import React, { useState } from "react";
import {
  Search,
  Globe,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Loader2,
  ExternalLink,
  AlertTriangle,
  Calendar,
} from "lucide-react";

interface SearchResultItem {
  title: string;
  url: string;
  content: string;
  publishedDate?: string;
}

interface ToolCallBadgeProps {
  toolName: string;
  args?: { query?: string; searchDepth?: string; topic?: string; days?: number };
  state: "call" | "result" | "partial-call";
  result?: {
    query?: string;
    searchDepth?: string;
    topic?: string;
    answer?: string;
    error?: string;
    results?: SearchResultItem[];
  };
}

export function ToolCallBadge({ toolName, args, state, result }: ToolCallBadgeProps) {
  const [expanded, setExpanded] = useState(false);
  const query = args?.query || result?.query || "web search query";
  const depth = args?.searchDepth || result?.searchDepth || "advanced";
  const topic = args?.topic || result?.topic;
  const isComplete = state === "result";
  const hasError = Boolean(result?.error);

  return (
    <div
      className={`my-2 rounded-lg border text-xs font-mono overflow-hidden transition-all shadow-sm ${
        hasError
          ? "border-amber-500/40 bg-amber-950/20"
          : "border-sky-500/30 bg-sky-950/20"
      }`}
    >
      <div
        onClick={() => isComplete && setExpanded(!expanded)}
        className={`px-3 py-2 flex items-center justify-between gap-2 ${
          isComplete ? (hasError ? "cursor-pointer hover:bg-amber-950/30" : "cursor-pointer hover:bg-sky-950/40") : ""
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`flex items-center justify-center w-5 h-5 rounded shrink-0 ${
              hasError ? "bg-amber-500/20 text-amber-400" : "bg-sky-500/20 text-sky-400"
            }`}
          >
            {hasError ? <AlertTriangle className="w-3 h-3" /> : <Search className="w-3 h-3" />}
          </div>
          <div className="truncate">
            <span
              className={`font-semibold uppercase text-[10px] tracking-wider mr-2 ${
                hasError ? "text-amber-400" : "text-sky-400"
              }`}
            >
              Tavily {toolName} ({depth}
              {topic === "news" ? " · news" : ""})
            </span>
            <span className="text-zinc-300 font-medium truncate">&ldquo;{query}&rdquo;</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isComplete ? (
            hasError ? (
              <div className="flex items-center gap-1 text-[11px] text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                <AlertTriangle className="w-3 h-3" />
                <span>Search error</span>
                {expanded ? <ChevronDown className="w-3 h-3 ml-0.5" /> : <ChevronRight className="w-3 h-3 ml-0.5" />}
              </div>
            ) : (
              <div className="flex items-center gap-1 text-[11px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                <CheckCircle2 className="w-3 h-3" />
                <span>{result?.results?.length ?? 0} sources</span>
                {expanded ? <ChevronDown className="w-3 h-3 ml-0.5" /> : <ChevronRight className="w-3 h-3 ml-0.5" />}
              </div>
            )
          ) : (
            <div className="flex items-center gap-1.5 text-[11px] text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded animate-pulse border border-sky-500/20">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>Searching web...</span>
            </div>
          )}
        </div>
      </div>

      {isComplete && expanded && (
        <div className="px-3 pb-3 pt-2 border-t border-sky-900/30 bg-[#090b10] space-y-2">
          {result?.error && (
            <div className="p-2 rounded bg-amber-950/40 border border-amber-500/30 text-[11px] text-amber-200">
              {result.error}
            </div>
          )}

          {result?.answer && (
            <div className="p-2 rounded bg-sky-950/40 border border-sky-500/20 text-[11px] text-sky-200">
              <span className="font-semibold text-sky-400 block mb-0.5">Tavily Direct Synthesis:</span>
              {result.answer}
            </div>
          )}

          {result?.results && result.results.length > 0 && (
            <>
              <div className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">
                Web Sources:
              </div>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {result.results.map((src, i) => (
                  <div
                    key={i}
                    className="p-2 rounded border border-zinc-800 bg-zinc-900/60 hover:border-zinc-700 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-sky-300 font-medium">
                      <span className="truncate">{src.title}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {src.publishedDate && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-zinc-400 bg-zinc-800 px-1.5 py-0.5 rounded">
                            <Calendar className="w-2.5 h-2.5" />
                            {src.publishedDate}
                          </span>
                        )}
                        {src.url && (
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-zinc-400 hover:text-sky-300 inline-flex items-center gap-0.5"
                          >
                            <Globe className="w-2.5 h-2.5" />
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    </div>
                    <p className="text-zinc-400 text-[11px] line-clamp-2 mt-1 leading-snug">
                      {src.content}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
