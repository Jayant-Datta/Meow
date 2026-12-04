import { NextResponse } from "next/server";
import { getMessagesBySession, deleteSession } from "@/lib/db";
import { resolveTenantFromRequest, withTenantCookie } from "@/lib/tenant";

/**
 * GET /api/sessions/[id]
 * Fetch chronological message history scoped to the caller's anonymous workspace cookie.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const tenant = resolveTenantFromRequest(req);
  try {
    const { id } = await params;
    const messages = getMessagesBySession(id, tenant.userId);
    return withTenantCookie(
      NextResponse.json({
        sessionId: id,
        messages,
      }),
      tenant
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return withTenantCookie(NextResponse.json({ error: message }, { status: 500 }), tenant);
  }
}

/**
 * DELETE /api/sessions/[id]
 * Delete session and its messages from SQLite (scoped to caller).
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const tenant = resolveTenantFromRequest(req);
  try {
    const { id } = await params;
    deleteSession(id, tenant.userId);
    return withTenantCookie(NextResponse.json({ success: true, deletedId: id }), tenant);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return withTenantCookie(NextResponse.json({ error: message }, { status: 500 }), tenant);
  }
}
