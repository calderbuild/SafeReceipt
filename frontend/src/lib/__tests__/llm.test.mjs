// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callLlm, resolvePrimaryModel } from '../../../../wrapper/llm.mjs';

describe('wrapper model calls', () => {
  afterEach(() => vi.restoreAllMocks());

  const prompts = { system: 'System', user: 'Question' };

  it('falls back after blank output and retains CLI token limits, finish reason and usage', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: ' ' }, finish_reason: 'stop' }] }))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { total_tokens: 3 } }));
    const env = { GEMINI_API_KEY: 'fake', GEMINI_MODEL: 'gemini-4-example', DEEPSEEK_API_KEY: 'fake' };
    const result = await callLlm({ ...prompts, maxTokens: 100 }, { env, fetchImpl });
    expect(timeout.mock.calls).toEqual([[120_000], [120_000]]);
    expect(result).toEqual({ ok: true, model: 'deepseek-flash', status: 200, content: 'ok', finishReason: 'stop', usage: { total_tokens: 3 }, errorMessage: null });
    expect(fetchImpl.mock.calls.map(([url, { body }]) => [url, JSON.parse(body)])).toEqual([
      ['https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
        model: 'gemini-4-example', messages: [{ role: 'system', content: 'System' }, { role: 'user', content: 'Question' }],
        reasoning_effort: 'low', max_tokens: 8192, temperature: 0.2,
      }],
      ['https://api.deepseek.com/chat/completions', {
        model: 'deepseek-flash', messages: [{ role: 'system', content: 'System' }, { role: 'user', content: 'Question' }],
        reasoning_effort: 'low', max_tokens: 100, temperature: 0.2,
      }],
    ]);
  });

  it('retains the upstream diagnostic on the CLI when every provider fails', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(Response.json([{ error: { status: 'BUSY', message: 'try again' } }], { status: 503 }));
    const result = await callLlm(prompts, { env: { GEMINI_API_KEY: 'fake' }, fetchImpl });
    expect(result).toEqual({ ok: false, model: 'gemini-3.5-flash-lite', status: 503, content: null, finishReason: null, usage: null, errorMessage: 'BUSY: try again' });
  });

  it('reports the model without a configured key and refuses the call before fetching', async () => {
    const env = { DEEPSEEK_MODEL: ' fallback ' };
    expect(resolvePrimaryModel(env)).toBe('fallback');
    const fetchImpl = vi.fn();
    await expect(callLlm(prompts, { env, fetchImpl })).rejects.toThrow('Neither GEMINI_API_KEY nor DEEPSEEK_API_KEY is set');
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
