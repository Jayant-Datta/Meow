import { createGoogleGenerativeAI } from "@ai-sdk/google";

const GOOGLE_FALLBACK_MODELS = ["gemini-3.8-flash", "gemini-3-flash-preview"];

/**
 * Creates a Google Generative AI provider configured for Gemini 3+/4 models.
 * - Preserves `thoughtSignature` metadata on functionCall parts across multi-step tools.
 * - Automatically fails over from the primary model on transient 429/503 responses.
 */
export function createThoughtSignatureGoogleProvider(
  apiKey: string,
  primaryModelId = "gemini-3.1-flash-lite"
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

    let resp = await fetch(url, init);
    const urlStr = typeof url === "string" ? url : url.toString();

    // Fast model failover when primary Gemini model hits 429 or 503
    if ((resp.status === 429 || resp.status === 503) && urlStr.includes(`/models/${primaryModelId}:`)) {
      for (const fallbackModel of GOOGLE_FALLBACK_MODELS) {
        if (fallbackModel === primaryModelId) continue;
        const fallbackUrl = urlStr.replace(
          `/models/${primaryModelId}:`,
          `/models/${fallbackModel}:`
        );
        const fallbackResp = await fetch(fallbackUrl, init);
        if (fallbackResp.ok || (fallbackResp.status !== 429 && fallbackResp.status !== 503)) {
          resp = fallbackResp;
          break;
        }
        resp = fallbackResp;
      }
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
