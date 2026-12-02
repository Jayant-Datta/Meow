"use client";

import React, { useState, useEffect, useRef } from "react";
import { useChat } from "ai/react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { v4 as uuidv4 } from "uuid";
import {
  Send,
  Bot,
  User,
  Clock,
  Sparkles,
  Settings,
  Database,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  RotateCcw,
  Copy,
  Check,
  Timer,
} from "lucide-react";
import { ThoughtAccordion } from "@/components/thought-accordion";
import { ToolCallBadge } from "@/components/tool-call-badge";
import { ApiSettingsModal, ApiSettings } from "@/components/api-settings-modal";
import { SessionDrawer } from "@/components/session-drawer";
import { extractThoughts } from "@/lib/temporal";

const SUGGESTED_QUERIES = [
  {
    label: "Monday Shortlist Delta (5 CRMs)",
    prompt:
      "On Monday we shortlisted 5 CRM tools for a 20-person sales team. Has any of them changed pricing or shipped something big since?",
  },
  {
    label: "Exact Date + Live Fact Check",
    prompt: "What did I ask you on 3 November? Is your answer still correct today?",
  },
  {
    label: "Last Tuesday Pricing Delta",
    prompt: "Last Tuesday I asked you about Postgres hosting. Has any pricing changed since then?",
  },
  {
    label: "Live Deep Web Search",
    prompt: "What are the latest pricing updates for Neon and Supabase serverless Postgres?",
  },
];

const DEFAULT_SETTINGS: ApiSettings = {
  groqApiKey: "",
  googleApiKey: "",
  openaiApiKey: "",
  anthropicApiKey: "",
  tavilyApiKey: "",
  modelProvider: "auto",
};

function formatTimestampWithMs(dateInput: Date | string | number): string {
  const d = new Date(dateInput);
  const monthDay = d.toLocaleDateString([], { month: "short", day: "numeric" });
  const h24 = d.getHours();
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  const hh = String(h12).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return `${monthDay}, ${hh}:${mm}:${ss}.${ms} ${ampm}`;
}

