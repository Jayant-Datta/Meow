import { NextResponse } from "next/server";
import {
  getAllSessions,
  createSession,
  deleteAllSessions,
  seedDemoTimeline,
} from "@/lib/db";
import { systemClock } from "@/lib/temporal/clock";
import { resolveTenantFromRequest, withTenantCookie } from "@/lib/tenant";

/**
 * GET /api/sessions
 * List all sessions scoped to the caller's anonymous workspace cookie.
 */
export async function GET(req: Request) {
  const tenant = resolveTenantFromRequest(req);
  try {
    const sessions = getAllSessions(tenant.userId);
    return withTenantCookie(NextResponse.json({ sessions }), tenant);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return withTenantCookie(NextResponse.json({ error: message }, { status: 500 }), tenant);
  }
}

/**
 * POST /api/sessions
 * Create a new search session or seed a per-tenant demo timeline.
 */
export async function POST(req: Request) {
  const tenant = resolveTenantFromRequest(req);
  try {
    const body = await req.json().catch(() => ({}));
    const { action, id } = body;

    if (action === "seed") {
      const result = seedDemoTimeline(systemClock, "UTC", tenant.userId);
      return withTenantCookie(
        NextResponse.json({
          success: true,
          message: "Temporal demo timeline successfully seeded.",
          sessionId: result.sessionId,
          count: result.count,
        }),
        tenant
      );
    }

    const newSession = createSession(id, undefined, undefined, systemClock, tenant.userId);
    return withTenantCookie(
      NextResponse.json({
        session: {
          ...newSession,
          messageCount: 0,
        },
      }),
      tenant
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return withTenantCookie(NextResponse.json({ error: message }, { status: 500 }), tenant);
  }
}

/**
 * DELETE /api/sessions
 * Clear all saved sessions, messages, snapshots, and extracted facts for the current user.
 */
export async function DELETE(req: Request) {
  const tenant = resolveTenantFromRequest(req);
  try {
    deleteAllSessions(tenant.userId);
    return withTenantCookie(NextResponse.json({ success: true }), tenant);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return withTenantCookie(NextResponse.json({ error: message }, { status: 500 }), tenant);
  }
}
