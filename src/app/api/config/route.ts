import { NextResponse } from "next/server";
import { isValidKey } from "@/lib/temporal";

/**
 * GET /api/config
 * Reports which server-side providers are configured via .env (without exposing secret values).
 */
export async function GET() {
  const groq = isValidKey(process.env.GROQ_API_KEY);
  const google =
    isValidKey(process.env.GOOGLE_GENERATIVE_AI_API_KEY) ||
    isValidKey(process.env.GEMINI_API_KEY);
  const openai = isValidKey(process.env.OPENAI_API_KEY);
  const anthropic = isValidKey(process.env.ANTHROPIC_API_KEY);
  const tavily = isValidKey(process.env.TAVILY_API_KEY);

  const activeAutoProvider = groq
    ? "groq"
    : google
    ? "google"
    : openai
    ? "openai"
    : anthropic
    ? "anthropic"
    : null;

  return NextResponse.json({
    providers: { groq, google, openai, anthropic },
    tavily,
    activeAutoProvider,
  });
}
