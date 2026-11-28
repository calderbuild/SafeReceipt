/**
 * Shared server/CLI LLM helper for SafeReceipt wrapper scripts.
 *
 * When GEMINI_API_KEY is set, calls Paid Gemini via the OpenAI-compatible
 * endpoint first (default gemini-3.5-flash-lite, reasoning_effort="minimal",
 * max_tokens >= 4096) and falls back to DeepSeek if DEEPSEEK_API_KEY is also
 * set. When GEMINI_API_KEY is unset, preserves the existing DeepSeek behavior.
 *
 * API keys are read from process.env and never logged.
 */

export const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
export const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";

/**
 * Extracts an error summary from either `{ error: ... }` or Gemini's array
 * payload `[{ error: { code, message, status } }]`.
 */
export function extractApiError(payload) {
  const entry = Array.isArray(payload) ? payload[0] : payload;
  if (!entry || typeof entry !== "object") return null;
  const err = entry.error;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (err && typeof err === "object") {
    const parts = [err.status, err.message].filter((v) => typeof v === "string" && v.trim());
    if (parts.length > 0) return parts.join(": ");
  }
  return null;
}

export function resolveProviders(env = process.env) {
  const providers = [];
  const geminiKey = (env.GEMINI_API_KEY ?? "").trim();
  if (geminiKey) {
    const model = (env.GEMINI_MODEL ?? "").trim() || DEFAULT_GEMINI_MODEL;
    const isGemini4 = model.startsWith("gemini-4");
    providers.push({
      name: "gemini",
      url: GEMINI_URL,
      key: geminiKey,
      model,
      reasoningEffort: isGemini4 ? "low" : "minimal",
      minMaxTokens: isGemini4 ? 8192 : 4096,
    });
  }
  const deepseekKey = (env.DEEPSEEK_API_KEY ?? "").trim();
  if (deepseekKey) {
    const model = (env.DEEPSEEK_MODEL ?? "").trim() || DEFAULT_DEEPSEEK_MODEL;
    providers.push({
      name: "deepseek",
      url: DEEPSEEK_URL,
      key: deepseekKey,
      model,
      reasoningEffort: "low",
      minMaxTokens: 0,
    });
  }
  return providers;
}

export function resolvePrimaryModel(env = process.env) {
  const providers = resolveProviders(env);
  return providers[0]?.model ?? ((env.DEEPSEEK_MODEL ?? "").trim() || DEFAULT_DEEPSEEK_MODEL);
}

export function assertLlmConfigured(env = process.env) {
  if (resolveProviders(env).length === 0) {
    throw new Error("Neither GEMINI_API_KEY nor DEEPSEEK_API_KEY is set");
  }
}

async function callSingleProvider(provider, { system, user, maxTokens, temperature, timeoutMs }, fetchImpl) {
  const effectiveMaxTokens = Math.max(maxTokens, provider.minMaxTokens);
  try {
    const res = await fetchImpl(provider.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${provider.key}` },
      body: JSON.stringify({
        model: provider.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        reasoning_effort: provider.reasoningEffort,
        max_tokens: effectiveMaxTokens,
        temperature,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        model: provider.model,
        content: null,
        usage: null,
        finishReason: null,
        errorMessage: extractApiError(data) ?? `HTTP ${res.status}`,
      };
    }
    if (Array.isArray(data)) {
      return {
        ok: false,
        status: res.status,
        model: provider.model,
        content: null,
        usage: null,
        finishReason: null,
        errorMessage: extractApiError(data) ?? "Unexpected array payload from model API",
      };
    }
    const choice = data?.choices?.[0];
    const content = typeof choice?.message?.content === "string" ? choice.message.content : "";
    const finishReason = choice?.finish_reason ?? null;
    if (!content.trim()) {
      const reason = finishReason === "length"
        ? "Model output truncated before producing content (finish_reason=length)"
        : "Model returned an empty answer";
      return {
        ok: false,
        status: res.status,
        model: provider.model,
        content: null,
        usage: data?.usage ?? null,
        finishReason,
        errorMessage: reason,
      };
    }
    return {
      ok: true,
      status: res.status,
      model: provider.model,
      content,
      usage: data?.usage ?? null,
      finishReason,
      errorMessage: null,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      model: provider.model,
      content: null,
      usage: null,
      finishReason: null,
      errorMessage: err instanceof Error ? err.name : "Request failed",
    };
  }
}

export async function callLlm(
  { system, user, maxTokens = 4096, temperature = 0.2, timeoutMs = 120_000 },
  { env = process.env, fetchImpl = fetch } = {},
) {
  const providers = resolveProviders(env);
  if (providers.length === 0) {
    throw new Error("Neither GEMINI_API_KEY nor DEEPSEEK_API_KEY is set");
  }
  let lastResult = null;
  for (let i = 0; i < providers.length; i++) {
    const result = await callSingleProvider(
      providers[i],
      { system, user, maxTokens, temperature, timeoutMs },
      fetchImpl,
    );
    if (result.ok) return result;
    lastResult = result;
  }
  return lastResult;
}
