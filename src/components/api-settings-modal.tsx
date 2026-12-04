"use client";

import React, { useState, useEffect } from "react";
import { X, Check, CheckCircle2, Info, ShieldCheck } from "lucide-react";
import { MeowBrandMark } from "./cat-icons";

export interface ApiSettings {
  groqApiKey: string;
  googleApiKey: string;
  openaiApiKey: string;
  anthropicApiKey: string;
  tavilyApiKey: string;
  modelProvider: "auto" | "groq" | "google" | "openai" | "anthropic";
}

export interface ServerConfigSummary {
  providers?: {
    groq?: boolean;
    google?: boolean;
    openai?: boolean;
    anthropic?: boolean;
  };
  tavily?: boolean;
  activeAutoProvider?: string;
}

interface ApiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (keys: ApiSettings) => void;
  currentSettings: ApiSettings;
  serverConfig?: ServerConfigSummary | null;
}

const PROVIDERS: Array<{
  id: ApiSettings["modelProvider"];
  label: string;
  model: string;
  role: string;
}> = [
  {
    id: "auto",
    label: "Auto Hybrid",
    model: "Groq ⇄ Gemini → OpenAI → Claude",
    role: "Fast Groq routing with automatic Gemini failover and temporal memory.",
  },
  {
    id: "groq",
    label: "Groq",
    model: "openai/gpt-oss-120b",
    role: "Ultra-fast inference (~8,000 TPM free tier).",
  },
  {
    id: "google",
    label: "Gemini 3.5 Flash Lite",
    model: "gemini-3.5-flash-lite",
    role: "Large context window & reliable multi-step tool calling (500/day free).",
  },
  {
    id: "openai",
    label: "OpenAI",
    model: "gpt-4o",
    role: "General-purpose reasoning and structured tables.",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    model: "claude-3-5-sonnet",
    role: "Thorough synthesis and grounded prose.",
  },
];

