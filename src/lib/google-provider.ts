import { createGoogleGenerativeAI } from "@ai-sdk/google";

// Verified working Google models on standard Gemini API (avoid hanging 3.8-flash / 3.5-flash)
const GOOGLE_FALLBACK_MODELS = ["gemini-3.1-flash-lite", "gemini-3-flash-preview"];
const INITIAL_HEADERS_TIMEOUT_MS = 5_000;

async function fetchWithHeaderTimeout(
  url: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Google API initial response timeout")),
    INITIAL_HEADERS_TIMEOUT_MS
  );

  const parentSignal = init?.signal;
  const onParentAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      controller.abort(parentSignal.reason);
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  try {
    const resp = await fetch(url, { ...init, signal: controller.signal });
    clearTimeout(timer);
    return resp;
  } catch (err) {
    clearTimeout(timer);
    if (parentSignal && !parentSignal.aborted) {
      parentSignal.removeEventListener("abort", onParentAbort);
    }
    throw err;
  }
}

/**
 * Creates a Google Generative AI provider configured for Gemini 3+ models.
 * - Uses `gemini-3.5-flash-lite` by default for fast tool/SSE latency.
 * - Preserves `thoughtSignature` metadata on functionCall parts across multi-step tools.
 * - Fails over fast (5s header timeout) on 429/503/404 or hanging upstream headers.
 */
export function createThoughtSignatureGoogleProvider(
  apiKey: string,
  primaryModelId = "gemini-3.5-flash-lite"
) {
  const signatureCache = new Map<string, string>();
  const keyOf = (fc: { name?: string; args?: unknown }) =>
    `${fc.name ?? ""}:${JSON.stringify(fc.args ?? {})}`;

  const customFetch: typeof fetch = async (url, init) => {
    if (init && typeof init.body === "string") {
      try {
        const parsed = JSON.parse(init.body);
        if (Array.isArray(parsed.contents)) {
          for (const contentItem of parsed.contents) {
            if (Array.isArray(contentItem?.parts)) {
              for (const part of contentItem.parts) {
                if (part?.functionCall && !part.thoughtSignature) {
                  part.thoughtSignature =
                    signatureCache.get(keyOf(part.functionCall)) ||
                    "skip_thought_signature_validator";
                }
              }
            }
          }
          init = { ...init, body: JSON.stringify(parsed) };
        }
      } catch {
        // Non-JSON body; forward unchanged
      }
    }

    const urlStr = typeof url === "string" ? url : url.toString();
    let resp: Response | null = null;
    let primaryError: unknown = null;

    try {
      resp = await fetchWithHeaderTimeout(url, init);
    } catch (err) {
      primaryError = err;
    }

    const needsFailover =
      !resp ||
      resp.status === 429 ||
      resp.status === 503 ||
      resp.status === 404;

    if (needsFailover && urlStr.includes(`/models/${primaryModelId}:`)) {
      console.warn(
        `[Google Provider] Primary '${primaryModelId}' failed (${resp ? `HTTP ${resp.status}` : primaryError instanceof Error ? primaryError.message : "error"}); failing over.`
      );
      for (const fallbackModel of GOOGLE_FALLBACK_MODELS) {
        if (fallbackModel === primaryModelId) continue;
        const fallbackUrl = urlStr.replace(
          `/models/${primaryModelId}:`,
          `/models/${fallbackModel}:`
        );
        try {
          const fallbackResp = await fetchWithHeaderTimeout(fallbackUrl, init);
          resp = fallbackResp;
          if (
            fallbackResp.ok ||
            (fallbackResp.status !== 429 &&
              fallbackResp.status !== 503 &&
              fallbackResp.status !== 404)
          ) {
            break;
          }
        } catch (err) {
          primaryError = err;
        }
      }
    }

    if (!resp) {
      throw primaryError instanceof Error
        ? primaryError
        : new Error("Google Generative AI request failed.");
    }

    if (!resp.body) return resp;

    let buffer = "";
    const decoder = new TextDecoder();
    const inspector = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            try {
              const payload = JSON.parse(line.slice(6));
              for (const candidate of payload?.candidates || []) {
                for (const part of candidate?.content?.parts || []) {
                  if (part?.functionCall && part?.thoughtSignature) {
                    signatureCache.set(keyOf(part.functionCall), part.thoughtSignature);
                  }
                }
              }
            } catch {
              // Ignore partial or non-JSON SSE lines
            }
          }
        }
        controller.enqueue(chunk);
      },
    });

    return new Response(resp.body.pipeThrough(inspector), {
      status: resp.status,
      statusText: resp.statusText,
      headers: resp.headers,
    });
  };

  return createGoogleGenerativeAI({ apiKey, fetch: customFetch });
}
