"use client";

import React, { useState } from "react";
import { ChevronDown, ChevronRight, Brain, Clock, Sparkles } from "lucide-react";

interface ThoughtAccordionProps {
  thoughtText: string;
  isStreaming?: boolean;
}

export function ThoughtAccordion({ thoughtText, isStreaming = false }: ThoughtAccordionProps) {
  const [isOpen, setIsOpen] = useState(true);

  if (!thoughtText || !thoughtText.trim()) return null;

  return (
    <div className="my-2.5 rounded-lg border border-indigo-500/30 bg-indigo-950/20 overflow-hidden text-sm transition-all shadow-sm">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between px-3.5 py-2 bg-indigo-950/30 hover:bg-indigo-950/50 text-indigo-300 font-mono text-xs transition-colors border-b border-indigo-500/20"
      >
        <div className="flex items-center gap-2">
          <Brain className="w-3.5 h-3.5 text-indigo-400 animate-pulse" />
          <span className="font-semibold uppercase tracking-wider text-[11px] text-indigo-200">
            Temporal Reasoning Engine
          </span>
          {isStreaming && (
            <span className="inline-flex items-center gap-1 text-[10px] text-indigo-400 bg-indigo-500/20 px-1.5 py-0.5 rounded">
              <Sparkles className="w-2.5 h-2.5 animate-spin" />
              Calculating timeline...
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-indigo-400/80 hover:text-indigo-200">
          <span className="text-[10px]">{isOpen ? "Hide Math" : "View Math"}</span>
          {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        </div>
      </button>

      {isOpen && (
        <div className="p-3 bg-[#0c0d14] font-mono text-xs text-indigo-200/90 whitespace-pre-wrap leading-relaxed border-t border-indigo-900/30 overflow-x-auto max-h-72 overflow-y-auto">
          <div className="flex items-center gap-1.5 text-indigo-400/70 text-[10px] mb-1.5 pb-1 border-b border-indigo-900/40">
            <Clock className="w-3 h-3" />
            <span>Chain-of-Thought &amp; Temporal Anchor Calculation</span>
          </div>
          {thoughtText}
        </div>
      )}
    </div>
  );
}

