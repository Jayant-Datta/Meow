import { AiModelProvider } from "@/lib/adapters/ai-model-provider";
import { SqliteMemoryStore } from "@/lib/adapters/sqlite-memory-store";
import { TavilySearchProvider } from "@/lib/adapters/tavily-search-provider";
import { ChatTurnInput, executeChatTurnStream } from "@/lib/agent/orchestrator";
import { systemClock } from "@/lib/temporal/clock";

export const maxDuration = 60;

const modelProvider = new AiModelProvider();

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ChatTurnInput;
    const clock = systemClock;
    const deps = {
      clock,
      memoryStore: new SqliteMemoryStore(clock),
      searchProvider: new TavilySearchProvider(clock),
      modelProvider,
    };

    return await executeChatTurnStream({
      input: body,
      abortSignal: req.signal,
      deps,
    });
  } catch (error: unknown) {
    const message = modelProvider.classifyError(error);
    console.error("Chat API Route Error:", message);
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
