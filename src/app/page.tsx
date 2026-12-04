"use client";

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  memo,
} from "react";
import { useChat } from "ai/react";
import type { Message } from "ai";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { v4 as uuidv4 } from "uuid";
import {
  Square,
  PanelLeft,
  ArrowDown,
  Trash2,
  Quote,
  AlertCircle,
  RotateCcw,
  Copy,
  Check,
  Timer,
  Ban,
  Sun,
  Moon,
  SlidersHorizontal,
  CalendarClock,
} from "lucide-react";
import { ThoughtAccordion } from "@/components/thought-accordion";
import { ToolCallBadge } from "@/components/tool-call-badge";
import {
  ApiSettingsModal,
  ApiSettings,
  ServerConfigSummary,
} from "@/components/api-settings-modal";
import { ChatSidebar, SidebarSessionMeta } from "@/components/chat-sidebar";
import {
  MeowBrandMark,
  CalmCatWelcomeMark,
  CatEarAvatar,
  PawPrintIcon,
  CatThinkingTail,
} from "@/components/cat-icons";
import { MeowIntroSplash, IntroPhase } from "@/components/meow-intro-splash";
import { extractThoughts } from "@/lib/temporal";
import { getYmdInTimeZone } from "@/lib/temporal/calendar";
import { detectExactDateRecallIntent } from "@/lib/temporal/intent";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;
const INTRO_STORAGE_KEY = "meow-intro-seen";
type LandingDelayStyle = React.CSSProperties & { "--land-delay"?: string };

const GITA_QUOTES = [
  {
    verse: "Bhagavad Gita 2.47",
    text: "You have a right to perform your duty, but not to the fruits of your work.",
  },
  {
    verse: "Bhagavad Gita 2.48",
    text: "Perform your duty with an even mind, remaining steady in both success and failure.",
  },
  {
    verse: "Bhagavad Gita 2.50",
    text: "Discipline in action brings true excellence; devote yourself completely to your craft.",
  },
  {
    verse: "Bhagavad Gita 2.14",
    text: "Hardships and comfort come and go like seasons; endure them steadily without losing resolve.",
  },
  {
    verse: "Bhagavad Gita 2.38",
    text: "Meet gain and loss, victory and setback alike, and give your full effort without fear.",
  },
  {
    verse: "Bhagavad Gita 3.8",
    text: "Perform your appointed work diligently, for disciplined effort always surpasses idleness.",
  },
  {
    verse: "Bhagavad Gita 3.19",
    text: "Do your work calmly and without attachment, for steady action leads to the highest good.",
  },
  {
    verse: "Bhagavad Gita 3.21",
    text: "Whatever standard a dedicated person sets through daily action, others naturally follow.",
  },
  {
    verse: "Bhagavad Gita 3.30",
    text: "Focus your mind, let go of anxiety over outcomes, and pour your strength into the task at hand.",
  },
  {
    verse: "Bhagavad Gita 4.38",
    text: "In this world, there is nothing as purifying and liberating as true knowledge.",
  },
  {
    verse: "Bhagavad Gita 4.39",
    text: "The earnest learner who stays disciplined and masters focus attains lasting wisdom.",
  },
  {
    verse: "Bhagavad Gita 5.2",
    text: "Consistent, dedicated action in daily work stands higher than stepping away from effort.",
  },
  {
    verse: "Bhagavad Gita 6.5",
    text: "Elevate yourself through your own mind; never let the mind hold you back.",
  },
  {
    verse: "Bhagavad Gita 6.6",
    text: "For one who has conquered self-discipline, the mind is a friend; for the undisciplined, an enemy.",
  },
  {
    verse: "Bhagavad Gita 6.17",
    text: "Moderation and discipline in work, rest, and habits bring clarity and end needless strain.",
  },
  {
    verse: "Bhagavad Gita 6.26",
    text: "Whenever the restless mind drifts away, calmly bring it back under steady discipline.",
  },
  {
    verse: "Bhagavad Gita 6.35",
    text: "The mind is restless and hard to tame, yet it is mastered through relentless practice.",
  },
  {
    verse: "Bhagavad Gita 12.15",
    text: "Remain unshaken by pressure, free from impatience and fear, and stay firm in your work.",
  },
  {
    verse: "Bhagavad Gita 18.37",
    text: "What feels demanding like discipline at first becomes nectar at the end through self-mastery.",
  },
  {
    verse: "Bhagavad Gita 18.45",
    text: "Devoted wholeheartedly to their own daily work and craft, a person achieves true mastery.",
  },
];

const QUOTE_BAG_STORAGE_KEY = "meow-quote-bag";
const LAST_QUOTE_STORAGE_KEY = "meow-last-quote-idx";

function drawNextQuoteIndex(): number {
  const total = GITA_QUOTES.length;
  try {
    const lastRaw = localStorage.getItem(LAST_QUOTE_STORAGE_KEY);
    const lastIdx = lastRaw !== null ? Number(lastRaw) : -1;
    let bag: number[] = [];
    const saved = localStorage.getItem(QUOTE_BAG_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        bag = parsed.filter((n) => Number.isInteger(n) && n >= 0 && n < total);
      }
    }
    if (bag.length === 0) {
      bag = Array.from({ length: total }, (_, i) => i).filter((i) => i !== lastIdx);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
    }
    const nextIdx = bag.pop() ?? 0;
    localStorage.setItem(QUOTE_BAG_STORAGE_KEY, JSON.stringify(bag));
    localStorage.setItem(LAST_QUOTE_STORAGE_KEY, String(nextIdx));
    return nextIdx;
  } catch {
    return 0;
  }
}

const THEME_OVERRIDE_STORAGE_KEY = "meow-theme-override";

function getLocalHour(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const rawHour = parts.find((p) => p.type === "hour")?.value ?? "0";
  return parseInt(rawHour, 10) % 24;
}

function getLocalGreeting(now: Date, timeZone: string): string {
  try {
    const hour = getLocalHour(now, timeZone);
    if (hour >= 5 && hour < 12) return "Good morning";
    if (hour >= 12 && hour < 17) return "Good afternoon";
    return "Good evening";
  } catch {
    return "Hello";
  }
}

function getTimeBasedThemeSchedule(now: Date, timeZone: string): {
  autoTheme: "light" | "dark";
  slot: string;
} {
  let hour: number;
  let ymd: string;
  try {
    hour = getLocalHour(now, timeZone);
    ymd = getYmdInTimeZone(now, timeZone);
  } catch {
    hour = now.getHours();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    ymd = `${y}-${m}-${d}`;
  }
  const autoTheme: "light" | "dark" = hour >= 6 && hour < 18 ? "light" : "dark";
  return {
    autoTheme,
    slot: `${ymd}-${autoTheme === "dark" ? "night" : "day"}`,
  };
}

function resolveThemeForTime(now: Date, timeZone: string): "light" | "dark" {
  const { autoTheme, slot } = getTimeBasedThemeSchedule(now, timeZone);
  try {
    localStorage.removeItem("meow-theme");
    const raw = localStorage.getItem(THEME_OVERRIDE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { slot?: string; theme?: string } | null;
      if (
        parsed &&
        parsed.slot === slot &&
        (parsed.theme === "light" || parsed.theme === "dark")
      ) {
        return parsed.theme;
      }
      localStorage.removeItem(THEME_OVERRIDE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return autoTheme;
}

const DEFAULT_SETTINGS: ApiSettings = {
  groqApiKey: "",
  googleApiKey: "",
  tavilyApiKey: "",
  modelProvider: "auto",
};

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props?.children);
  }
  return "";
}

