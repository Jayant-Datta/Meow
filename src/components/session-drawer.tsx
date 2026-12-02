"use client";

import React, { useState, useEffect } from "react";
import { MessageSquare, Plus, Trash2, Calendar, Database, RefreshCw, Sparkles } from "lucide-react";
import { formatRelativeTime } from "@/lib/temporal";

interface SessionMeta {
  id: string;
  createdAt: string;
  messageCount: number;
  lastMessage?: string;
}

interface SessionDrawerProps {
  currentSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  isOpen: boolean;
  onClose: () => void;
}

export function SessionDrawer({
  currentSessionId,
  onSelectSession,
  onNewSession,
  isOpen,
  onClose,
}: SessionDrawerProps) {
  const [sessions, setSessions] = useState<SessionMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const fetchSessions = async () => {
    try {
      setLoading(true);
      const res = await fetch("/api/sessions");
      const data = await res.json();
      if (data.sessions) {
        setSessions(data.sessions);
      }
    } catch (err) {
      console.error("Failed to fetch sessions:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchSessions();
    }
  }, [isOpen]);

  const handleSeedTimeline = async () => {
    try {
      setSeeding(true);
      const res = await fetch("/api/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "seed" }),
      });
      const data = await res.json();
      if (data.sessionId) {
        await fetchSessions();
        onSelectSession(data.sessionId);
        onClose();
      }
    } catch (err) {
      console.error("Failed to seed timeline:", err);
    } finally {
      setSeeding(false);
    }
  };

  const handleDeleteSession = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    try {
      await fetch(`/api/sessions/${id}`, { method: "DELETE" });
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (currentSessionId === id) {
        onNewSession();
      }
    } catch (err) {
      console.error("Failed to delete session:", err);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 flex">
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/60 backdrop-blur-xs" onClick={onClose} />

      {/* Drawer */}
      <div className="relative w-80 max-w-[85vw] h-full bg-[#101014] border-r border-zinc-800 flex flex-col z-10 shadow-2xl">
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between bg-[#141418]">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-400" />
            <h2 className="font-semibold text-sm text-zinc-100">SQLite Memory</h2>
          </div>
          <button
            onClick={fetchSessions}
            className="text-zinc-400 hover:text-zinc-200 p-1 rounded hover:bg-zinc-800"
            title="Refresh sessions"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>

        {/* Action Buttons */}
        <div className="p-3 border-b border-zinc-800 space-y-2 bg-[#121216]">
          <button
            onClick={() => {
              onNewSession();
              onClose();
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-medium text-xs transition-colors border border-zinc-700"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Start Fresh Session</span>
          </button>

          <button
            onClick={handleSeedTimeline}
            disabled={seeding}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-gradient-to-r from-indigo-900/60 to-purple-900/60 hover:from-indigo-800/80 hover:to-purple-800/80 text-indigo-200 font-medium text-xs transition-all border border-indigo-500/40 shadow-xs"
          >
            <Sparkles className={`w-3.5 h-3.5 text-indigo-300 ${seeding ? "animate-spin" : ""}`} />
            <span>Seed Challenge Demo Timeline</span>
          </button>
        </div>

        {/* Session List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            Recorded Conversations
          </div>

          {sessions.length === 0 ? (
            <div className="text-center py-8 text-zinc-500 text-xs px-4">
              No sessions stored yet. Seed the demo timeline or send a message to create one.
            </div>
          ) : (
            sessions.map((s) => {
              const isActive = s.id === currentSessionId;
              const isDemo = s.id === "demo-temporal-session";

              return (
                <div
                  key={s.id}
                  onClick={() => {
                    onSelectSession(s.id);
                    onClose();
                  }}
                  className={`group relative p-2.5 rounded-lg border text-left cursor-pointer transition-all ${
                    isActive
                      ? "border-indigo-500 bg-indigo-950/30 text-indigo-100"
                      : "border-zinc-800/80 bg-zinc-900/30 hover:bg-zinc-800/50 hover:border-zinc-700 text-zinc-300"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MessageSquare className={`w-3 h-3 shrink-0 ${isActive ? "text-indigo-400" : "text-zinc-500"}`} />
                      <span className="font-semibold text-xs truncate">
                        {isDemo ? "Demo Challenge Timeline" : `Session: ${s.id.slice(0, 8)}...`}
                      </span>
                    </div>
                    <button
                      onClick={(e) => handleDeleteSession(e, s.id)}
                      className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-red-400 p-0.5 rounded transition-opacity"
                      title="Delete session"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-[10px] text-zinc-500">
                    <span className="flex items-center gap-1">
                      <Calendar className="w-2.5 h-2.5" />
                      {formatRelativeTime(s.createdAt)}
                    </span>
                    <span>•</span>
                    <span>{s.messageCount} msg{s.messageCount !== 1 ? "s" : ""}</span>
                  </div>

                  {s.lastMessage && (
                    <div className="mt-1 text-[11px] text-zinc-400 truncate font-mono">
                      {s.lastMessage}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-zinc-800 bg-[#121216] text-[10px] text-zinc-500 flex items-center justify-between font-mono">
          <span>better-sqlite3 + WAL</span>
          <span>Zero-infra</span>
        </div>
      </div>
    </div>
  );
}

