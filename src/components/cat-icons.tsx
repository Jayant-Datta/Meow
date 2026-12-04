"use client";

import React from "react";

interface IconProps {
  className?: string;
}

/**
 * Minimal geometric cat-ear brand mark for the Meow wordmark and sidebar header.
 */
export const MeowBrandMark: React.FC<IconProps> = ({ className = "w-6 h-6" }) => (
  <svg
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Cat head outline with subtle pointed ears */}
    <path
      d="M5.5 11.2L7 5.2C7.2 4.5 8.1 4.3 8.6 4.8L11.8 8.1C12.5 7.9 13.2 7.8 14 7.8C14.8 7.8 15.5 7.9 16.2 8.1L19.4 4.8C19.9 4.3 20.8 4.5 21 5.2L22.5 11.2C23.1 12.6 23.4 14.1 23.4 15.6C23.4 20.1 19.3 23.2 14 23.2C8.7 23.2 4.6 20.1 4.6 15.6C4.6 14.1 4.9 12.6 5.5 11.2Z"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Warm amber inner-ear micro-accents */}
    <path
      d="M8.5 8.2L9.2 6.8L10.4 8.1"
      className="stroke-[#C67D2E] dark:stroke-[#E5A95C]"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M19.5 8.2L18.8 6.8L17.6 8.1"
      className="stroke-[#C67D2E] dark:stroke-[#E5A95C]"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Calm eyes */}
    <circle cx="10.8" cy="14.9" r="1.05" fill="currentColor" />
    <circle cx="17.2" cy="14.9" r="1.05" fill="currentColor" />
    {/* Soft nose / mouth curve */}
    <path
      d="M13.2 17.5C13.6 18 14.4 18 14.8 17.5"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Serene minimalist line-art sitting cat welcome mark with gentle occasional blink.
 */
export const CalmCatWelcomeMark: React.FC<IconProps> = ({ className = "w-20 h-20" }) => (
  <svg
    viewBox="0 0 88 88"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    role="img"
    aria-label="Meow cat mark"
  >
    {/* Soft subtle floor horizon line */}
    <path
      d="M22 74H66"
      className="stroke-[#CBD5E1] dark:stroke-[#334155]"
      strokeWidth="1.25"
      strokeLinecap="round"
    />

    {/* Curled tail resting calmly to the right */}
    <path
      d="M55.5 73.5C63.5 73.5 68.5 69.2 68.5 63.2C68.5 58.6 64.8 55.8 61.2 57.6C59.2 58.6 58.8 61.1 60.5 62.4"
      className="stroke-[#475569] dark:stroke-[#94A3B8]"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Sitting body silhouette */}
    <path
      d="M31.5 47.5C28.5 53.5 27.5 62.5 29 73.5H56C57.5 62.5 56.5 53.5 53.5 47.5"
      className="stroke-[#0F172A] dark:stroke-[#F1F5F9]"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Front paws tucked neatly */}
    <path
      d="M38.5 63V73.5M46.5 63V73.5"
      className="stroke-[#94A3B8] dark:stroke-[#475569]"
      strokeWidth="1.4"
      strokeLinecap="round"
    />

    {/* Head with clean geometric cat ears */}
    <path
      d="M26.5 34.5L29.2 20.5C29.6 18.8 31.7 18.2 32.9 19.5L39 26C40.4 25.6 42 25.4 43.5 25.4C45 25.4 46.6 25.6 48 26L54.1 19.5C55.3 18.2 57.4 18.8 57.8 20.5L60.5 34.5C61.3 36.9 61.6 39.2 61.2 41.4C60.1 47.6 52.6 51.8 43.5 51.8C34.4 51.8 26.9 47.6 25.8 41.4C25.4 39.2 25.7 36.9 26.5 34.5Z"
      className="fill-[#FFFFFF] dark:fill-[#111827] stroke-[#0F172A] dark:stroke-[#F1F5F9]"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Warm honey-amber inner ears */}
    <path
      d="M31.5 26.8L32.8 23.2L35.4 26.2"
      className="stroke-[#C67D2E] dark:stroke-[#E5A95C]"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M55.5 26.8L54.2 23.2L51.6 26.2"
      className="stroke-[#C67D2E] dark:stroke-[#E5A95C]"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Calm blinking eyes */}
    <g className="animate-meow-blink">
      <circle cx="36.8" cy="37.2" r="2" className="fill-[#0F172A] dark:fill-[#F8FAFC]" />
      <circle cx="50.2" cy="37.2" r="2" className="fill-[#0F172A] dark:fill-[#F8FAFC]" />
      {/* Tiny eye catchlights */}
      <circle cx="37.4" cy="36.5" r="0.55" className="fill-[#FFFFFF] dark:fill-[#0B1120]" />
      <circle cx="50.8" cy="36.5" r="0.55" className="fill-[#FFFFFF] dark:fill-[#0B1120]" />
    </g>

    {/* Tiny nose & soft w-smile */}
    <path
      d="M42.3 41.2L43.5 42.3L44.7 41.2"
      className="stroke-[#C67D2E] dark:stroke-[#E5A95C]"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M40.3 44.1C41.2 45 42.6 44.8 43.5 43.7C44.4 44.8 45.8 45 46.7 44.1"
      className="stroke-[#475569] dark:stroke-[#94A3B8]"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    {/* Subtle minimalist whiskers */}
    <path
      d="M21 38.2L26.5 39M20 42.2L26.2 41.8M67 38.2L61.5 39M68 42.2L61.8 41.8"
      className="stroke-[#94A3B8] dark:stroke-[#475569]"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Compact assistant avatar with cat-ear geometry.
 */
