"use client";

import React, { useState, useEffect } from "react";
import { KeyRound, X, Check, ShieldCheck, Cpu } from "lucide-react";

export interface ApiSettings {
  groqApiKey: string;
  googleApiKey: string;
  openaiApiKey: string;
  anthropicApiKey: string;
  tavilyApiKey: string;
  modelProvider: "auto" | "groq" | "google" | "openai" | "anthropic";
}

interface ApiSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (keys: ApiSettings) => void;
  currentSettings: ApiSettings;
}

export function ApiSettingsModal({
  isOpen,
  onClose,
  onSave,
  currentSettings,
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

  if (!isOpen) return null;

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
    }, 500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#121215] shadow-2xl overflow-hidden font-sans">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800 bg-[#18181c]">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-indigo-400" />
            <h3 className="font-semibold text-sm text-zinc-100">
              API Keys &amp; Model Configuration
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 p-1 rounded hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
          <div className="p-3 rounded-lg border border-indigo-500/20 bg-indigo-950/20 text-indigo-300 leading-relaxed">
            <div className="flex items-center gap-1.5 font-semibold text-indigo-200 mb-1">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
              <span>Environment or Browser Keys</span>
            </div>
            Keys in <code>.env</code> load automatically on the server. Values entered here override <code>.env</code> for testing.
          </div>

          <div>
            <label className="block font-medium text-zinc-300 mb-1.5">
              Active LLM Provider:
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProvider("auto")}
                className={`col-span-2 py-2 px-3 rounded border text-left flex items-center justify-between transition-colors ${
                  provider === "auto"
                    ? "border-indigo-500 bg-indigo-950/30 text-indigo-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="font-semibold text-xs">Auto-Detect (.env)</div>
                  <div className="text-[10px] text-zinc-400">
                    Groq → Gemini 3.1 Flash Lite → OpenAI → Claude
                  </div>
                </div>
                {provider === "auto" && <Cpu className="w-3.5 h-3.5 text-indigo-400 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => setProvider("groq")}
                className={`py-2 px-3 rounded border text-left flex items-center justify-between transition-colors ${
                  provider === "groq"
                    ? "border-orange-500 bg-orange-950/30 text-orange-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="font-semibold text-xs">Groq (GPT-OSS 120B)</div>
                  <div className="text-[10px] text-zinc-400">Fastest free (~1,000/day)</div>
                </div>
                {provider === "groq" && <Cpu className="w-3.5 h-3.5 text-orange-400 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => setProvider("google")}
                className={`py-2 px-3 rounded border text-left flex items-center justify-between transition-colors ${
                  provider === "google"
                    ? "border-sky-500 bg-sky-950/30 text-sky-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="font-semibold text-xs">Gemini 3.1 Flash Lite</div>
                  <div className="text-[10px] text-zinc-400">Free tier (500/day)</div>
                </div>
                {provider === "google" && <Cpu className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => setProvider("openai")}
                className={`py-2 px-3 rounded border text-left flex items-center justify-between transition-colors ${
                  provider === "openai"
                    ? "border-emerald-500 bg-emerald-950/30 text-emerald-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="font-semibold text-xs">OpenAI GPT-4o</div>
                  <div className="text-[10px] text-zinc-400">Paid API credits</div>
                </div>
                {provider === "openai" && <Cpu className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
              </button>

              <button
                type="button"
                onClick={() => setProvider("anthropic")}
                className={`py-2 px-3 rounded border text-left flex items-center justify-between transition-colors ${
                  provider === "anthropic"
                    ? "border-purple-500 bg-purple-950/30 text-purple-200"
                    : "border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700"
                }`}
              >
                <div>
                  <div className="font-semibold text-xs">Claude 3.5 Sonnet</div>
                  <div className="text-[10px] text-zinc-400">Paid API credits</div>
                </div>
                {provider === "anthropic" && <Cpu className="w-3.5 h-3.5 text-purple-400 shrink-0" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block font-medium text-zinc-300 mb-1">
              Groq API Key (Free &amp; fastest at console.groq.com):
            </label>
            <input
              type="password"
              placeholder="gsk_..."
              value={groqKey}
              onChange={(e) => setGroqKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder-zinc-600 focus:outline-hidden focus:border-indigo-500 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block font-medium text-zinc-300 mb-1">
              Google Gemini API Key (500/day free at aistudio.google.com):
            </label>
            <input
              type="password"
              placeholder="AIza..."
              value={googleKey}
              onChange={(e) => setGoogleKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder-zinc-600 focus:outline-hidden focus:border-indigo-500 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block font-medium text-zinc-300 mb-1">
              Tavily API Key (Required for Web Search):
            </label>
            <input
              type="password"
              placeholder="tvly-..."
              value={tavilyKey}
              onChange={(e) => setTavilyKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder-zinc-600 focus:outline-hidden focus:border-indigo-500 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block font-medium text-zinc-300 mb-1">
              OpenAI API Key (for GPT-4o):
            </label>
            <input
              type="password"
              placeholder="sk-proj-..."
              value={openaiKey}
              onChange={(e) => setOpenaiKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder-zinc-600 focus:outline-hidden focus:border-indigo-500 font-mono text-xs"
            />
          </div>

          <div>
            <label className="block font-medium text-zinc-300 mb-1">
              Anthropic API Key (for Claude 3.5 Sonnet):
            </label>
            <input
              type="password"
              placeholder="sk-ant-..."
              value={anthropicKey}
              onChange={(e) => setAnthropicKey(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 placeholder-zinc-600 focus:outline-hidden focus:border-indigo-500 font-mono text-xs"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-zinc-800 bg-[#18181c]">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-zinc-700 text-zinc-300 hover:bg-zinc-800 transition-colors text-xs"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors text-xs flex items-center gap-1.5"
          >
            {savedBadge ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" />
                <span>Saved!</span>
              </>
            ) : (
              <span>Save Configuration</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
