import { NextResponse } from "next/server";
import { getMessagesBySession, deleteSession } from "@/lib/db";

/**
 * GET /api/sessions/[id]
 * Fetch chronological message history for a specific session
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const messages = getMessagesBySession(id);
    return NextResponse.json({
      sessionId: id,
      messages,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * DELETE /api/sessions/[id]
 * Delete session and its messages from SQLite
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    deleteSession(id);
    return NextResponse.json({ success: true, deletedId: id });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
