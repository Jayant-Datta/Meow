"use client";

import React, { useState, useMemo } from "react";
import { Search, SquarePen, Trash2, PanelLeftClose, X, Check } from "lucide-react";
import { getYmdInTimeZone, shiftCalendarYmd } from "@/lib/temporal/calendar";
import { MeowBrandMark, PawPrintIcon } from "./cat-icons";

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
  allowMobileDrawer?: boolean;
  timeZone?: string;
  onCloseMobile: () => void;
  onToggleDesktop: () => void;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession: (id: string) => void;
  onClearAllSessions: () => Promise<void>;
}

const GROUP_ORDER: Array<"Today" | "Yesterday" | "Previous 7 days" | "Earlier"> = [
  "Today",
  "Yesterday",
  "Previous 7 days",
  "Earlier",
];

function safeYmd(dateStr: string, timeZone: string): string {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) {
    return getYmdInTimeZone(new Date(), timeZone);
  }
  return getYmdInTimeZone(parsed, timeZone);
}

export function ChatSidebar({
  sessions,
  currentSessionId,
  isOpen,
  allowMobileDrawer = true,
  timeZone = "UTC",
  onCloseMobile,
  onToggleDesktop,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  onClearAllSessions,
}: ChatSidebarProps) {
  const [filterText, setFilterText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const groupedSessions = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const filtered = q
      ? sessions.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            (s.lastMessage && s.lastMessage.toLowerCase().includes(q))
        )
      : sessions;

    const todayYmd = getYmdInTimeZone(new Date(), timeZone);
    const yesterdayYmd = shiftCalendarYmd(todayYmd, -1);
    const weekCutoffYmd = shiftCalendarYmd(todayYmd, -7);

    const groups: Record<(typeof GROUP_ORDER)[number], SidebarSessionMeta[]> = {
      Today: [],
      Yesterday: [],
      "Previous 7 days": [],
      Earlier: [],
    };

    for (const s of filtered) {
      const ymd = safeYmd(s.lastActivityAt || s.createdAt, timeZone);
      if (ymd >= todayYmd) groups.Today.push(s);
      else if (ymd === yesterdayYmd) groups.Yesterday.push(s);
      else if (ymd >= weekCutoffYmd) groups["Previous 7 days"].push(s);
      else groups.Earlier.push(s);
    }

    return groups;
  }, [sessions, filterText, timeZone]);

  const handleConfirmClearAll = async () => {
    try {
      setClearingAll(true);
      await onClearAllSessions();
      setConfirmClearAll(false);
    } finally {
      setClearingAll(false);
    }
  };

  const sidebarContent = (
    <aside
      aria-label="Chat history"
      className="h-full w-[264px] max-w-[85vw] lg:max-w-none flex flex-col bg-[#F1F5F9]/90 dark:bg-[#111827] border-r border-[#E2E8F0] dark:border-[#1E293B] select-none"
    >
      {/* Brand header + New Chat */}
      <div className="h-14 px-4 flex items-center justify-between gap-2 shrink-0 border-b border-[#E2E8F0]/80 dark:border-[#1E293B]">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="group flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C67D2E]/50 dark:focus-visible:ring-[#E5A95C]/50 rounded-lg py-1 pr-2"
        >
          <MeowBrandMark className="w-6 h-6 text-[#0F172A] dark:text-[#F8FAFC] transition-transform duration-200 ease-out group-hover:-rotate-3" />
          <span className="font-display text-[17px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
            Meow
          </span>
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            title="New chat"
            aria-label="New chat"
            className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C67D2E]/50"
          >
            <SquarePen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleDesktop}
            title="Hide sidebar"
            aria-label="Hide sidebar"
            className="hidden lg:inline-flex p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C67D2E]/50"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="lg:hidden p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors duration-150"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* History Search */}
      <div className="px-3 pt-3 pb-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Search chats…"
            aria-label="Search chat history"
            className="w-full h-9 pl-[34px] pr-7 rounded-xl text-[13px] bg-[#FFFFFF] dark:bg-[#0B1120]/80 border border-[#E2E8F0] dark:border-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#C67D2E]/60 dark:focus:border-[#E5A95C]/60 transition-colors duration-150"
          />
          {filterText && (
            <button
              type="button"
              onClick={() => setFilterText("")}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Chronological Session List */}
      <div className="flex-1 overflow-y-auto meow-scroll px-2.5 py-2 space-y-4">
        {sessions.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
            No saved chats yet. Start typing below to begin.
          </div>
        ) : GROUP_ORDER.every((g) => groupedSessions[g].length === 0) ? (
          <div className="px-3 py-8 text-center text-xs text-[#64748B] dark:text-[#94A3B8]">
            No matching chats found.
          </div>
        ) : (
          GROUP_ORDER.map((group) => {
            const items = groupedSessions[group];
            if (!items || items.length === 0) return null;

            return (
              <div key={group}>
                <div className="px-2.5 pb-1.5 text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {items.map((session) => {
                    const isActive = session.id === currentSessionId;
                    const isConfirming = confirmDeleteId === session.id;
                    const localDate = safeYmd(session.lastActivityAt || session.createdAt, timeZone);

                    return (
                      <div
                        key={session.id}
                        className={`group relative flex items-center rounded-xl transition-colors duration-150 ${
                          isActive
                            ? "bg-[#FFFFFF] dark:bg-[#1E293B]/90 text-[#0F172A] dark:text-[#F8FAFC] shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                            : "text-[#334155] dark:text-[#CBD5E1] hover:bg-[#E2E8F0]/55 dark:hover:bg-[#1E293B]/50"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onSelectSession(session.id);
                            onCloseMobile();
                          }}
                          className="flex-1 min-w-0 px-2.5 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C67D2E]/50 rounded-xl"
                        >
                          <div className="text-[13px] font-medium truncate pr-7">
                            {session.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
                            <span>{localDate}</span>
                            {session.messageCount > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-sans">
                                  {session.messageCount}{" "}
                                  {session.messageCount === 1 ? "msg" : "msgs"}
                                </span>
                              </>
                            )}
                          </div>
                        </button>

                        {/* Inline per-chat delete with confirmation */}
                        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center">
                          {isConfirming ? (
                            <div className="flex items-center gap-0.5 bg-[#FFFFFF] dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#334155] rounded-lg p-0.5 shadow-sm">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteId(null);
                                  onDeleteSession(session.id);
                                }}
                                title="Confirm delete"
                                aria-label={`Confirm delete ${session.title}`}
                                className="p-1 rounded-md text-[#DC2626] hover:bg-[#DC2626]/10 transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setConfirmDeleteId(null);
                                }}
                                title="Cancel"
                                aria-label="Cancel delete"
                                className="p-1 rounded-md text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F8FAFC]"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteId(session.id);
                              }}
                              title="Delete chat"
                              aria-label={`Delete ${session.title}`}
                              className="p-1.5 rounded-lg opacity-70 lg:opacity-0 lg:group-hover:opacity-100 focus:opacity-100 text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#DC2626]/10 transition-all duration-150"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer: Memory Status + 2-Step Clear All */}
      <div className="p-3 border-t border-[#E2E8F0] dark:border-[#1E293B] space-y-2 shrink-0">
        {sessions.length > 0 && (
          <div>
            {confirmClearAll ? (
              <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#FEF2F2] dark:bg-[#450A0A]/40 border border-[#FECACA] dark:border-[#7F1D1D]/60">
                <button
                  type="button"
                  onClick={() => void handleConfirmClearAll()}
                  disabled={clearingAll}
                  className="text-xs font-medium text-[#DC2626] dark:text-[#FCA5A5] hover:underline disabled:opacity-50 whitespace-nowrap"
                >
                  {clearingAll ? "Clearing…" : "Confirm clear all"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  disabled={clearingAll}
                  className="text-xs text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F8FAFC] whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs text-[#64748B] hover:text-[#DC2626] hover:bg-[#DC2626]/5 dark:text-[#94A3B8] dark:hover:text-[#FCA5A5] dark:hover:bg-[#DC2626]/10 transition-colors duration-150 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear all chats</span>
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8]">
          <span className="inline-flex items-center gap-1.5">
            <PawPrintIcon className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C]" />
            <span>Bounded 45d memory</span>
          </span>
          <span>SQLite</span>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <div
        className={`hidden lg:block shrink-0 transition-[width,opacity] duration-200 ease-out overflow-hidden ${
          isOpen ? "w-[264px] opacity-100" : "w-0 opacity-0 pointer-events-none"
        }`}
      >
        {sidebarContent}
      </div>

      {/* Mobile slide-over drawer */}
      {allowMobileDrawer && isOpen && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-[#0F172A]/35 dark:bg-[#020617]/65 backdrop-blur-[1px]"
          />
          <div className="relative z-50 h-full animate-meow-fade-up">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
