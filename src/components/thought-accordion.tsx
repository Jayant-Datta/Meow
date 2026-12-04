"use client";

import React, { useState } from "react";
import { ChevronRight } from "lucide-react";

interface ThoughtAccordionProps {
  thoughtText: string;
  isStreaming?: boolean;
}

export function ThoughtAccordion({ thoughtText, isStreaming = false }: ThoughtAccordionProps) {
  const [expanded, setExpanded] = useState(false);

  if (!thoughtText || !thoughtText.trim()) return null;

  return (
    <div className="mb-2.5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="group inline-flex items-center gap-1.5 py-1 text-xs font-medium text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C67D2E]/50 dark:focus-visible:ring-[#E5A95C]/50 rounded-md whitespace-nowrap"
      >
        <ChevronRight
          className={`w-3.5 h-3.5 text-[#94A3B8] transition-transform duration-200 ease-out ${
            expanded ? "rotate-90" : ""
          }`}
        />
        <span>{isStreaming ? "Thinking through context…" : "Thought process"}</span>
      </button>

      {expanded && (
        <div className="mt-1.5 pl-4 pr-3 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#111827]/70 text-[13px] leading-relaxed text-[#475569] dark:text-[#94A3B8] animate-meow-fade-up max-h-72 overflow-y-auto meow-scroll">
          <p className="whitespace-pre-wrap">{thoughtText}</p>
        </div>
      )}
    </div>
  );
}