export const CatEarAvatar: React.FC<{ active?: boolean; className?: string }> = ({
  active = false,
  className = "",
}) => (
  <div
    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border transition-colors duration-200 ${
      active
        ? "bg-[#C67D2E]/10 border-[#C67D2E]/35 text-[#C67D2E] dark:bg-[#E5A95C]/[0.12] dark:border-[#E5A95C]/35 dark:text-[#E5A95C]"
        : "bg-[#FFFFFF] border-[#E2E8F0] text-[#0F172A] dark:bg-[#111827] dark:border-[#1E293B] dark:text-[#F1F5F9]"
    } ${className}`}
  >
    <MeowBrandMark className="w-4 h-4" />
  </div>
);

/**
 * Subtle single-stroke paw print icon for memory traces and recall accents.
 */
export const PawPrintIcon: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Main pad */}
    <path
      d="M10 10.6C7.8 10.6 6.2 12.2 6.2 14.1C6.2 15.4 7.3 16.2 8.7 16.2C9.3 16.2 9.6 15.9 10 15.9C10.4 15.9 10.7 16.2 11.3 16.2C12.7 16.2 13.8 15.4 13.8 14.1C13.8 12.2 12.2 10.6 10 10.6Z"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Four delicate toe pads */}
    <circle cx="5.2" cy="9.2" r="1.25" stroke="currentColor" strokeWidth="1.35" />
    <circle cx="8.2" cy="6.6" r="1.25" stroke="currentColor" strokeWidth="1.35" />
    <circle cx="11.8" cy="6.6" r="1.25" stroke="currentColor" strokeWidth="1.35" />
    <circle cx="14.8" cy="9.2" r="1.25" stroke="currentColor" strokeWidth="1.35" />
  </svg>
);

/**
 * Quiet curled cat-tail indicator for active streaming without noisy bouncing dots.
 */
export const CatThinkingTail: React.FC<IconProps> = ({ className = "w-4 h-4" }) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`${className} animate-meow-tail`}
    aria-hidden="true"
  >
    <path
      d="M7 16.5C11.8 16.5 15 13.3 15 9.2C15 6.2 12.8 4.2 10.4 4.8C8.6 5.2 7.8 6.9 8.9 8.2"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
    />
  </svg>
);