const CodeBlock = memo(function CodeBlock({ children }: { children?: React.ReactNode }) {
  const [copied, setCopied] = useState(false);

  let language = "code";
  if (React.isValidElement<{ className?: string }>(children)) {
    const match = (children.props?.className || "").match(/language-([a-z0-9_+#-]+)/i);
    if (match?.[1]) language = match[1].toLowerCase();
  }

  const rawCode = extractNodeText(children).replace(/\n$/, "");

  const handleCopyCode = () => {
    if (!rawCode) return;
    navigator.clipboard.writeText(rawCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#F8FAFC] dark:bg-[#0F172A] overflow-hidden meow-code-block">
      <div className="px-3.5 py-1.5 border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F1F5F9]/80 dark:bg-[#111827] flex items-center justify-between text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
        <span>{language}</span>
        <button
          type="button"
          onClick={handleCopyCode}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-[#E2E8F0]/70 dark:hover:bg-[#1E293B] text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
          title="Copy code"
          aria-label="Copy code"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#16A34A] dark:text-[#4ADE80]" />
              <span className="text-[#16A34A] dark:text-[#4ADE80]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="!m-0 !border-0 !bg-transparent !rounded-none !p-3.5 overflow-x-auto text-[13px] leading-relaxed meow-scroll">
        {children}
      </pre>
    </div>
  );
});

const MARKDOWN_COMPONENTS = {
  a: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a
      {...props}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline decoration-[#C67D2E]/40 underline-offset-[3px] hover:decoration-[#C67D2E] dark:decoration-[#E5A95C]/40 dark:hover:decoration-[#E5A95C]"
    >
      {children}
    </a>
  ),
  pre: ({ children }: React.HTMLAttributes<HTMLPreElement>) => (
    <CodeBlock>{children}</CodeBlock>
  ),
  table: ({ children, ...props }: React.TableHTMLAttributes<HTMLTableElement>) => (
    <div className="my-3.5 overflow-x-auto rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#FFFFFF] dark:bg-[#0F172A]/60 meow-scroll">
      <table {...props} className="!my-0">
        {children}
      </table>
    </div>
  ),
};

function LiveGenerationBar({
  startTimeMs,
  onStop,
}: {
  startTimeMs: number | null;
  onStop: () => void;
}) {
  const fallbackStartRef = useRef<number | null>(null);
  if (fallbackStartRef.current === null && startTimeMs === null) {
    fallbackStartRef.current = performance.now();
  }
  const effectiveStart = startTimeMs ?? fallbackStartRef.current ?? 0;
  const [elapsed, setElapsed] = useState<number>(0);

  useEffect(() => {
    setElapsed(Math.max(0, (performance.now() - effectiveStart) / 1000));
    const id = setInterval(() => {
      setElapsed(Math.max(0, (performance.now() - effectiveStart) / 1000));
    }, 50);
    return () => clearInterval(id);
  }, [effectiveStart]);

  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#FFFFFF]/80 dark:bg-[#111827]/70 text-xs text-[#64748B] dark:text-[#94A3B8] animate-meow-fade-up">
      <div className="flex items-center gap-2 min-w-0">
        <CatThinkingTail className="w-4 h-4 text-[#C67D2E] dark:text-[#E5A95C] shrink-0" />
        <span className="truncate">Looking things up calmly…</span>
        <span className="font-mono tabular-nums text-[11px] text-[#C67D2E] dark:text-[#E5A95C] shrink-0">
          ({elapsed.toFixed(2)}s)
        </span>
      </div>
      <button
        type="button"
        onClick={onStop}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F172A] text-[#FFFFFF] hover:bg-[#1E293B] dark:bg-[#F8FAFC] dark:text-[#0F172A] dark:hover:bg-[#E2E8F0] text-[11px] font-medium transition-colors shrink-0"
        title="Stop generating response"
      >
        <Square className="w-2.5 h-2.5 fill-current" />
        <span>Stop</span>
      </button>
    </div>
  );
}

/**
 * 60fps progressive reveal buffer for the active streaming message.
 * - Loaded history and stopped generations render immediately with 0 delay.
 * - Large provider bursts (Groq/Gemini) glide onto screen smoothly and freeze cleanly on Stop.
 */
function useSmoothedStreamText(
  messageId: string,
  rawText: string,
  isActiveStream: boolean,
  isStopped: boolean,
  onRevealChange?: (id: string, isRevealing: boolean) => void
): { text: string; isRevealing: boolean } {
  const sawLiveRef = useRef<boolean>(isActiveStream);
  const frozenLenRef = useRef<number | null>(null);
  const wasRevealingRef = useRef<boolean>(false);
  const [shownLen, setShownLen] = useState<number>(() =>
    isActiveStream ? 0 : rawText.length
  );
  const shownLenRef = useRef<number>(shownLen);
  shownLenRef.current = shownLen;

  if (isActiveStream && !isStopped) {
    sawLiveRef.current = true;
    frozenLenRef.current = null;
  }

  // Freeze text immediately at exact visible position when user clicks Stop
  if (isStopped && sawLiveRef.current && frozenLenRef.current === null) {
    frozenLenRef.current = shownLenRef.current;
  }
  if (!isStopped && frozenLenRef.current !== null) {
    frozenLenRef.current = null;
  }

  useEffect(() => {
    const setRevealing = (nextVal: boolean) => {
      if (wasRevealingRef.current !== nextVal) {
        wasRevealingRef.current = nextVal;
        onRevealChange?.(messageId, nextVal);
      }
    };

    if (!sawLiveRef.current) {
      if (shownLenRef.current !== rawText.length) {
        shownLenRef.current = rawText.length;
        setShownLen(rawText.length);
      }
      setRevealing(false);
      return;
    }

    if (isStopped) {
      setRevealing(false);
      return;
    }

    if (shownLenRef.current >= rawText.length) {
      setRevealing(false);
      return;
    }

    setRevealing(true);
    let rafId = 0;
    const stepFrame = () => {
      const targetLen = rawText.length;
      const cur = shownLenRef.current;
      if (cur >= targetLen) {
        setRevealing(false);
        return;
      }

      const remaining = targetLen - cur;
      const step = Math.max(4, Math.ceil(remaining * 0.16));
      const next = Math.min(targetLen, cur + step);
      shownLenRef.current = next;
      setShownLen(next);

      if (next < targetLen) {
        rafId = requestAnimationFrame(stepFrame);
      } else {
        setRevealing(false);
      }
    };

    rafId = requestAnimationFrame(stepFrame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [messageId, rawText, isActiveStream, isStopped, onRevealChange]);

  useEffect(() => {
    return () => {
      if (wasRevealingRef.current) {
        wasRevealingRef.current = false;
        onRevealChange?.(messageId, false);
      }
    };
  }, [messageId, onRevealChange]);

  if (!sawLiveRef.current) {
    return { text: rawText, isRevealing: false };
  }
  if (isStopped && frozenLenRef.current !== null) {
    return { text: rawText.slice(0, frozenLenRef.current), isRevealing: false };
  }
  const done = shownLen >= rawText.length;
  return { text: done ? rawText : rawText.slice(0, shownLen), isRevealing: !done };
}

function sanitizeRenderedMarkdown(markdown: string): string {
  // Replace raw HTML <br> tags outside fenced/inline code spans so GFM tables never show literal "<br>"
  const segments = markdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => (idx % 2 === 1 ? seg : seg.replace(/<br\s*\/?>/gi, " · ")))
    .join("");
}

function StoppedResponseNotice({ withDivider }: { withDivider: boolean }) {
  return (
    <div
      className={`flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#94A3B8] italic ${
        withDivider ? "mt-3 pt-2.5 border-t border-[#E2E8F0]/80 dark:border-[#1E293B]" : ""
      }`}
    >
      <Ban className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
      <span>You stopped this response</span>
    </div>
  );
}

function formatTimestampWithMs(dateInput: Date | string | number): string {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "";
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

const MessageBubble = memo(function MessageBubble({
  message,
  isActiveStream,
  latencySec,
  completedAt,
  isCopied,
  isStopped,
  onCopy,
  onRevealChange,
  turnRef,
}: {
  message: Message;
  isActiveStream: boolean;
  latencySec?: number;
  completedAt?: Date;
  isCopied: boolean;
  isStopped?: boolean;
  onCopy: (id: string, text: string) => void;
  onRevealChange?: (id: string, isRevealing: boolean) => void;
  turnRef?: React.Ref<HTMLDivElement>;
}) {
  const isUser = message.role === "user";
  const { thoughts, cleanContent, isThinking } = extractThoughts(message.content);
  const { text: smoothedCleanContent, isRevealing } = useSmoothedStreamText(
    message.id,
    cleanContent,
    !isUser && isActiveStream,
    Boolean(isStopped),
    !isUser ? onRevealChange : undefined
  );
  const copyPayload = isUser
    ? cleanContent || message.content
    : isStopped
      ? smoothedCleanContent
      : cleanContent;
  const hasContentAboveStopNotice = Boolean(
    smoothedCleanContent ||
      thoughts.length > 0 ||
      (message.toolInvocations && message.toolInvocations.length > 0)
  );
  const showStreamingCaret = !isUser && !isStopped && (isActiveStream || isRevealing);

  if (isUser) {
    return (
      <div
        ref={turnRef}
        className="group flex flex-col items-end animate-meow-fade-up"
      >
        <div className="flex items-center justify-end gap-2 max-w-full">
          {copyPayload && (
            <button
              type="button"
              onClick={() => onCopy(message.id, copyPayload)}
              className="opacity-75 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 p-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#111827] hover:bg-[#F1F5F9] dark:hover:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#1E293B] text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-all duration-150 shrink-0"
              title="Copy prompt"
              aria-label="Copy prompt"
            >
              {isCopied ? (
                <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#4ADE80]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <div className="max-w-[85%] sm:max-w-[78%] px-4 py-3 rounded-2xl bg-[#F1F5F9] dark:bg-[#172033] border border-[#E2E8F0] dark:border-[#1E293B] text-[15px] leading-relaxed text-[#0F172A] dark:text-[#F8FAFC] whitespace-pre-wrap break-words">
            {cleanContent || message.content}
          </div>
        </div>

        {message.createdAt && (
          <div className="mt-1.5 text-[11px] font-mono tabular-nums text-[#94A3B8]">
            {formatTimestampWithMs(message.createdAt)}
          </div>
        )}
      </div>
    );
  }

  // Meow Editorial Assistant Message
  return (
    <article
      ref={turnRef}
      className="group flex items-start gap-2.5 sm:gap-3.5 animate-meow-fade-up"
    >
      <CatEarAvatar active={Boolean(isActiveStream && !isStopped)} className="mt-0.5" />

      <div className="flex-1 min-w-0">
        {/* Structured Tool Traces */}
        {message.toolInvocations && message.toolInvocations.length > 0 && (
          <div className="mb-3 space-y-1.5">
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

        {/* Collapsible Reasoning Accordion */}
        {thoughts.length > 0 &&
          thoughts.map((th, i) => (
            <ThoughtAccordion
              key={i}
              thoughtText={th}
              isStreaming={Boolean(isActiveStream && isThinking)}
            />
          ))}

        {/* Main Prose + Sanitized Markdown + Code Block Copy */}
        {smoothedCleanContent ? (
          <div className="meow-prose max-w-none break-words">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
              {sanitizeRenderedMarkdown(smoothedCleanContent)}
            </ReactMarkdown>
            {showStreamingCaret && (
              <span
                aria-hidden="true"
                className="inline-block w-1.5 h-4 ml-1 align-middle rounded-[2px] bg-[#C67D2E] dark:bg-[#E5A95C] animate-meow-caret"
              />
            )}
          </div>
        ) : showStreamingCaret &&
          thoughts.length === 0 &&
          (!message.toolInvocations || message.toolInvocations.length === 0) ? (
          <div className="inline-flex items-center gap-2 py-1 text-xs text-[#64748B] dark:text-[#94A3B8]">
            <CatThinkingTail className="w-4 h-4 text-[#C67D2E] dark:text-[#E5A95C]" />
            <span>Reading context &amp; composing answer…</span>
          </div>
        ) : null}

        {isStopped && <StoppedResponseNotice withDivider={hasContentAboveStopNotice} />}

        {/* Quiet Action & Metadata Footer */}
        {(completedAt || message.createdAt || latencySec !== undefined || copyPayload) && (
          <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-[#94A3B8]">
            <div className="flex items-center gap-2 font-mono tabular-nums min-w-0">
              {(completedAt || message.createdAt) && (
                <span className="truncate">
                  {formatTimestampWithMs(completedAt || message.createdAt || new Date())}
                </span>
              )}
              {latencySec !== undefined && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#16A34A] dark:text-[#4ADE80] font-medium whitespace-nowrap">
                    <Timer className="w-3 h-3" />
                    <span>{latencySec.toFixed(2)}s</span>
                  </span>
                </>
              )}
            </div>

            {copyPayload && (
              <button
                type="button"
                onClick={() => onCopy(message.id, copyPayload)}
                title="Copy response"
                aria-label="Copy response"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors duration-150 shrink-0"
              >
                {isCopied ? (
                  <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#4ADE80]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{isCopied ? "Copied" : "Copy"}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
});

export default function ChatPage() {
  const [sessionId, setSessionId] = useState<string>("");
  const [sessions, setSessions] = useState<SidebarSessionMeta[]>([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [isViewportReady, setIsViewportReady] = useState<boolean>(false);
  const [loadingSession, setLoadingSession] = useState<boolean>(false);
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [nowDate, setNowDate] = useState<Date | null>(null);
  const [systemClock, setSystemClock] = useState<string>("");
  const [clientTimeZone, setClientTimeZone] = useState<string>("UTC");
  const [serverConfig, setServerConfig] = useState<ServerConfigSummary | null>(null);
  const [lastResolvedProvider, setLastResolvedProvider] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [quoteIndex, setQuoteIndex] = useState<number>(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [settings, setSettings] = useState<ApiSettings>(DEFAULT_SETTINGS);
  const [generationStartMs, setGenerationStartMs] = useState<number | null>(null);
  const [revealingMessageId, setRevealingMessageId] = useState<string | null>(null);
  const [hasActiveTurn, setHasActiveTurn] = useState<boolean>(false);
  const [spacerPx, setSpacerPx] = useState<number>(0);
  const [showScrollDown, setShowScrollDown] = useState<boolean>(false);
  const [messageLatencies, setMessageLatencies] = useState<Record<string, number>>({});
  const [messageCompletedAt, setMessageCompletedAt] = useState<Record<string, Date>>({});
  const [stoppedAssistantIds, setStoppedAssistantIds] = useState<Record<string, true>>({});
  const [stoppedAfterUserIds, setStoppedAfterUserIds] = useState<Record<string, true>>({});
  const [introPhase, setIntroPhase] = useState<IntroPhase>("done");
  const [introPlayedOnMount, setIntroPlayedOnMount] = useState<boolean>(false);

  const mainScrollRef = useRef<HTMLElement>(null);
  const innerContentRef = useRef<HTMLDivElement>(null);
  const lastUserTurnRef = useRef<HTMLDivElement>(null);
  const bottomSentinelRef = useRef<HTMLDivElement>(null);
  const welcomeCatRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const introTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const hasActiveTurnRef = useRef<boolean>(false);
  hasActiveTurnRef.current = hasActiveTurn;
  const programmaticScrollUntilRef = useRef<number>(0);
  const pendingAnchorUserCountRef = useRef<number | null>(null);
  const pendingJumpToBottomRef = useRef<boolean>(false);
  const requestStartRef = useRef<number | null>(null);
  const activeSessionRef = useRef<string>("");
  const skipNextHistoryFetchRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearIntroTimers = useCallback(() => {
    for (const t of introTimersRef.current) clearTimeout(t);
    introTimersRef.current = [];
  }, []);

  const handleSkipIntro = useCallback(() => {
    clearIntroTimers();
    try {
      sessionStorage.setItem(INTRO_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
    document.documentElement.removeAttribute("data-meow-intro");
    setIntroPhase("skipping");
    const finishTimer = setTimeout(() => {
      setIntroPhase("done");
    }, 200);
    introTimersRef.current = [finishTimer];
  }, [clearIntroTimers]);

  useIsomorphicLayoutEffect(() => {
    let shouldPlay = false;
    try {
      const reducedMotion =
        window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const alreadySeen = sessionStorage.getItem(INTRO_STORAGE_KEY) === "1";
      shouldPlay = !reducedMotion && !alreadySeen;
    } catch {
      shouldPlay = false;
    }

    document.documentElement.removeAttribute("data-meow-intro");

    if (!shouldPlay) return;

    setIntroPlayedOnMount(true);
    setIntroPhase("drawing");

    const glideTimer = setTimeout(() => {
      try {
        sessionStorage.setItem(INTRO_STORAGE_KEY, "1");
      } catch {
        // ignore storage errors
      }
      setIntroPhase("gliding");
    }, 1320);

    const doneTimer = setTimeout(() => {
      setIntroPhase("done");
    }, 2200);

    introTimersRef.current = [glideTimer, doneTimer];
    return () => clearIntroTimers();
  }, [clearIntroTimers]);

  const showToast = useCallback((text: string) => {
    setToast(text);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2000);
  }, []);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/sessions");
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.sessions)) {
          setSessions(data.sessions);
        }
      }
    } catch (err) {
      console.error("Failed to fetch sessions:", err);
    }
  }, []);

  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setTheme(isDark ? "dark" : "light");

    if (window.innerWidth < 1024) {
      setIsSidebarOpen(false);
    }
    setIsViewportReady(true);

    fetch("/api/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setServerConfig(d);
      })
      .catch(() => {});

    fetchSessions();

    // URL-synced navigation: `/?c=<id>` restores that chat; `/` opens a clean New Chat.
    const params = new URLSearchParams(window.location.search);
    const urlChatId = params.get("c");
    if (urlChatId) {
      setSessionId(urlChatId);
    } else {
      skipNextHistoryFetchRef.current = true;
      setSessionId(uuidv4());
      setQuoteIndex(drawNextQuoteIndex());
    }

    const savedKeys = localStorage.getItem("temporal_search_api_keys");
    if (savedKeys) {
      try {
        const parsed = JSON.parse(savedKeys);
        setSettings({
          groqApiKey: typeof parsed.groqApiKey === "string" ? parsed.groqApiKey : "",
          googleApiKey: typeof parsed.googleApiKey === "string" ? parsed.googleApiKey : "",
          tavilyApiKey: typeof parsed.tavilyApiKey === "string" ? parsed.tavilyApiKey : "",
          modelProvider: parsed.modelProvider === "google" ? "google" : "auto",
        });
      } catch (err) {
        console.error("Failed to parse saved keys:", err);
      }
    }
  }, [fetchSessions]);

  useEffect(() => {
    let tz = "UTC";
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) {
        tz = detected;
        setClientTimeZone(detected);
      }
    } catch {
      // Fallback remains UTC
    }

    const updateClock = () => {
      const now = new Date();
      setNowDate(now);
      setSystemClock(
        new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(now)
      );
      const timeResolvedTheme = resolveThemeForTime(now, tz);
      document.documentElement.classList.toggle("dark", timeResolvedTheme === "dark");
      setTheme((prev) => (prev === timeResolvedTheme ? prev : timeResolvedTheme));
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        const { autoTheme, slot } = getTimeBasedThemeSchedule(new Date(), clientTimeZone);
        if (next === autoTheme) {
          localStorage.removeItem(THEME_OVERRIDE_STORAGE_KEY);
        } else {
          localStorage.setItem(
            THEME_OVERRIDE_STORAGE_KEY,
            JSON.stringify({ slot, theme: next })
          );
        }
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, [clientTimeZone]);

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    isLoading,
    error,
    reload,
    stop,
    setMessages,
  } = useChat({
    api: "/api/chat",
    id: sessionId,
    body: {
      sessionId,
      timeZone: clientTimeZone,
      groqApiKey: settings.groqApiKey,
      googleApiKey: settings.googleApiKey,
      tavilyApiKey: settings.tavilyApiKey,
      modelProvider: settings.modelProvider,
    },
    onResponse: (resp) => {
      const activeProvider = resp.headers.get("x-model-provider");
      if (activeProvider) setLastResolvedProvider(activeProvider);
    },
    onFinish: (message) => {
      if (requestStartRef.current !== null) {
        const finalSec = (performance.now() - requestStartRef.current) / 1000;
        requestStartRef.current = null;
        setGenerationStartMs(null);
        if (message?.id) {
          setMessageLatencies((prev) => ({ ...prev, [message.id]: finalSec }));
          setMessageCompletedAt((prev) => ({ ...prev, [message.id]: new Date() }));
        }
      }
      fetchSessions();
    },
    onError: () => {
      requestStartRef.current = null;
      setGenerationStartMs(null);
    },
  });

  const startRequestTimer = () => {
    const nowMs = performance.now();
    requestStartRef.current = nowMs;
    setGenerationStartMs(nowMs);
  };

  const resetTimer = () => {
    requestStartRef.current = null;
    setGenerationStartMs(null);
  };

  const updateLayoutMetrics = useCallback(() => {
    const mainEl = mainScrollRef.current;
    const sentinelEl = bottomSentinelRef.current;
    const innerEl = innerContentRef.current;
    if (!mainEl || !sentinelEl) {
      setShowScrollDown(false);
      return;
    }

    const mainRect = mainEl.getBoundingClientRect();
    const sentinelRect = sentinelEl.getBoundingClientRect();
    setShowScrollDown(sentinelRect.bottom - mainRect.bottom > 48);

    if (hasActiveTurnRef.current && lastUserTurnRef.current && innerEl) {
      const innerRect = innerEl.getBoundingClientRect();
      const userRect = lastUserTurnRef.current.getBoundingClientRect();
      const aboveHeight = Math.max(0, userRect.top - innerRect.top);
      const activeBlockHeight = Math.max(0, sentinelRect.top - userRect.top);
      const nextSpacer = Math.min(
        Math.round(aboveHeight),
        Math.max(0, Math.round(mainRect.height - activeBlockHeight - 48))
      );
      setSpacerPx((prev) => (Math.abs(prev - nextSpacer) > 6 ? nextSpacer : prev));
    } else {
      setSpacerPx((prev) => (prev !== 0 ? 0 : prev));
    }
  }, []);

  const cancelProgrammaticScroll = useCallback(() => {
    if (performance.now() < programmaticScrollUntilRef.current && mainScrollRef.current) {
      programmaticScrollUntilRef.current = 0;
      mainScrollRef.current.scrollTo({
        top: mainScrollRef.current.scrollTop,
        behavior: "auto",
      });
    }
  }, []);

  const scrollToContentBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const mainEl = mainScrollRef.current;
    const sentinelEl = bottomSentinelRef.current;
    if (!mainEl || !sentinelEl) return;
    const mainRect = mainEl.getBoundingClientRect();
    const sentinelRect = sentinelEl.getBoundingClientRect();
    const targetTop = Math.max(
      0,
      mainEl.scrollTop + (sentinelRect.bottom - mainRect.bottom) + 16
    );
    if (behavior === "smooth") {
      programmaticScrollUntilRef.current = performance.now() + 700;
    }
    mainEl.scrollTo({ top: targetTop, behavior });
  }, []);

  const handleTimedSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isLoading || revealingMessageId !== null || !input.trim() || !sessionId) return;
    window.history.replaceState(null, "", `/?c=${encodeURIComponent(sessionId)}`);
    const currentUserCount = messages.filter((m) => m.role === "user").length;
    setHasActiveTurn(true);
    pendingAnchorUserCountRef.current = currentUserCount + 1;
    startRequestTimer();
    handleSubmit(e);
  };

  const handleTimedRetry = () => {
    if (isLoading || revealingMessageId !== null) return;
    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    const lastAssistantMsg = [...messages].reverse().find((m) => m.role === "assistant");
    if (lastUserMsg) {
      setStoppedAfterUserIds((prev) => {
        if (!prev[lastUserMsg.id]) return prev;
        const next = { ...prev };
        delete next[lastUserMsg.id];
        return next;
      });
    }
    if (lastAssistantMsg) {
      setStoppedAssistantIds((prev) => {
        if (!prev[lastAssistantMsg.id]) return prev;
        const next = { ...prev };
        delete next[lastAssistantMsg.id];
        return next;
      });
    }
    const currentUserCount = messages.filter((m) => m.role === "user").length;
    setHasActiveTurn(true);
    pendingAnchorUserCountRef.current = Math.max(1, currentUserCount);
    startRequestTimer();
    reload();
  };

  const handleStopGeneration = () => {
    const lastMsg = messages[messages.length - 1];
    const targetAssistantId =
      revealingMessageId || (lastMsg?.role === "assistant" ? lastMsg.id : null);
    if (targetAssistantId) {
      setStoppedAssistantIds((prev) => ({ ...prev, [targetAssistantId]: true }));
    } else if (lastMsg?.role === "user") {
      setStoppedAfterUserIds((prev) => ({ ...prev, [lastMsg.id]: true }));
    }
    stop();
    setRevealingMessageId(null);
    requestStartRef.current = null;
    setGenerationStartMs(null);
    fetchSessions();
  };

  const handleRevealChange = useCallback((id: string, isRevealing: boolean) => {
    setRevealingMessageId((prev) => (isRevealing ? id : prev === id ? null : prev));
  }, []);

  // Load persisted messages when switching to an existing session in the sidebar or URL
  useEffect(() => {
    if (!sessionId) return;
    if (skipNextHistoryFetchRef.current) {
      skipNextHistoryFetchRef.current = false;
      setLoadingSession(false);
      return;
    }

    activeSessionRef.current = sessionId;
    setLoadingSession(true);

    const loadSessionHistory = async () => {
      try {
        const res = await fetch(`/api/sessions/${sessionId}`);
        if (activeSessionRef.current !== sessionId) return;
        if (res.ok) {
          const data = await res.json();
          if (data.messages && data.messages.length > 0) {
            const loadedLatencies: Record<string, number> = {};
            const loadedStoppedAfterUsers: Record<string, true> = {};
            const loadedStoppedAssistants: Record<string, true> = {};

            for (let i = 0; i < data.messages.length; i++) {
              const m = data.messages[i];
              const nextMsg = data.messages[i + 1];
              if (typeof m.latencyMs === "number") {
                loadedLatencies[m.id] = m.latencyMs / 1000;
              }
              if (m.role === "user" && m.status === "cancelled") {
                if (!nextMsg || nextMsg.role !== "assistant") {
                  loadedStoppedAfterUsers[m.id] = true;
                } else if (nextMsg.role === "assistant") {
                  loadedStoppedAssistants[nextMsg.id] = true;
                }
              }
              if (m.role === "assistant" && m.status === "cancelled") {
                loadedStoppedAssistants[m.id] = true;
              }
            }

            setHasActiveTurn(false);
            setSpacerPx(0);
            pendingJumpToBottomRef.current = true;
            setMessageLatencies(loadedLatencies);
            setMessageCompletedAt({});
            setRevealingMessageId(null);
            setStoppedAssistantIds(loadedStoppedAssistants);
            setStoppedAfterUserIds(loadedStoppedAfterUsers);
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
            setHasActiveTurn(false);
            setSpacerPx(0);
            setShowScrollDown(false);
            setMessageLatencies({});
            setMessageCompletedAt({});
            setRevealingMessageId(null);
            setStoppedAssistantIds({});
            setStoppedAfterUserIds({});
            setMessages([]);
          }
        }
      } catch (err) {
        console.error("Failed to load session messages:", err);
      } finally {
        if (activeSessionRef.current === sessionId) {
          setLoadingSession(false);
        }
      }
    };
    loadSessionHistory();
  }, [sessionId, setMessages]);

  // Observe content height changes during streaming reveal so bottom spacer shrinks cleanly
  useEffect(() => {
    const innerEl = innerContentRef.current;
    const mainEl = mainScrollRef.current;
    if (!innerEl && !mainEl) return;

    const ro = new ResizeObserver(() => {
      updateLayoutMetrics();
    });
    if (innerEl) ro.observe(innerEl);
    if (mainEl) ro.observe(mainEl);
    return () => ro.disconnect();
  }, [updateLayoutMetrics]);

  // Turn framing: anchor new question near top once on submit, jump once on history load
  useEffect(() => {
    const mainEl = mainScrollRef.current;
    if (!mainEl) return;

    const currentUserCount = messages.filter((m) => m.role === "user").length;
    if (
      pendingAnchorUserCountRef.current !== null &&
      currentUserCount >= pendingAnchorUserCountRef.current &&
      lastUserTurnRef.current
    ) {
      pendingAnchorUserCountRef.current = null;
      requestAnimationFrame(() => {
        updateLayoutMetrics();
        requestAnimationFrame(() => {
          const el = mainScrollRef.current;
          const turnEl = lastUserTurnRef.current;
          if (!el || !turnEl) return;
          const mainRect = el.getBoundingClientRect();
          const turnRect = turnEl.getBoundingClientRect();
          const targetTop = Math.max(0, el.scrollTop + (turnRect.top - mainRect.top) - 20);
          programmaticScrollUntilRef.current = performance.now() + 700;
          el.scrollTo({ top: targetTop, behavior: "smooth" });
          updateLayoutMetrics();
        });
      });
      return;
    }

    if (pendingJumpToBottomRef.current) {
      pendingJumpToBottomRef.current = false;
      requestAnimationFrame(() => {
        scrollToContentBottom("auto");
        updateLayoutMetrics();
      });
      return;
    }

    const rafId = requestAnimationFrame(updateLayoutMetrics);
    return () => cancelAnimationFrame(rafId);
  }, [messages, isLoading, error, scrollToContentBottom, updateLayoutMetrics]);

  const handleSelectSession = (id: string) => {
    if (isLoading || revealingMessageId !== null) stop();
    skipNextHistoryFetchRef.current = false;
    setHasActiveTurn(false);
    setSpacerPx(0);
    setShowScrollDown(false);
    setLastResolvedProvider(null);
    window.history.replaceState(null, "", `/?c=${encodeURIComponent(id)}`);
    setSessionId(id);
    resetTimer();
  };

  const handleNewChat = () => {
    if (isLoading || revealingMessageId !== null) stop();
    const newId = uuidv4();
    skipNextHistoryFetchRef.current = true;
    setLoadingSession(false);
    setHasActiveTurn(false);
    setSpacerPx(0);
    setShowScrollDown(false);
    setLastResolvedProvider(null);
    setQuoteIndex(drawNextQuoteIndex());
    window.history.replaceState(null, "", "/");
    setSessionId(newId);
    setMessages([]);
    setMessageLatencies({});
    setMessageCompletedAt({});
    setRevealingMessageId(null);
    setStoppedAssistantIds({});
    setStoppedAfterUserIds({});
    resetTimer();
  };

  const handleDeleteSession = async (id: string) => {
    try {
      await fetch(`/api/sessions/${id}`, { method: "DELETE" });
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (sessionId === id) {
        handleNewChat();
      }
      showToast("Chat deleted");
    } catch (err) {
      console.error("Failed to delete session:", err);
    }
  };

  const handleClearAllSessions = async () => {
    try {
      const res = await fetch("/api/sessions", { method: "DELETE" });
      if (res.ok) {
        setSessions([]);
        handleNewChat();
        showToast("All chats cleared");
      }
    } catch (err) {
      console.error("Failed to clear all chats:", err);
    }
  };

  // Auto-grow multi-line chat textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input]);

  const handleSaveSettings = (newSettings: ApiSettings) => {
    setSettings(newSettings);
    setLastResolvedProvider(null);
    localStorage.setItem("temporal_search_api_keys", JSON.stringify(newSettings));
    showToast("Model routing updated");
  };

  const handleCopy = useCallback(
    (id: string, text: string) => {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      showToast("Copied to clipboard");
      setTimeout(() => setCopiedId(null), 1500);
    },
    [showToast]
  );

  const effectiveProvider =
    settings.modelProvider === "auto"
      ? lastResolvedProvider ||
        (settings.groqApiKey
          ? "groq"
          : settings.googleApiKey
            ? "google"
            : serverConfig?.activeAutoProvider || "auto")
      : settings.modelProvider;

  const providerLabel =
    effectiveProvider === "groq"
      ? "Groq GPT-OSS 120B"
      : effectiveProvider === "google"
        ? "Gemini 3.5 Flash Lite"
        : "Auto";

  const shortZone = useMemo(
    () => clientTimeZone.replace(/_/g, " "),
    [clientTimeZone]
  );

  const todayYmd = useMemo(
    () => getYmdInTimeZone(nowDate ?? new Date(), clientTimeZone),
    [nowDate, clientTimeZone]
  );

  const composerDateHint = useMemo(() => {
    const trimmed = input.trim();
    if (!trimmed) return null;
    const intent = detectExactDateRecallIntent(
      trimmed,
      new Date(`${todayYmd}T12:00:00.000Z`),
      clientTimeZone
    );
    if (!intent.needsDatePush || intent.targetDatesYmd.length === 0) return null;
    return intent.targetDatesYmd.join(", ");
  }, [input, todayYmd, clientTimeZone]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === sessionId),
    [sessions, sessionId]
  );

  const parseErrorText = (err: Error) => {
    try {
      const parsed = JSON.parse(err.message);
      if (parsed?.error) return String(parsed.error);
    } catch {
      // plain text error
    }
    if (err.message.toLowerCase().trim() === "network error") {
      return "Stream interrupted mid-turn (likely Groq 8K TPM limit after a tool call or dropped connection). Wait a few seconds and click Retry, or switch to Auto / Gemini in Model Routing.";
    }
    return err.message;
  };

  const isBusy = isLoading || revealingMessageId !== null;
  const activeQuote = GITA_QUOTES[quoteIndex] || GITA_QUOTES[0];
  const localGreeting = getLocalGreeting(nowDate ?? new Date(), clientTimeZone);
  const isIntroDrawing = introPhase === "drawing";
  const isIntroGliding = introPhase === "gliding";
  const hideStaticWelcomeCat = isIntroDrawing || isIntroGliding;

  const landClass = (revealClass: string) =>
    isIntroDrawing ? "meow-land-hold" : isIntroGliding ? revealClass : "";

  return (
    <div
      id="meow-workspace-shell"
      className="fixed inset-0 lg:static lg:h-dvh w-full flex overflow-hidden bg-[#F9FAFB] text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F8FAFC] transition-colors duration-200 font-sans"
    >
      {/* Persistent Meow Left Sidebar */}
      <div
        className={`flex shrink-0 h-full ${landClass("meow-land-sidebar")}`}
        style={isIntroGliding ? ({ "--land-delay": "90ms" } as LandingDelayStyle) : undefined}
      >
        <ChatSidebar
          sessions={sessions}
          currentSessionId={sessionId}
          isOpen={isSidebarOpen}
          allowMobileDrawer={isViewportReady}
          timeZone={clientTimeZone}
          onCloseMobile={() => setIsSidebarOpen(false)}
          onToggleDesktop={() => setIsSidebarOpen((v) => !v)}
          onSelectSession={handleSelectSession}
          onNewChat={handleNewChat}
          onDeleteSession={handleDeleteSession}
          onClearAllSessions={handleClearAllSessions}
        />
      </div>

      {/* Main Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col h-full">
        {/* Clean Compact Workspace Header */}
        <header
          className={`h-14 px-4 sm:px-5 flex items-center justify-between gap-4 border-b border-[#E2E8F0] dark:border-[#1E293B] bg-[#F9FAFB]/90 dark:bg-[#0B1120]/90 backdrop-blur-sm shrink-0 z-20 ${landClass(
            "meow-land-chrome"
          )}`}
          style={isIntroGliding ? ({ "--land-delay": "70ms" } as LandingDelayStyle) : undefined}
        >
          {/* Left: Sidebar toggle + Meow wordmark (when collapsed) + active session breadcrumb */}
          <div className="flex items-center gap-2.5 min-w-0">
            {(!isSidebarOpen || !isViewportReady) && (
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                title="Show sidebar"
                aria-label="Show sidebar"
                className={`p-2 -ml-1 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors duration-150 shrink-0 ${
                  isSidebarOpen ? "lg:hidden" : ""
                }`}
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}

            {(!isSidebarOpen || !isViewportReady) && (
              <button
                type="button"
                onClick={handleNewChat}
                className={`flex items-center gap-2 shrink-0 pr-1 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C67D2E]/50 ${
                  isSidebarOpen ? "lg:hidden" : ""
                }`}
              >
                <MeowBrandMark className="w-5 h-5 text-[#0F172A] dark:text-[#F8FAFC]" />
                <span className="font-display text-[15px] font-semibold tracking-tight whitespace-nowrap">
                  Meow
                </span>
              </button>
            )}

            {activeSession && (
              <div className="hidden sm:flex items-center gap-2 min-w-0 text-sm">
                {!isSidebarOpen && (
                  <span className="text-[#CBD5E1] dark:text-[#334155]" aria-hidden="true">
                    /
                  </span>
                )}
                <span className="font-medium text-[#334155] dark:text-[#CBD5E1] truncate max-w-[200px] sm:max-w-[340px]">
                  {activeSession.title}
                </span>
              </div>
            )}
          </div>

          {/* Right: Local TZ Clock + Model Routing + Delete Chat + Theme Toggle */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div
              title={`Local timezone: ${clientTimeZone}`}
              className="hidden md:flex items-center gap-1.5 pr-2 text-xs font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8] whitespace-nowrap shrink-0"
            >
              <span>{systemClock || "--:--:--"}</span>
              <span aria-hidden="true" className="text-[#CBD5E1] dark:text-[#334155]">
                ·
              </span>
              <span className="max-w-[165px] truncate">{shortZone}</span>
            </div>

            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              title="Configure API Keys & Model Routing"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C] shrink-0" />
              <span className="max-w-[120px] truncate sm:max-w-none">{providerLabel}</span>
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => void handleDeleteSession(sessionId)}
                className="p-2 rounded-lg text-[#64748B] hover:text-[#DC2626] hover:bg-[#DC2626]/10 dark:text-[#94A3B8] dark:hover:text-[#FCA5A5] dark:hover:bg-[#DC2626]/15 transition-colors duration-150 shrink-0"
                title="Delete current chat"
                aria-label="Delete current chat"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              aria-label={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/60 dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B] transition-colors duration-150 shrink-0"
            >
              {theme === "light" ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Scrollable Chat Viewport */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <main
            ref={mainScrollRef}
            onScroll={updateLayoutMetrics}
            onWheel={cancelProgrammaticScroll}
            onTouchStart={cancelProgrammaticScroll}
            style={{ overflowAnchor: "none" }}
            className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain meow-scroll w-full"
          >
            {loadingSession ? (
              <div className="max-w-[760px] mx-auto px-5 py-12 space-y-6">
                <div className="h-10 w-2/3 ml-auto rounded-2xl bg-[#E2E8F0]/60 dark:bg-[#1E293B]/60" />
                <div className="space-y-2.5">
                  <div className="h-4 w-1/4 rounded bg-[#E2E8F0]/60 dark:bg-[#1E293B]/60" />
                  <div className="h-4 w-full rounded bg-[#E2E8F0]/50 dark:bg-[#1E293B]/50" />
                  <div className="h-4 w-5/6 rounded bg-[#E2E8F0]/50 dark:bg-[#1E293B]/50" />
                </div>
              </div>
            ) : messages.length === 0 ? (
              /* Serene Meow Welcome Screen + Quiet Gita Quote */
              <div className="min-h-full flex flex-col items-center justify-center px-5 py-10">
                <div
                  className={`w-full max-w-[680px] flex flex-col items-center text-center ${
                    introPlayedOnMount ? "" : "animate-meow-fade-up"
                  }`}
                >
                  <div
                    ref={welcomeCatRef}
                    className={`w-[88px] h-[88px] mb-4 flex items-center justify-center ${
                      hideStaticWelcomeCat ? "opacity-0" : "opacity-100"
                    }`}
                  >
                    <CalmCatWelcomeMark className="w-[88px] h-[88px]" />
                  </div>

                  <h1
                    suppressHydrationWarning
                    className={`font-display text-2xl sm:text-[30px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC] ${landClass(
                      "meow-land-up"
                    )}`}
                    style={
                      isIntroGliding ? ({ "--land-delay": "100ms" } as LandingDelayStyle) : undefined
                    }
                  >
                    {localGreeting}.
                  </h1>

                  <p
                    className={`mt-2 max-w-md text-[15px] leading-relaxed text-[#475569] dark:text-[#94A3B8] ${landClass(
                      "meow-land-up"
                    )}`}
                    style={
                      isIntroGliding ? ({ "--land-delay": "160ms" } as LandingDelayStyle) : undefined
                    }
                  >
                    Ask anything on the live web, or ask Meow to recall and verify what you
                    looked up on any past date.
                  </p>

                  {/* Quiet unboxed local date context line */}
                  <div
                    className={`mt-4 flex items-center justify-center gap-2 text-xs font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8] ${landClass(
                      "meow-land-up"
                    )}`}
                    style={
                      isIntroGliding ? ({ "--land-delay": "210ms" } as LandingDelayStyle) : undefined
                    }
                  >
                    <span>
                      {nowDate
                        ? new Intl.DateTimeFormat("en-US", {
                            timeZone: clientTimeZone,
                            weekday: "short",
                            month: "short",
                            day: "numeric",
                          }).format(nowDate)
                        : "Today"}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{shortZone}</span>
                  </div>

                  {/* Calm Bhagavad Gita Quote */}
                  <div
                    className={`mt-8 w-full max-w-md px-6 py-5 rounded-2xl border border-[#E2E8F0] dark:border-[#1E293B] bg-[#FFFFFF] dark:bg-[#111827] shadow-[0_2px_10px_rgba(15,23,42,0.03)] dark:shadow-[0_4px_16px_rgba(0,0,0,0.22)] space-y-2.5 ${landClass(
                      "meow-land-up"
                    )}`}
                    style={
                      isIntroGliding ? ({ "--land-delay": "260ms" } as LandingDelayStyle) : undefined
                    }
                  >
                    <Quote className="w-4 h-4 text-[#C67D2E] dark:text-[#E5A95C] mx-auto opacity-85" />
                    <p className="text-[14.5px] text-[#334155] dark:text-[#E2E8F0] font-medium leading-relaxed italic">
                      &ldquo;{activeQuote.text}&rdquo;
                    </p>
                    <div className="text-[11px] font-mono tracking-wide text-[#C67D2E] dark:text-[#E5A95C]">
                      — {activeQuote.verse}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Active Conversation Stream */
              <div ref={innerContentRef} className="max-w-[760px] mx-auto px-4 sm:px-6 pt-7 pb-10 space-y-7">
                {(() => {
                  let lastUserIdx = -1;
                  for (let i = messages.length - 1; i >= 0; i--) {
                    if (messages[i].role === "user") {
                      lastUserIdx = i;
                      break;
                    }
                  }
                  return messages.map((message, idx) => {
                    const nextMsg = messages[idx + 1];
                    const showStandaloneStopped =
                      message.role === "user" &&
                      Boolean(stoppedAfterUserIds[message.id]) &&
                      (!nextMsg || nextMsg.role !== "assistant");

                    return (
                      <React.Fragment key={message.id}>
                        <MessageBubble
                          message={message}
                          isActiveStream={isLoading && idx === messages.length - 1}
                          latencySec={messageLatencies[message.id]}
                          completedAt={messageCompletedAt[message.id]}
                          isCopied={copiedId === message.id}
                          isStopped={Boolean(stoppedAssistantIds[message.id])}
                          onCopy={handleCopy}
                          onRevealChange={handleRevealChange}
                          turnRef={idx === lastUserIdx ? lastUserTurnRef : undefined}
                        />
                        {showStandaloneStopped && (
                          <article className="flex items-start gap-2.5 sm:gap-3.5 animate-meow-fade-up">
                            <CatEarAvatar className="mt-0.5" />
                            <div className="flex-1 min-w-0 pt-1">
                              <StoppedResponseNotice withDivider={false} />
                            </div>
                          </article>
                        )}
                      </React.Fragment>
                    );
                  });
                })()}

                {/* Error Banner */}
                {error && (
                  <div className="p-4 rounded-2xl border border-[#FECACA] dark:border-[#7F1D1D]/60 bg-[#FEF2F2] dark:bg-[#450A0A]/35 text-xs text-[#B91C1C] dark:text-[#FCA5A5] space-y-3 animate-meow-fade-up">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="font-semibold text-[#991B1B] dark:text-[#FEE2E2]">
                          Request Failed
                        </div>
                        <div className="leading-relaxed break-words">
                          {parseErrorText(error)}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-6">
                      <button
                        type="button"
                        onClick={() => setIsSettingsOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFFFFF] dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#334155] text-[#0F172A] dark:text-[#F8FAFC] hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] text-[11px] font-medium transition-colors"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        <span>Configure API Keys / Switch Model</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleTimedRetry}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-[#FFFFFF] text-[11px] font-medium transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Retry</span>
                      </button>
                    </div>
                  </div>
                )}

                {isBusy && (
                  <LiveGenerationBar
                    startTimeMs={generationStartMs}
                    onStop={handleStopGeneration}
                  />
                )}

                <div ref={bottomSentinelRef} className="h-px" />
              </div>
            )}

            {spacerPx > 0 && (
              <div
                style={{ height: `${spacerPx}px` }}
                className="pointer-events-none"
                aria-hidden="true"
              />
            )}
          </main>

          {showScrollDown && (
            <button
              type="button"
              onClick={() => scrollToContentBottom("smooth")}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full border border-[#E2E8F0] dark:border-[#1E293B] bg-[#FFFFFF]/95 dark:bg-[#111827]/95 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B] text-[#0F172A] dark:text-[#F8FAFC] text-xs font-medium shadow-md backdrop-blur-sm flex items-center gap-1.5 transition-all duration-150"
              title="Scroll to latest lines"
            >
              <ArrowDown className="w-3.5 h-3.5 text-[#C67D2E] dark:text-[#E5A95C]" />
              <span>Scroll to bottom</span>
            </button>
          )}
        </div>

        {/* Anchored Soft Meow Composer */}
        <footer
          className={`px-4 sm:px-6 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-2 bg-gradient-to-t from-[#F9FAFB] via-[#F9FAFB] to-transparent dark:from-[#0B1120] dark:via-[#0B1120] dark:to-transparent shrink-0 ${landClass(
            "meow-land-composer"
          )}`}
          style={isIntroGliding ? ({ "--land-delay": "120ms" } as LandingDelayStyle) : undefined}
        >
          <div className="max-w-[760px] mx-auto space-y-1.5">
            <form
              ref={formRef}
              onSubmit={handleTimedSubmit}
              className="rounded-2xl bg-[#FFFFFF] dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1E293B] shadow-[0_2px_12px_rgba(15,23,42,0.04)] dark:shadow-[0_4px_16px_rgba(0,0,0,0.28)] focus-within:border-[#C67D2E]/70 dark:focus-within:border-[#E5A95C]/70 focus-within:ring-2 focus-within:ring-[#C67D2E]/15 dark:focus-within:ring-[#E5A95C]/15 transition-all duration-150"
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={handleInputChange}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (!isBusy && input.trim()) {
                      formRef.current?.requestSubmit();
                    }
                  }
                }}
                placeholder="Ask Meow anything on the web or check a past date…"
                aria-label="Message Meow"
                className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-base sm:text-[15px] leading-relaxed text-[#0F172A] dark:text-[#F8FAFC] placeholder:text-[#94A3B8] focus:outline-none max-h-[168px] meow-scroll"
              />

              <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-3">
                {/* Quiet contextual temporal hint */}
                <div className="min-w-0 flex items-center gap-2 text-[11px] text-[#64748B] dark:text-[#94A3B8] truncate pl-1">
                  {composerDateHint ? (
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-[#C67D2E] dark:text-[#E5A95C]">
                      <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Date resolved · {composerDateHint}</span>
                    </span>
                  ) : (
                    <span className="hidden sm:inline truncate">
                      Enter to send · Shift+Enter for new line
                    </span>
                  )}
                </div>

                {/* Send or Stop CTA */}
                <div className="shrink-0">
                  {isBusy ? (
                    <button
                      type="button"
                      onClick={handleStopGeneration}
                      aria-label="Stop generating"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-[#0F172A] text-[#FFFFFF] hover:bg-[#1E293B] dark:bg-[#F8FAFC] dark:text-[#0F172A] dark:hover:bg-[#E2E8F0] transition-colors duration-150 whitespace-nowrap"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!input.trim()}
                      aria-label="Send message"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#C67D2E] text-[#FFFFFF] hover:bg-[#AE6B24] dark:bg-[#E5A95C] dark:text-[#0B1120] dark:hover:bg-[#EEBC79] disabled:opacity-35 disabled:cursor-not-allowed transition-all duration-150 active:scale-95"
                    >
                      <PawPrintIcon className="w-[23px] h-[23px]" />
                    </button>
                  )}
                </div>
              </div>
            </form>

            <div className="flex items-center justify-between text-[11px] font-mono text-[#94A3B8] px-1">
              <span className="truncate">Session · {sessionId.slice(0, 8)}</span>
              <span className="truncate hidden sm:inline">
                webSearch · searchMemory (45d bounded)
              </span>
            </div>
          </div>
        </footer>
      </div>

      {/* Model Routing & API Keys Modal */}
      <ApiSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        onSave={handleSaveSettings}
        currentSettings={settings}
        serverConfig={serverConfig}
      />

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-4 right-4 sm:left-auto sm:right-5 z-50 px-3.5 py-2 rounded-xl bg-[#0F172A] text-[#F8FAFC] dark:bg-[#F8FAFC] dark:text-[#0F172A] text-xs font-medium text-center sm:text-left shadow-lg animate-meow-fade-up"
        >
          {toast}
        </div>
      )}

      {/* Session-Gated Line-Art Cat Opening Sequence */}
      {introPhase !== "done" && (
        <MeowIntroSplash
          phase={introPhase}
          targetRef={welcomeCatRef}
          onSkip={handleSkipIntro}
        />
      )}
    </div>
  );
}