export default function ChatPage() {
  const [sessionId, setSessionId] = useState<string>("");
  const [systemClock, setSystemClock] = useState<string>("");
  const [envAutoProvider, setEnvAutoProvider] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ApiSettings>(DEFAULT_SETTINGS);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [messageLatencies, setMessageLatencies] = useState<Record<string, number>>({});
  const [messageCompletedAt, setMessageCompletedAt] = useState<Record<string, Date>>({});

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const requestStartRef = useRef<number | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.activeAutoProvider) setEnvAutoProvider(d.activeAutoProvider);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const storedSession = localStorage.getItem("temporal_search_session_id");
    if (storedSession) {
      setSessionId(storedSession);
    } else {
      const newId = uuidv4();
      localStorage.setItem("temporal_search_session_id", newId);
      setSessionId(newId);
    }

    const savedKeys = localStorage.getItem("temporal_search_api_keys");
    if (savedKeys) {
      try {
        setSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(savedKeys) });
      } catch (err) {
        console.error("Failed to parse saved keys:", err);
      }
    }
  }, []);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setSystemClock(
        now.toLocaleString("en-US", {
          timeZone: "UTC",
          weekday: "short",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          timeZoneName: "short",
        })
      );
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    isLoading,
    error,
    reload,
    setMessages,
    setInput,
  } = useChat({
    api: "/api/chat",
    id: sessionId,
    body: {
      sessionId,
      groqApiKey: settings.groqApiKey,
      googleApiKey: settings.googleApiKey,
      openaiApiKey: settings.openaiApiKey,
      anthropicApiKey: settings.anthropicApiKey,
      tavilyApiKey: settings.tavilyApiKey,
      modelProvider: settings.modelProvider,
    },
    onFinish: (message) => {
      if (requestStartRef.current !== null) {
        const finalSec = (performance.now() - requestStartRef.current) / 1000;
        requestStartRef.current = null;
        setTimerRunning(false);
        setElapsedSeconds(finalSec);
        if (message?.id) {
          setMessageLatencies((prev) => ({ ...prev, [message.id]: finalSec }));
          setMessageCompletedAt((prev) => ({ ...prev, [message.id]: new Date() }));
        }
      }
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    },
    onError: () => {
      requestStartRef.current = null;
      setTimerRunning(false);
    },
  });

  // High-precision live stopwatch synced to performance.now() while waiting for response
  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      if (requestStartRef.current !== null) {
        setElapsedSeconds((performance.now() - requestStartRef.current) / 1000);
      }
    }, 50);
    return () => clearInterval(id);
  }, [timerRunning]);

  const startRequestTimer = () => {
    requestStartRef.current = performance.now();
    setElapsedSeconds(0);
    setTimerRunning(true);
  };

  const handleTimedSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLoading || !input.trim()) return;
    startRequestTimer();
    handleSubmit(e);
  };

  const handleTimedRetry = () => {
    if (isLoading) return;
    startRequestTimer();
    reload();
  };

  // Load persisted messages (including toolInvocations and latencyMs) when switching sessions
  useEffect(() => {
    if (!sessionId) return;
    const loadSessionHistory = async () => {
      try {
        const res = await fetch(`/api/sessions/${sessionId}`);
        if (res.ok) {
          const data = await res.json();
          if (data.messages && data.messages.length > 0) {
            const loadedLatencies: Record<string, number> = {};
            for (const m of data.messages) {
              if (typeof m.latencyMs === "number") {
                loadedLatencies[m.id] = m.latencyMs / 1000;
              }
            }
            setMessageLatencies(loadedLatencies);
            setMessages(
              data.messages.map(
                (m: {
                  id: string;
                  role: string;
                  content: string;
                  createdAt: string;
                  toolInvocations?: Array<{
                    state: "result";
                    toolCallId: string;
                    toolName: string;
                    args: Record<string, unknown>;
                    result: unknown;
                  }>;
                }) => ({
                  id: m.id,
                  role: m.role as "user" | "assistant" | "system",
                  content: m.content,
                  createdAt: new Date(m.createdAt),
                  ...(m.toolInvocations && m.toolInvocations.length > 0
                    ? { toolInvocations: m.toolInvocations }
                    : {}),
                })
              )
            );
          } else {
            setMessages([]);
          }
        }
      } catch (err) {
        console.error("Failed to load session messages:", err);
      }
    };
    loadSessionHistory();
  }, [sessionId, setMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isLoading, error]);

  const resetTimer = () => {
    requestStartRef.current = null;
    setElapsedSeconds(0);
    setTimerRunning(false);
  };

  const handleSwitchSession = (newId: string) => {
    localStorage.setItem("temporal_search_session_id", newId);
    setSessionId(newId);
    resetTimer();
  };

  const handleStartFreshSession = () => {
    const newId = uuidv4();
    localStorage.setItem("temporal_search_session_id", newId);
    setSessionId(newId);
    setMessages([]);
    resetTimer();
  };

  const handleSaveSettings = (newSettings: ApiSettings) => {
    setSettings(newSettings);
    localStorage.setItem("temporal_search_api_keys", JSON.stringify(newSettings));
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const effectiveProvider =
    settings.modelProvider === "auto"
      ? settings.groqApiKey
        ? "groq"
        : settings.googleApiKey
        ? "google"
        : settings.openaiApiKey
        ? "openai"
        : settings.anthropicApiKey
        ? "anthropic"
        : envAutoProvider || "auto"
      : settings.modelProvider;

  const providerLabel =
    effectiveProvider === "groq"
      ? "Groq GPT-OSS 120B"
      : effectiveProvider === "google"
      ? "Gemini 3.1 Flash Lite"
      : effectiveProvider === "anthropic"
      ? "Claude 3.5"
      : effectiveProvider === "openai"
      ? "GPT-4o"
      : "Auto";

  const parseErrorText = (err: Error) => {
    try {
      const parsed = JSON.parse(err.message);
      if (parsed?.error) return String(parsed.error);
    } catch {
      // plain text error
    }
    return err.message;
  };

  return (
    <div className="flex flex-col h-screen bg-[#09090b] text-[#f4f4f5] overflow-hidden font-sans">
      {/* Top Header Bar */}
      <header className="h-14 border-b border-zinc-800 bg-[#0e0e12]/90 backdrop-blur-md px-4 flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsDrawerOpen(true)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition-colors"
            title="Open SQLite Sessions"
          >
            <Database className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">Sessions</span>
            {sessionId === "demo-temporal-session" && (
              <span className="px-1.5 py-0.2 bg-indigo-500/30 text-indigo-300 rounded text-[10px] font-mono">
                DEMO SEEDED
              </span>
            )}
          </button>

          <div className="h-4 w-px bg-zinc-800 hidden sm:block" />

          <div className="flex items-center gap-2">
            <span className="font-semibold text-xs tracking-tight text-zinc-100 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
              Temporal Search Agent
            </span>
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 hover:border-indigo-500/60 text-zinc-300 transition-colors"
              title="Switch Model Provider"
            >
              {providerLabel}
            </button>
          </div>
        </div>

        {/* Dynamic System Clock Badge */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-zinc-800 bg-zinc-900/80 text-[11px] font-mono text-zinc-300">
            <Clock className="w-3 h-3 text-indigo-400" />
            <span className="text-zinc-500 hidden md:inline">Current System UTC:</span>
            <span className="font-medium text-zinc-200">{systemClock || "Synchronizing..."}</span>
          </div>

          <button
            onClick={() => setIsSettingsOpen(true)}
            className="p-1.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors"
            title="Configure API Keys & Model"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Chat Conversation Body */}
      <main className="flex-1 overflow-y-auto px-4 py-6 max-w-4xl w-full mx-auto space-y-6">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center min-h-[70vh] text-center max-w-2xl mx-auto space-y-6">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-500/20 via-sky-500/20 to-purple-500/20 border border-indigo-500/30 flex items-center justify-center shadow-lg">
              <Clock className="w-6 h-6 text-indigo-400" />
            </div>

            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-100">
                Temporal-Aware Web Search Agent
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                Solves LLM time-blindness with annotated ISO-8601 SQLite history, a 14-day UTC reference calendar, and multi-step Tavily web search.
              </p>
            </div>

            {/* Challenge Demo Card */}
            <div className="w-full p-4 rounded-xl border border-indigo-500/30 bg-indigo-950/20 text-left space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-200">
                  <ShieldCheck className="w-4 h-4 text-indigo-400" />
                  <span>Hiring Challenge Evaluation Suite</span>
                </div>
                <button
                  onClick={async () => {
                    const res = await fetch("/api/sessions", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "seed" }),
                    });
                    const d = await res.json();
                    if (d.sessionId) handleSwitchSession(d.sessionId);
                  }}
                  className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium transition-colors flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Load Demo Timeline</span>
                </button>
              </div>
              <p className="text-xs text-indigo-300/80 leading-relaxed">
                Click &ldquo;Load Demo Timeline&rdquo; to seed Nov 3, Last Tuesday, and Monday conversations in SQLite, then click any query below:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {SUGGESTED_QUERIES.map((q, idx) => (
                  <button
                    key={idx}
                    onClick={() => setInput(q.prompt)}
                    className="p-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-800 hover:border-indigo-500/40 text-left transition-all group"
                  >
                    <div className="text-[10px] uppercase font-bold text-indigo-400 tracking-wider">
                      {q.label}
                    </div>
                    <div className="text-xs text-zinc-300 font-medium group-hover:text-zinc-100 flex items-center justify-between mt-0.5 gap-2">
                      <span className="line-clamp-2">&ldquo;{q.prompt}&rdquo;</span>
                      <ArrowRight className="w-3 h-3 text-zinc-600 group-hover:text-indigo-400 shrink-0 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((message) => {
            const isUser = message.role === "user";
            const { thoughts, cleanContent, isThinking } = extractThoughts(message.content);

            return (
              <div
                key={message.id}
                className={`flex gap-3 text-sm leading-relaxed ${
                  isUser ? "justify-end" : "justify-start"
                }`}
              >
                {!isUser && (
                  <div className="w-8 h-8 rounded-lg bg-indigo-950/60 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0 mt-0.5">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div
                  className={`relative group max-w-2xl rounded-2xl px-4 py-3 ${
                    isUser
                      ? "bg-indigo-600 text-white rounded-br-xs"
                      : "bg-[#131317] border border-zinc-800 text-zinc-200 rounded-bl-xs shadow-md"
                  }`}
                >
                  {/* Timestamp & Role Label */}
                  <div className="flex items-center justify-between gap-4 mb-1.5 text-[10px] text-zinc-400 font-mono">
                    <span className={isUser ? "text-indigo-200" : "text-zinc-400"}>
                      {isUser ? "You" : "Temporal AI"}
                    </span>
                    {(messageCompletedAt[message.id] || message.createdAt) && (
                      <span className="flex items-center gap-2 tabular-nums">
                        <span className="opacity-75">
                          {formatTimestampWithMs(
                            (!isUser && messageCompletedAt[message.id]) ||
                              message.createdAt ||
                              new Date()
                          )}
                        </span>
                        {!isUser && messageLatencies[message.id] !== undefined && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-semibold">
                            <Timer className="w-2.5 h-2.5" />
                            {messageLatencies[message.id].toFixed(2)}s
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Tool Invocations Visualization */}
                  {message.toolInvocations && message.toolInvocations.length > 0 && (
                    <div className="mb-2 space-y-1.5">
                      {message.toolInvocations.map((toolCall) => (
                        <ToolCallBadge
                          key={toolCall.toolCallId}
                          toolName={toolCall.toolName}
                          args={toolCall.args}
                          state={toolCall.state}
                          result={"result" in toolCall ? toolCall.result : undefined}
                        />
                      ))}
                    </div>
                  )}

                  {/* Chain of Thought / Temporal Accordion */}
                  {thoughts.length > 0 &&
                    thoughts.map((th, i) => (
                      <ThoughtAccordion
                        key={i}
                        thoughtText={th}
                        isStreaming={
                          isLoading &&
                          isThinking &&
                          message.id === messages[messages.length - 1]?.id
                        }
                      />
                    ))}

                  {/* Rendered Response */}
                  {isUser ? (
                    <div className="whitespace-pre-wrap">{cleanContent || message.content}</div>
                  ) : cleanContent ? (
                    <div className="prose-dark">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          a: ({ ...props }) => (
                            <a {...props} target="_blank" rel="noopener noreferrer" />
                          ),
                        }}
                      >
                        {cleanContent}
                      </ReactMarkdown>
                    </div>
                  ) : thoughts.length === 0 && (!message.toolInvocations || message.toolInvocations.length === 0) ? (
                    <div className="prose-dark">{message.content}</div>
                  ) : null}

                  {/* Copy Button */}
                  {!isUser && cleanContent && (
                    <button
                      onClick={() => handleCopy(message.id, cleanContent)}
                      className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 rounded bg-zinc-800/80 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 transition-all text-xs"
                      title="Copy response"
                    >
                      {copiedId === message.id ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  )}
                </div>

                {isUser && (
                  <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-300 shrink-0 mt-0.5">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Quick prompt chips visible inside seeded demo session before user asks */}
        {messages.length > 0 &&
          messages.length <= 6 &&
          sessionId === "demo-temporal-session" &&
          !isLoading && (
            <div className="flex flex-wrap gap-2 pt-1">
              {SUGGESTED_QUERIES.slice(0, 3).map((q, idx) => (
                <button
                  key={idx}
                  onClick={() => setInput(q.prompt)}
                  className="text-[11px] px-2.5 py-1.5 rounded-lg border border-indigo-500/30 bg-indigo-950/20 hover:bg-indigo-900/30 text-indigo-200 transition-colors text-left"
                >
                  Try: &ldquo;{q.prompt}&rdquo;
                </button>
              ))}
            </div>
          )}

        {/* Prominent Error Banner (never fail silently) */}
        {error && (
          <div className="p-4 rounded-xl border border-red-500/40 bg-red-950/25 text-red-200 text-xs space-y-2.5 shadow-md">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1">
                <div className="font-semibold text-red-100">Request Failed</div>
                <div className="text-red-200/90 leading-relaxed break-words">
                  {parseErrorText(error)}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 pl-6">
              <button
                onClick={() => setIsSettingsOpen(true)}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[11px] font-medium flex items-center gap-1"
              >
                <Settings className="w-3 h-3" />
                <span>Configure API Keys / Switch Model</span>
              </button>
              <button
                onClick={handleTimedRetry}
                className="px-2.5 py-1 rounded bg-red-600/80 hover:bg-red-500 text-white text-[11px] font-medium flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        )}

        {isLoading && (
          <div className="flex items-center gap-2 text-xs text-indigo-400 font-mono py-2 animate-pulse tabular-nums">
            <Sparkles className="w-3.5 h-3.5 animate-spin" />
            <span>
              Agent is reasoning across timeline &amp; searching web... ({elapsedSeconds.toFixed(2)}s)
            </span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </main>

      {/* Bottom Input Area */}
      <footer className="p-4 border-t border-zinc-800 bg-[#0c0c10]/90 backdrop-blur-md shrink-0">
        <div className="max-w-4xl mx-auto space-y-2">
          <form
            onSubmit={handleTimedSubmit}
            className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#141418] px-3 py-2 focus-within:border-indigo-500/70 focus-within:ring-1 focus-within:ring-indigo-500/30 transition-all shadow-inner"
          >
            <input
              type="text"
              value={input}
              onChange={handleInputChange}
              placeholder="Ask anything or reference a past date (e.g. 'What did I ask on 3 November? Is it still correct today?')..."
              className="flex-1 bg-transparent text-sm text-zinc-100 placeholder-zinc-500 focus:outline-hidden"
              disabled={isLoading}
            />
            <button
              type="submit"
              disabled={isLoading || !input.trim()}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white font-medium text-xs transition-colors flex items-center gap-1.5 shrink-0"
            >
              <span>Send</span>
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>

          <div className="flex items-center justify-between text-[11px] text-zinc-500 px-1 font-mono">
            <span>
              Session: <span className="text-zinc-400 font-medium">{sessionId.slice(0, 8)}...</span>
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              <span>1 Tool: webSearch · Fast multi-step (maxSteps: 3)</span>
            </span>
          </div>
        </div>
      </footer>

      <ApiSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onSave={handleSaveSettings}
        currentSettings={settings}
      />

      <SessionDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        currentSessionId={sessionId}
        onSelectSession={handleSwitchSession}
        onNewSession={handleStartFreshSession}
      />
    </div>
  );
}
