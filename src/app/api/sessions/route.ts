import { NextResponse } from "next/server";
import {
  getAllSessions,
  createSession,
  deleteAllSessions,
  seedDemoTimeline,
} from "@/lib/db";

/**
 * GET /api/sessions
 * List all sessions with their message counts and creation dates
 */
export async function GET() {
  try {
    const sessions = getAllSessions();
    return NextResponse.json({ sessions });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/sessions
 * Create a new search session or trigger seed demo timeline
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const { action, id } = body;

    if (action === "seed") {
      const result = seedDemoTimeline();
      return NextResponse.json({
        success: true,
        message: "Temporal demo timeline successfully seeded.",
        sessionId: result.sessionId,
        count: result.count,
      });
    }

    const newSession = createSession(id);
    return NextResponse.json({
      session: {
        ...newSession,
        messageCount: 0,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * DELETE /api/sessions
 * Clear all saved sessions, messages, and extracted facts from SQLite
 */
export async function DELETE() {
  try {
    deleteAllSessions();
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
