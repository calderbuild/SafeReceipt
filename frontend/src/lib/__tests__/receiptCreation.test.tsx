import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ethers } from 'ethers';
import { CreateReceiptModal } from '../../components/CreateReceiptModal';
import { runAgentDemo } from '../agentRunner';
import { DEMO_SCENARIOS } from '../demoScenarios';
import { computeIntentHash, computeProofHash } from '../canonicalize';
import { getDigest, getUserReceipts } from '../storage';

const chain = vi.hoisted(() => ({
  createReceipt: vi.fn(),
  onActiveNetwork: vi.fn(),
  isDeployed: vi.fn(),
  getCode: vi.fn(),
}));
const model = vi.hoisted(() => ({ parseIntent: vi.fn(), planApprove: vi.fn() }));
vi.mock('../contract', async (load) => ({
  ...await load<typeof import('../contract')>(),
  get IS_MOCK() { return !chain.isDeployed(); },
  createReceiptRegistryContract: () => chain,
  getReadOnlyProvider: () => chain,
}));
vi.mock('../../hooks/useWallet', () => ({
  useWallet: () => ({ address: actor, isConnected: true, provider: {}, signer: {} }),
  onActiveNetwork: chain.onActiveNetwork,
}));
vi.mock('../agentApi', () => ({
  ...model,
  agentAvailable: async () => false,
  isSignedIn: () => false,
  isCancelled: () => false,
}));

const actor = 'Wallet';
const token = '0x5a3b52260c44cd1ec70c7157131bc15913cd835f';
const spender = '0x000000000022d473030f116ddee9f6b43ac78ba3';
const signer = { provider: {} } as ethers.JsonRpcSigner;
const filed = { receiptId: '19', txHash: '0x' + 'a'.repeat(64) };
const approvals = () => JSON.parse(localStorage.getItem('safereceipt:approvals:Wallet') ?? '[]');

function openForm() {
  const onSuccess = vi.fn();
  render(<MemoryRouter><CreateReceiptModal isOpen onClose={vi.fn()} onSuccess={onSuccess} /></MemoryRouter>);
  return onSuccess;
}

function assertFiled(action: number, intent: object) {
  const digest = getDigest(filed.receiptId);
  expect(digest?.normalizedIntent).toEqual(intent);
  expect(chain.createReceipt).toHaveBeenCalledExactlyOnceWith(action, computeIntentHash(intent), computeProofHash(digest!), 0);
  expect(getUserReceipts(actor)).toEqual([filed.receiptId]);
}

beforeEach(() => {
  localStorage.clear();
  vi.resetAllMocks();
  chain.createReceipt.mockResolvedValue(filed);
  chain.onActiveNetwork.mockReturnValue(true);
  chain.isDeployed.mockReturnValue(true);
  chain.getCode.mockResolvedValue('0x');
  model.parseIntent.mockResolvedValue({
    actionType: 'APPROVE', token: ethers.getAddress(token), spender: ethers.getAddress(spender), amount: '10',
  });
  // Stop at the next step; these tests exercise filing only.
  model.planApprove.mockRejectedValue(new Error('end of filing test'));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('V1 receipt creation through the manual and agent entry points', () => {
  it('checks wallet network on submit, hashes checksum addresses and remembers the original input', async () => {
    const success = openForm();
    fireEvent.change(screen.getByLabelText('Token Address'), { target: { value: token } });
    fireEvent.change(screen.getByLabelText('Spender Address'), { target: { value: spender } });
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: ' 10 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyze Risk' }));
    const submit = await screen.findByRole('button', { name: 'Create Receipt' });
    chain.onActiveNetwork.mockReturnValueOnce(false);
    fireEvent.click(submit);
    expect(chain.createReceipt).not.toHaveBeenCalled();
    expect(getUserReceipts(actor)).toEqual([]);
    fireEvent.click(submit);
    await waitFor(() => expect(success).toHaveBeenCalledWith(filed.receiptId, filed.txHash));
    assertFiled(1, { token: ethers.getAddress(token), spender: ethers.getAddress(spender), amount: ' 10 ' });
    expect(approvals()).toEqual([{ token, spender, amount: ' 10 ', timestamp: expect.any(Number) }]);
  });

  it('files a batch using parsed recipients without adding approval history', async () => {
    const success = openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Batch Pay' }));
    fireEvent.change(screen.getByLabelText(/Recipients \(CSV/), { target: { value: token + ',10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyze Risk' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create Receipt' }));
    await waitFor(() => expect(success).toHaveBeenCalledWith(filed.receiptId, filed.txHash));
    assertFiled(2, { recipients: [{ address: ethers.getAddress(token), amount: '10' }] });
    expect(approvals()).toEqual([]);
  });

  it('files the demo with lowercase hashed addresses but keeps the original model addresses in history', async () => {
    await runAgentDemo(DEMO_SCENARIOS[0], signer, actor, vi.fn());
    assertFiled(1, { token, spender, amount: '10' });
    expect(approvals()).toEqual([{
      token: ethers.getAddress(token), spender: ethers.getAddress(spender), amount: '10', timestamp: expect.any(Number),
    }]);
    expect(model.planApprove).toHaveBeenCalledOnce();
  });

  it('delays simulated demo filing for 1500 ms and commits the pre-delay digest timestamp', async () => {
    chain.isDeployed.mockReturnValue(false);
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    const start = Date.now() / 1000;
    const run = runAgentDemo(DEMO_SCENARIOS[0], signer, actor, vi.fn());
    await vi.advanceTimersByTimeAsync(1499);
    expect(getUserReceipts(actor)).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const { steps } = await run;
    const [id] = getUserReceipts(actor);
    expect(getDigest(id)?.createdAt).toBe(start);
    expect(steps.find(step => step.id === 'receipt')?.result).toEqual({
      receiptId: id, txHash: expect.stringMatching(/^0x[0-9a-f]{64}$/),
    });
    expect(chain.createReceipt).not.toHaveBeenCalled();
  });

  it('stops after a pending chain write if the demo was cancelled before it resolved', async () => {
    const abort = new AbortController();
    chain.createReceipt.mockImplementation(async () => {
      abort.abort();
      return filed;
    });
    const result = await runAgentDemo(DEMO_SCENARIOS[0], signer, actor, vi.fn(), { signal: abort.signal });
    expect(chain.createReceipt).toHaveBeenCalledOnce();
    expect(result.success).toBe(false);
    expect(getDigest(filed.receiptId)).toBeNull();
    expect(getUserReceipts(actor)).toEqual([]);
    expect(approvals()).toEqual([]);
    expect(model.planApprove).not.toHaveBeenCalled();
  });
});
