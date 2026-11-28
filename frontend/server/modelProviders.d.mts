export interface ModelProvider {
  name: 'gemini' | 'deepseek';
  url: string;
  key: string;
  model: string;
  reasoningEffort: 'minimal' | 'low';
  minMaxTokens: number;
}

export const DEFAULT_GEMINI_MODEL: string;
export const DEFAULT_DEEPSEEK_MODEL: string;
export const GEMINI_URL: string;
export const DEEPSEEK_URL: string;
export function resolveProviders(env?: Record<string, string | undefined>, deepseekDefault?: string): ModelProvider[];
export function sendChatRequest(
  provider: ModelProvider,
  request: { system: string; user: string; maxTokens: number; temperature: number; timeoutMs: number },
  fetchImpl?: typeof fetch,
): Promise<Response>;