export function ApiSettingsModal({
  isOpen,
  onClose,
  onSave,
  currentSettings,
  serverConfig,
}: ApiSettingsModalProps) {
  const [groqKey, setGroqKey] = useState(currentSettings.groqApiKey);
  const [googleKey, setGoogleKey] = useState(currentSettings.googleApiKey);
  const [openaiKey, setOpenaiKey] = useState(currentSettings.openaiApiKey);
  const [anthropicKey, setAnthropicKey] = useState(currentSettings.anthropicApiKey);
  const [tavilyKey, setTavilyKey] = useState(currentSettings.tavilyApiKey);
  const [provider, setProvider] = useState<ApiSettings["modelProvider"]>(
    currentSettings.modelProvider || "auto"
  );
  const [savedBadge, setSavedBadge] = useState(false);

  useEffect(() => {
    setGroqKey(currentSettings.groqApiKey);
    setGoogleKey(currentSettings.googleApiKey);
    setOpenaiKey(currentSettings.openaiApiKey);
    setAnthropicKey(currentSettings.anthropicApiKey);
    setTavilyKey(currentSettings.tavilyApiKey);
    setProvider(currentSettings.modelProvider || "auto");
  }, [currentSettings, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isProviderReady = (id: ApiSettings["modelProvider"]): boolean => {
    if (id === "auto") {
      return Boolean(
        groqKey.trim() ||
          googleKey.trim() ||
          openaiKey.trim() ||
          anthropicKey.trim() ||
          serverConfig?.providers?.groq ||
          serverConfig?.providers?.google ||
          serverConfig?.providers?.openai ||
          serverConfig?.providers?.anthropic
      );
    }
    if (id === "groq") return Boolean(groqKey.trim() || serverConfig?.providers?.groq);
    if (id === "google") return Boolean(googleKey.trim() || serverConfig?.providers?.google);
    if (id === "openai") return Boolean(openaiKey.trim() || serverConfig?.providers?.openai);
    return Boolean(anthropicKey.trim() || serverConfig?.providers?.anthropic);
  };

  const handleSave = () => {
    onSave({
      groqApiKey: groqKey.trim(),
      googleApiKey: googleKey.trim(),
      openaiApiKey: openaiKey.trim(),
      anthropicApiKey: anthropicKey.trim(),
      tavilyApiKey: tavilyKey.trim(),
      modelProvider: provider,
    });
    setSavedBadge(true);
    setTimeout(() => {
      setSavedBadge(false);
      onClose();
    }, 400);
  };

  const inputClassName =
    "w-full px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120]/80 border border-[#E2E8F0] dark:border-[#1E293B] text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#C67D2E] dark:focus:border-[#E5A95C] font-mono text-xs transition-colors";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        onClick={onClose}
        aria-hidden="true"
        className="fixed inset-0 bg-[#0F172A]/35 dark:bg-[#020617]/70 backdrop-blur-[2px]"
      />

      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-[#FFFFFF] dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] shadow-xl animate-meow-fade-up overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E293B] shrink-0">
          <div className="flex items-center gap-2.5">
            <MeowBrandMark className="w-5 h-5 text-[#0F172A] dark:text-[#F8FAFC]" />
            <h2
              id="provider-modal-title"
              className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]"
            >
              Model Routing &amp; API Keys
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-4 overflow-y-auto meow-scroll">
          {serverConfig?.activeAutoProvider && (
            <div className="flex items-center justify-between gap-3 text-xs text-[#475569] dark:text-[#94A3B8]">
              <span>Active server auto route</span>
              <span className="font-mono text-[11px] text-[#0F172A] dark:text-[#F1F5F9]">
                {serverConfig.activeAutoProvider}
              </span>
            </div>
          )}

          {/* Provider Selection */}
          <div className="space-y-2" role="radiogroup" aria-label="Model provider override">
            {PROVIDERS.map((item) => {
              const selected = provider === item.id;
              const ready = isProviderReady(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setProvider(item.id)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C67D2E]/50 ${
                    selected
                      ? "border-[#C67D2E] bg-[#C67D2E]/[0.05] dark:border-[#E5A95C] dark:bg-[#E5A95C]/[0.07]"
                      : "border-[#E2E8F0] dark:border-[#1E293B] hover:border-[#CBD5E1] dark:hover:border-[#334155] bg-[#FFFFFF] dark:bg-[#0B1120]/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC] whitespace-nowrap">
                        {item.label}
                      </span>
                      <span className="text-[#94A3B8]" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-xs font-mono text-[#64748B] dark:text-[#94A3B8] truncate">
                        {item.model}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                          ready
                            ? "text-[#16A34A] dark:text-[#4ADE80]"
                            : "text-[#64748B] dark:text-[#94A3B8]"
                        }`}
                      >
                        {ready ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <Info className="w-3.5 h-3.5" />
                        )}
                        <span>{ready ? "Ready" : "Key needed"}</span>
                      </span>

                      <span
                        className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                          selected
                            ? "bg-[#C67D2E] border-[#C67D2E] dark:bg-[#E5A95C] dark:border-[#E5A95C] text-white dark:text-[#0B1120]"
                            : "border-[#CBD5E1] dark:border-[#334155]"
                        }`}
                      >
                        {selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>
                    </div>
                  </div>
                  <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
                    {item.role}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Info strip for browser key overrides */}
          <div className="px-3.5 py-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0B1120]/50 text-xs text-[#475569] dark:text-[#94A3B8] leading-relaxed">
            <div className="flex items-center gap-1.5 font-medium text-[#0F172A] dark:text-[#F8FAFC] mb-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C]" />
              <span>Optional Browser Key Overrides</span>
            </div>
            Server keys in <code className="font-mono">.env</code> load automatically. Keys
            entered below override <code className="font-mono">.env</code> for this browser.
          </div>

          {/* Key inputs */}
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                Groq API Key
              </label>
              <input
                type="password"
                placeholder="gsk_..."
                value={groqKey}
                onChange={(e) => setGroqKey(e.target.value)}
                className={inputClassName}
              />
            </div>

            <div>
              <label className="block font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                Google Gemini API Key
              </label>
              <input
                type="password"
                placeholder="AIza..."
                value={googleKey}
                onChange={(e) => setGoogleKey(e.target.value)}
                className={inputClassName}
              />
            </div>

            <div>
              <label className="block font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                Tavily API Key (Web Search)
              </label>
              <input
                type="password"
                placeholder="tvly-..."
                value={tavilyKey}
                onChange={(e) => setTavilyKey(e.target.value)}
                className={inputClassName}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                  OpenAI API Key
                </label>
                <input
                  type="password"
                  placeholder="sk-proj-..."
                  value={openaiKey}
                  onChange={(e) => setOpenaiKey(e.target.value)}
                  className={inputClassName}
                />
              </div>

              <div>
                <label className="block font-medium text-[#334155] dark:text-[#CBD5E1] mb-1">
                  Anthropic API Key
                </label>
                <input
                  type="password"
                  placeholder="sk-ant-..."
                  value={anthropicKey}
                  onChange={(e) => setAnthropicKey(e.target.value)}
                  className={inputClassName}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#F8FAFC] dark:bg-[#0B1120]/60 border-t border-[#E2E8F0] dark:border-[#1E293B] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium bg-[#C67D2E] text-[#FFFFFF] hover:bg-[#AE6B24] dark:bg-[#E5A95C] dark:text-[#0B1120] dark:hover:bg-[#EEBC79] transition-colors duration-150 whitespace-nowrap"
          >
            {savedBadge ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Saved</span>
              </>
            ) : (
              <span>Save &amp; Apply</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
