import { v4 as uuidv4 } from "uuid";

export const ANON_USER_COOKIE = "meow_uid";
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COOKIE_MAX_AGE_SEC = 365 * 24 * 60 * 60; // 1 year

export interface TenantResolution {
  userId: string;
  isNewCookie: boolean;
  setCookieHeader?: string;
}

function parseCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

/**
 * Resolves a silent per-browser anonymous user ID (`meow_uid` HttpOnly cookie)
 * so multiple evaluators sharing one hosted deployment never share memory or chats,
 * while requiring zero login screens.
 */
export function resolveTenantFromRequest(req: Request): TenantResolution {
  const existing = parseCookieValue(req.headers.get("cookie"), ANON_USER_COOKIE);
  if (existing && UUID_V4_RE.test(existing)) {
    return {
      userId: existing.toLowerCase(),
      isNewCookie: false,
    };
  }

  const freshId = uuidv4();
  const isHttps =
    req.url.startsWith("https://") ||
    req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  const attrs = [
    `${ANON_USER_COOKIE}=${freshId}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${COOKIE_MAX_AGE_SEC}`,
    ...(isHttps ? ["Secure"] : []),
  ];

  return {
    userId: freshId,
    isNewCookie: true,
    setCookieHeader: attrs.join("; "),
  };
}

export function withTenantCookie(resp: Response, tenant: TenantResolution): Response {
  if (tenant.isNewCookie && tenant.setCookieHeader) {
    resp.headers.append("Set-Cookie", tenant.setCookieHeader);
  }
  return resp;
}

