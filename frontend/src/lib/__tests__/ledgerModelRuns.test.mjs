// @vitest-environment node
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const fakes = vi.hoisted(() => ({
  beginAction: vi.fn(), emit: vi.fn(), buildTrace: vi.fn(), endAction: vi.fn(),
  callLlm: vi.fn(), publish: vi.fn(), publisher: vi.fn(), verify: vi.fn(),
}));
vi.mock('dotenv/config', () => ({}));
vi.mock('../../../../wrapper/abi.mjs', () => ({
  DEPLOYMENTS: { monad: { rpc: 'http://127.0.0.1:1', explorer: 'local' } },
}));
vi.mock('../../../../wrapper/accountability.mjs', () => ({
  AccountabilityClient: class { constructor() { return fakes; } },
}));
vi.mock('../../../../wrapper/ledger.mjs', () => ({
  LEDGER_RAW_TRACES: 'local-ledger', ledgerPublisher: fakes.publisher, verifyAgainstChain: fakes.verify,
}));
vi.mock('../../../../wrapper/llm.mjs', () => ({
  assertLlmConfigured: () => {}, resolvePrimaryModel: () => 'declared', callLlm: fakes.callLlm,
}));

const review = () => import('../../../../wrapper/run-llm-review.mjs');
const research = () => import('../../../../wrapper/run-llm-research.mjs');
const hash = (text) => '0x' + createHash('sha256').update(text).digest('hex');
let order;

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  vi.stubEnv('NETWORK', 'monad');
  vi.stubEnv('DOTENV_CONFIG_PATH', '/dev/null');
  vi.stubEnv('PRIVATE_KEY', '0x' + '1'.padStart(64, '0')); // Synthetic signer, loopback provider.
  vi.stubGlobal('fetch', () => { throw new Error('Unexpected network request'); });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation(() => {});
  order = [];
  fakes.publisher.mockReturnValue(fakes.publish);
  fakes.beginAction.mockImplementation(async () => {
    order.push('begin');
    return { receiptId: 42, txHash: 'commit' };
  });
  fakes.emit.mockImplementation((stage) => order.push(stage));
  fakes.buildTrace.mockImplementation(() => {
    order.push('buildTrace');
    return { events: fakes.emit.mock.calls.map(([stage, , , data]) => ({ stage, data })) };
  });
  fakes.endAction.mockImplementation(async () => {
    order.push('end');
    return { status: 'VERIFIED', txHash: 'link', evidenceURI: 'local-trace-42' };
  });
  fakes.verify.mockImplementation(async () => { order.push('verify'); return true; });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it.each([
  ['code-reviewer', review, 2, 'contracts/DemoUSD.sol', 'review', '54ab7091a87e52fcd783e789d269e55ea5b6db2daba6bd9defec87ed7c0afab0'],
  ['doc-researcher', research, 1, 'docs/ACCOUNTABILITY.md', 'summary', 'a7f5d0d66e921ac4c3e5958ce7af6bc753056cb29f51ee595fe089f3110d1004'],
])('files and verifies the published trace for %s', async (agent, run, agentId, file, output, systemHash) => {
  const usage = { total_tokens: 7 };
  fakes.callLlm.mockImplementation(async () => {
    order.push('call');
    return { ok: true, model: 'fallback', content: 'answer', usage };
  });
  await run();
  await vi.waitFor(() => expect(fakes.verify).toHaveBeenCalledOnce());
  const goal = agent === 'code-reviewer'
    ? `Review ${file} for security issues with a language model and report findings`
    : `Summarize ${file} for a new reader with a language model: what it proves and what it does not`;
  expect(fakes.beginAction).toHaveBeenCalledExactlyOnceWith({
    agentId, declaredIntent: { agent, goal, declaredScope: [file], model: 'declared', budgetMs: 120000 }, riskScore: 10,
  });
  const source = readFileSync(new URL('../../../../' + file, import.meta.url), 'utf8');
  const [[request]] = fakes.callLlm.mock.calls;
  expect(hash(request.system)).toBe('0x' + systemHash);
  expect(request).toEqual({ system: request.system, user: `File: ${file}\n\n${source}`, maxTokens: 3000, temperature: 0.2 });
  expect(fakes.emit.mock.calls).toEqual([
    ['read', `Read ${file}`, 10, { touched: [file], sha256: hash(source) }],
    ['model', `fallback returned a ${output} (6 chars)`, 80, { model: 'fallback', promptSha256: hash(request.system + source), usage, review: 'answer' }],
    ['policy', 'Policy score 100 (low)', 100, { rulesTriggered: [] }],
  ]);
  expect(order).toEqual(['begin', 'read', 'call', 'model', 'buildTrace', 'policy', 'end', 'verify']);
  expect(fakes.publisher).toHaveBeenCalledWith(agent);
  expect(fakes.endAction).toHaveBeenCalledWith({ policyResult: expect.objectContaining({ verified: true }), publish: fakes.publish });
  expect(fakes.verify).toHaveBeenCalledWith(fakes, 42, 'local-trace-42');
});

it('publishes the model error as a mismatch and exits unsuccessfully when independent verification fails', async () => {
  fakes.callLlm.mockResolvedValue({ ok: false, content: null, status: 503, model: 'last-model', finishReason: null });
  fakes.verify.mockResolvedValue(false);
  await research();
  await vi.waitFor(() => expect(process.exit).toHaveBeenCalledWith(1));
  expect(fakes.emit.mock.calls[1]).toEqual([
    'error', 'Model call failed with status 503', 60, { error: true, status: 503, model: 'last-model', finishReason: null },
  ]);
  expect(fakes.endAction).toHaveBeenCalledWith({
    policyResult: expect.objectContaining({ verified: false, rulesTriggered: ['ERROR_STAGE'] }), publish: fakes.publish,
  });
});

it('reports a failed reveal once and skips the independent read', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  fakes.callLlm.mockResolvedValue({ ok: true, content: 'ok', model: 'model', usage: null });
  fakes.endAction.mockRejectedValue(new Error('reveal failed'));
  await review();
  await vi.waitFor(() => expect(process.exit).toHaveBeenCalledWith(1));
  expect(log).toHaveBeenCalledWith('reveal failed');
  expect(fakes.beginAction).toHaveBeenCalledOnce();
  expect(fakes.endAction).toHaveBeenCalledOnce();
  expect(fakes.verify).not.toHaveBeenCalled();
});
