"use client";

import React, { useState, useMemo } from "react";
import {
  MessageSquare,
  Plus,
  Trash2,
  Sparkles,
  Search,
  PanelLeftClose,
  Database,
} from "lucide-react";

export interface SidebarSessionMeta {
  id: string;
  title: string;
  createdAt: string;
  lastActivityAt: string;
  messageCount: number;
  lastMessage?: string;
}

interface ChatSidebarProps {
  sessions: SidebarSessionMeta[];
  currentSessionId: string;
  isOpen: boolean;
  onCloseMobile: () => void;
  onToggleDesktop: () => void;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession: (id: string) => void;
  onSeedDemo: () => Promise<void>;
}

function getTimeGroupLabel(dateStr: string): "Today" | "Yesterday" | "Previous 7 Days" | "Older" {
  const target = new Date(dateStr);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();

  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 7) return "Previous 7 Days";
  return "Older";
}

const GROUP_ORDER: Array<"Today" | "Yesterday" | "Previous 7 Days" | "Older"> = [
  "Today",
  "Yesterday",
  "Previous 7 Days",
  "Older",
];

export function ChatSidebar({
  sessions,
  currentSessionId,
  isOpen,
  onCloseMobile,
  onToggleDesktop,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  onSeedDemo,
}: ChatSidebarProps) {
  const [filterText, setFilterText] = useState("");
  const [seeding, setSeeding] = useState(false);

  const groupedSessions = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const filtered = q
      ? sessions.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            (s.lastMessage && s.lastMessage.toLowerCase().includes(q))
        )
      : sessions;

    const groups: Record<string, SidebarSessionMeta[]> = {
      Today: [],
      Yesterday: [],
      "Previous 7 Days": [],
      Older: [],
    };

    for (const s of filtered) {
      const bucket = getTimeGroupLabel(s.lastActivityAt || s.createdAt);
      groups[bucket].push(s);
    }

    return groups;
  }, [sessions, filterText]);

  const handleSeed = async () => {
    try {
      setSeeding(true);
      await onSeedDemo();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <>
      {/* Mobile backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col bg-[#0d0d11] border-r border-zinc-800/90 transition-all duration-200 ease-in-out shrink-0 overflow-hidden ${
          isOpen ? "w-72 translate-x-0" : "w-72 -translate-x-full md:w-0 md:translate-x-0 md:border-r-0"
        }`}
      >
        {/* Top Controls */}
        <div className="p-3 border-b border-zinc-800/80 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={() => {
                onNewChat();
                onCloseMobile();
              }}
              className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-100 font-medium text-xs transition-colors border border-zinc-700/80"
            >
              <Plus className="w-3.5 h-3.5 text-indigo-400" />
              <span>New Chat</span>
            </button>

            <button
              onClick={onToggleDesktop}
              className="p-2 rounded-lg border border-zinc-800 bg-zinc-900/70 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>

          {/* Instant Filter */}
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900/80 border border-zinc-800 focus-within:border-zinc-700">
            <Search className="w-3 h-3 text-zinc-500 shrink-0" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter past chats..."
              className="w-full bg-transparent text-xs text-zinc-200 placeholder-zinc-500 focus:outline-hidden"
            />
          </div>
        </div>

        {/* Chronological Chat History List */}
        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
          {sessions.length === 0 ? (
            <div className="text-center py-10 px-4 text-xs text-zinc-500 leading-relaxed">
              No saved chats yet. Start typing or load the demo timeline below.
            </div>
          ) : (
            GROUP_ORDER.map((group) => {
              const items = groupedSessions[group];
              if (!items || items.length === 0) return null;

              return (
                <div key={group} className="space-y-1">
                  <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    {group}
                  </div>
                  {items.map((s) => {
                    const isActive = s.id === currentSessionId;
                    return (
                      <div
                        key={s.id}
                        onClick={() => {
                          onSelectSession(s.id);
                          onCloseMobile();
                        }}
                        className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg cursor-pointer text-xs transition-colors ${
                          isActive
                            ? "bg-indigo-950/50 text-indigo-100 border border-indigo-500/40"
                            : "text-zinc-300 hover:bg-zinc-800/60 border border-transparent"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <MessageSquare
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive ? "text-indigo-400" : "text-zinc-500"
                            }`}
                          />
                          <span className="truncate font-medium">{s.title}</span>
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSession(s.id);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-zinc-700/70 text-zinc-500 hover:text-red-400 transition-all shrink-0"
                          title="Delete chat"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Demo & Memory Status */}
        <div className="p-3 border-t border-zinc-800/80 space-y-2 bg-[#0b0b0f] shrink-0">
          <button
            onClick={handleSeed}
            disabled={seeding}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950/40 hover:bg-indigo-900/50 text-indigo-200 font-medium text-[11px] transition-colors border border-indigo-500/30"
          >
            <Sparkles className={`w-3 h-3 text-indigo-300 ${seeding ? "animate-spin" : ""}`} />
            <span>Load Demo Timeline</span>
          </button>

          <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono px-1">
            <span className="flex items-center gap-1">
              <Database className="w-2.5 h-2.5 text-emerald-400" />
              <span>Cross-chat recall</span>
            </span>
            <span>SQLite WAL</span>
          </div>
        </div>
      </aside>
    </>
  );
}
