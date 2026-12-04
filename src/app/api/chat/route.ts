import { AiModelProvider } from "@/lib/adapters/ai-model-provider";
import { SqliteMemoryStore } from "@/lib/adapters/sqlite-memory-store";
import { TavilySearchProvider } from "@/lib/adapters/tavily-search-provider";
import { ChatTurnInput, executeChatTurnStream } from "@/lib/agent/orchestrator";
import { checkRateLimit } from "@/lib/rate-limit";
import { isValidKey } from "@/lib/temporal/calendar";
import { systemClock } from "@/lib/temporal/clock";
import { resolveTenantFromRequest, withTenantCookie } from "@/lib/tenant";

export const maxDuration = 60;

const modelProvider = new AiModelProvider();

export async function POST(req: Request) {
  const tenant = resolveTenantFromRequest(req);

  try {
    const body = (await req.json()) as ChatTurnInput;

    // Rate-limit shared `.env` demo keys per anonymous browser user (BYOK users bypass)
    const usingOwnKey = isValidKey(body.groqApiKey) || isValidKey(body.googleApiKey);
    if (!usingOwnKey) {
      const rate = checkRateLimit(tenant.userId, { limit: 30, windowMs: 10 * 60 * 1000 });
      if (!rate.allowed) {
        return withTenantCookie(
          new Response(
            JSON.stringify({
              error: `Demo rate limit reached (30 messages per 10 min). Wait ~${rate.retryAfterSec}s or enter your own Gemini/Groq API key in Model Routing.`,
            }),
            {
              status: 429,
              headers: {
                "Content-Type": "application/json",
                "Retry-After": String(rate.retryAfterSec),
              },
            }
          ),
          tenant
        );
      }
    }

    const clock = systemClock;
    const deps = {
      clock,
      memoryStore: new SqliteMemoryStore(clock),
      searchProvider: new TavilySearchProvider(clock),
      modelProvider,
    };

    const resp = await executeChatTurnStream({
      input: {
        ...body,
        userId: tenant.userId,
      },
      abortSignal: req.signal,
      deps,
    });

    return withTenantCookie(resp, tenant);
  } catch (error: unknown) {
    const message = modelProvider.classifyError(error);
    console.error("Chat API Route Error:", message);
    return withTenantCookie(
      new Response(JSON.stringify({ error: message }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }),
      tenant
    );
  }
}
