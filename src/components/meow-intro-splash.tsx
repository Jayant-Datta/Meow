"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

export type IntroPhase = "drawing" | "gliding" | "skipping" | "done";

interface MeowIntroSplashProps {
  phase: Exclude<IntroPhase, "done">;
  targetRef: React.RefObject<HTMLDivElement | null>;
  onSkip: () => void;
}

interface GlideVector {
  dx: number;
  dy: number;
  scale: number;
  hasTarget: boolean;
}

type CssVarStyle = React.CSSProperties & {
  "--draw-delay"?: string;
  "--draw-dur"?: string;
  "--fill-delay"?: string;
  "--eye-delay"?: string;
};

/**
 * Full-viewport calm ink-sketch intro for Meow.
 * Phase 1 ("drawing"): Choreographed vector ink strokes sketch the sitting cat & wordmark.
 * Phase 2 ("gliding"): Measures the welcome screen's CalmCatWelcomeMark rect and glides
 * directly into its exact coordinates & scale while the veil lifts to reveal the workspace.
 */
export function MeowIntroSplash({ phase, targetRef, onSkip }: MeowIntroSplashProps) {
  const emblemRef = useRef<HTMLDivElement>(null);
  const [glide, setGlide] = useState<GlideVector | null>(null);

  useLayoutEffect(() => {
    if (phase !== "gliding") return;

    const emblemEl = emblemRef.current;
    const targetEl = targetRef.current;

    if (emblemEl && targetEl) {
      const emblemRect = emblemEl.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();

      if (targetRect.width > 0 && targetRect.height > 0 && emblemRect.width > 0) {
        const emblemCx = emblemRect.left + emblemRect.width / 2;
        const emblemCy = emblemRect.top + emblemRect.height / 2;
        const targetCx = targetRect.left + targetRect.width / 2;
        const targetCy = targetRect.top + targetRect.height / 2;

        setGlide({
          dx: targetCx - emblemCx,
          dy: targetCy - emblemCy,
          scale: targetRect.width / emblemRect.width,
          hasTarget: true,
        });
        return;
      }
    }

    // Fallback when deep-linking straight into an existing conversation (no welcome cat on screen)
    setGlide({
      dx: 0,
      dy: -24,
      scale: 0.86,
      hasTarget: false,
    });
  }, [phase, targetRef]);

  useEffect(() => {
    if (phase !== "drawing") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSkip();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [phase, onSkip]);

  const isGliding = phase === "gliding";
  const isSkipping = phase === "skipping";

  const emblemStyle: React.CSSProperties =
    isGliding && glide
      ? {
          transform: `translate3d(${glide.dx}px, ${glide.dy}px, 0) scale(${glide.scale})`,
          opacity: glide.hasTarget ? 1 : 0,
          transition: glide.hasTarget
            ? "transform 820ms cubic-bezier(0.22, 1, 0.36, 1)"
            : "transform 580ms cubic-bezier(0.22, 1, 0.36, 1), opacity 480ms cubic-bezier(0.22, 1, 0.36, 1)",
          willChange: "transform, opacity",
        }
      : {
          transform: "translate3d(0, 0, 0) scale(1)",
          opacity: 1,
          willChange: "transform, opacity",
        };

  return (
    <div
      role="presentation"
      aria-hidden="true"
      onClick={phase === "drawing" ? onSkip : undefined}
      className={`fixed inset-0 z-[70] flex flex-col items-center justify-center select-none ${
        phase === "drawing" ? "cursor-pointer" : "pointer-events-none"
      } transition-opacity duration-200 ease-out ${isSkipping ? "opacity-0" : "opacity-100"}`}
    >
      {/* Theme-matched veil backdrop that dissolves smoothly while the cat glides into place */}
      <div
        className={`absolute inset-0 bg-[#F9FAFB] dark:bg-[#0B1120] transition-opacity duration-[680ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isGliding ? "opacity-0 delay-[60ms]" : "opacity-100"
        }`}
      />

      {/* Quiet warm honey-amber radial atmosphere behind the sketch */}
      <div
        className={`pointer-events-none absolute w-[280px] h-[280px] sm:w-[380px] sm:h-[380px] rounded-full transition-opacity duration-300 ease-out ${
          isGliding ? "opacity-0" : "opacity-100"
        }`}
      >
        <div
          className="w-full h-full rounded-full meow-aura-in dark:hidden"
          style={{
            background:
              "radial-gradient(circle, rgba(198,125,46,0.085) 0%, rgba(198,125,46,0.02) 45%, rgba(198,125,46,0) 72%)",
          }}
        />
        <div
          className="hidden dark:block w-full h-full rounded-full meow-aura-in"
          style={{
            background:
              "radial-gradient(circle, rgba(229,169,92,0.11) 0%, rgba(229,169,92,0.025) 45%, rgba(229,169,92,0) 72%)",
          }}
        />
      </div>

      {/* Centered stage: Drawn sitting cat + Meow display wordmark */}
      <div className="relative z-10 flex flex-col items-center">
        <div
          ref={emblemRef}
          style={emblemStyle}
          className="w-[136px] h-[136px] sm:w-[156px] sm:h-[156px] flex items-center justify-center"
        >
          <svg
            viewBox="0 0 88 88"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full"
          >
            {/* Floor horizon line */}
            <path
              pathLength={1}
              d="M22 74H66"
              className="stroke-[#CBD5E1] dark:stroke-[#334155] meow-stroke-draw"
              style={{ "--draw-delay": "0ms", "--draw-dur": "380ms" } as CssVarStyle}
              strokeWidth="1.25"
              strokeLinecap="round"
            />

            {/* Curled tail resting calmly to the right */}
            <path
              pathLength={1}
              d="M55.5 73.5C63.5 73.5 68.5 69.2 68.5 63.2C68.5 58.6 64.8 55.8 61.2 57.6C59.2 58.6 58.8 61.1 60.5 62.4"
              className="stroke-[#475569] dark:stroke-[#94A3B8] meow-stroke-draw"
              style={{ "--draw-delay": "220ms", "--draw-dur": "540ms" } as CssVarStyle}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Sitting body silhouette */}
            <path
              pathLength={1}
              d="M31.5 47.5C28.5 53.5 27.5 62.5 29 73.5H56C57.5 62.5 56.5 53.5 53.5 47.5"
              className="stroke-[#0F172A] dark:stroke-[#F1F5F9] meow-stroke-draw"
              style={{ "--draw-delay": "90ms", "--draw-dur": "580ms" } as CssVarStyle}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Front paws tucked neatly */}
            <path
              pathLength={1}
              d="M38.5 63V73.5"
              className="stroke-[#94A3B8] dark:stroke-[#475569] meow-stroke-draw"
              style={{ "--draw-delay": "420ms", "--draw-dur": "280ms" } as CssVarStyle}
              strokeWidth="1.4"
              strokeLinecap="round"
            />
            <path
              pathLength={1}
              d="M46.5 63V73.5"
              className="stroke-[#94A3B8] dark:stroke-[#475569] meow-stroke-draw"
              style={{ "--draw-delay": "480ms", "--draw-dur": "280ms" } as CssVarStyle}
              strokeWidth="1.4"
              strokeLinecap="round"
            />

            {/* Head surface fill fades softly in once the ink contour closes */}
            <path
              d="M26.5 34.5L29.2 20.5C29.6 18.8 31.7 18.2 32.9 19.5L39 26C40.4 25.6 42 25.4 43.5 25.4C45 25.4 46.6 25.6 48 26L54.1 19.5C55.3 18.2 57.4 18.8 57.8 20.5L60.5 34.5C61.3 36.9 61.6 39.2 61.2 41.4C60.1 47.6 52.6 51.8 43.5 51.8C34.4 51.8 26.9 47.6 25.8 41.4C25.4 39.2 25.7 36.9 26.5 34.5Z"
              className="fill-[#FFFFFF] dark:fill-[#111827] meow-fill-in"
              style={{ "--fill-delay": "640ms" } as CssVarStyle}
            />

            {/* Head outline with geometric pointed ears */}
            <path
              pathLength={1}
              d="M26.5 34.5L29.2 20.5C29.6 18.8 31.7 18.2 32.9 19.5L39 26C40.4 25.6 42 25.4 43.5 25.4C45 25.4 46.6 25.6 48 26L54.1 19.5C55.3 18.2 57.4 18.8 57.8 20.5L60.5 34.5C61.3 36.9 61.6 39.2 61.2 41.4C60.1 47.6 52.6 51.8 43.5 51.8C34.4 51.8 26.9 47.6 25.8 41.4C25.4 39.2 25.7 36.9 26.5 34.5Z"
              className="stroke-[#0F172A] dark:stroke-[#F1F5F9] meow-stroke-draw"
              style={{ "--draw-delay": "180ms", "--draw-dur": "650ms" } as CssVarStyle}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Warm honey-amber inner ears */}
            <path
              pathLength={1}
              d="M31.5 26.8L32.8 23.2L35.4 26.2"
              className="stroke-[#C67D2E] dark:stroke-[#E5A95C] meow-stroke-draw"
              style={{ "--draw-delay": "600ms", "--draw-dur": "320ms" } as CssVarStyle}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              pathLength={1}
              d="M55.5 26.8L54.2 23.2L51.6 26.2"
              className="stroke-[#C67D2E] dark:stroke-[#E5A95C] meow-stroke-draw"
              style={{ "--draw-delay": "650ms", "--draw-dur": "320ms" } as CssVarStyle}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Calm eyes gently opening with tiny catchlights */}
            <g className="meow-eye-in" style={{ "--eye-delay": "740ms" } as CssVarStyle}>
              <circle cx="36.8" cy="37.2" r="2" className="fill-[#0F172A] dark:fill-[#F8FAFC]" />
              <circle cx="50.2" cy="37.2" r="2" className="fill-[#0F172A] dark:fill-[#F8FAFC]" />
              <circle cx="37.4" cy="36.5" r="0.55" className="fill-[#FFFFFF] dark:fill-[#0B1120]" />
              <circle cx="50.8" cy="36.5" r="0.55" className="fill-[#FFFFFF] dark:fill-[#0B1120]" />
            </g>

            {/* Tiny amber nose & soft w-smile */}
            <path
              pathLength={1}
              d="M42.3 41.2L43.5 42.3L44.7 41.2"
              className="stroke-[#C67D2E] dark:stroke-[#E5A95C] meow-stroke-draw"
              style={{ "--draw-delay": "700ms", "--draw-dur": "240ms" } as CssVarStyle}
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              pathLength={1}
              d="M40.3 44.1C41.2 45 42.6 44.8 43.5 43.7C44.4 44.8 45.8 45 46.7 44.1"
              className="stroke-[#475569] dark:stroke-[#94A3B8] meow-stroke-draw"
              style={{ "--draw-delay": "770ms", "--draw-dur": "280ms" } as CssVarStyle}
              strokeWidth="1.35"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Symmetrical minimalist whiskers fanning outward */}
            <path
              pathLength={1}
              d="M26.5 39L21 38.2"
              className="stroke-[#94A3B8] dark:stroke-[#475569] meow-stroke-draw"
              style={{ "--draw-delay": "820ms", "--draw-dur": "250ms" } as CssVarStyle}
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            <path
              pathLength={1}
              d="M26.2 41.8L20 42.2"
              className="stroke-[#94A3B8] dark:stroke-[#475569] meow-stroke-draw"
              style={{ "--draw-delay": "880ms", "--draw-dur": "250ms" } as CssVarStyle}
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            <path
              pathLength={1}
              d="M61.5 39L67 38.2"
              className="stroke-[#94A3B8] dark:stroke-[#475569] meow-stroke-draw"
              style={{ "--draw-delay": "820ms", "--draw-dur": "250ms" } as CssVarStyle}
              strokeWidth="1.25"
              strokeLinecap="round"
            />
            <path
              pathLength={1}
              d="M61.8 41.8L68 42.2"
              className="stroke-[#94A3B8] dark:stroke-[#475569] meow-stroke-draw"
              style={{ "--draw-delay": "880ms", "--draw-dur": "250ms" } as CssVarStyle}
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </svg>
        </div>

        {/* Display wordmark & subtle honey-amber hairline — recedes cleanly as the cat glides */}
        <div
          className={`mt-3 flex flex-col items-center transition-all duration-[340ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isGliding ? "opacity-0 -translate-y-1.5" : "opacity-100 translate-y-0"
          }`}
        >
          <span className="font-display text-[28px] sm:text-[32px] font-semibold leading-none text-[#0F172A] dark:text-[#F8FAFC] meow-wordmark-in">
            Meow
          </span>
          <span
            aria-hidden="true"
            className="mt-2.5 block h-[1.5px] w-10 sm:w-12 rounded-full bg-[#C67D2E] dark:bg-[#E5A95C] meow-rule-in"
          />
        </div>
      </div>
    </div>
  );
}

