// Server and CLI model transport. Each caller interprets the upstream response.
export const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
export const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_DEEPSEEK_MODEL = "deepseek-flash";

export function resolveProviders(env = process.env, deepseekDefault = DEFAULT_DEEPSEEK_MODEL) {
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
    const model = (env.DEEPSEEK_MODEL ?? "").trim() || deepseekDefault;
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

export function sendChatRequest(provider, { system, user, maxTokens, temperature, timeoutMs }, fetchImpl = fetch) {
  const effectiveMaxTokens = Math.max(maxTokens, provider.minMaxTokens);
  return fetchImpl(provider.url, {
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
}
