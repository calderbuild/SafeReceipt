import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { computeIntentHash, computeProofHash, createCanonicalDigest } from '../src/lib/canonicalize';
import { getDigest, saveDigest } from '../src/lib/storage';

const calls = vi.hoisted(() => ({
  getReceipt: vi.fn(), linkExecution: vi.fn(), readAgent: vi.fn(), readReceipt: vi.fn(),
}));
vi.mock('../src/lib/agentApi', async load => ({
  ...await load<typeof import('../src/lib/agentApi')>(),
  agentAvailable: async () => false,
}));
vi.mock('../src/lib/contract', async load => ({
  ...await load<typeof import('../src/lib/contract')>(),
  getReadOnlyProvider: () => ({}),
  createReceiptRegistryContract: () => ({ ...calls, isDeployed: () => true }),
}));
vi.mock('../src/hooks/useWallet', () => ({
  useWallet: () => ({ address: 'owner', isConnected: true, provider: {}, signer: {} }),
  onActiveNetwork: () => true,
}));
vi.mock('../src/lib/verifyExecution', () => ({
  fetchApproveExecution: async () => ({ mismatchReasons: [] }),
}));
vi.mock('../src/lib/v2', async load => ({
  ...await load<typeof import('../src/lib/v2')>(),
  readAgent: calls.readAgent,
  readReceipt: calls.readReceipt,
  listAgentReceipts: async () => ({ receipts: [], total: 0 }),
}));

function open(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return (to: string) => act(async () => { await router.navigate(to); });
}

function pending<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const digest = createCanonicalDigest({
  actionType: 'APPROVE', normalizedIntent: { amount: '1' },
  riskScore: 0, rulesTriggered: [], liabilityNotice: 'approved', createdAt: 100,
});

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  for (const id of ['1', '2']) saveDigest(id, digest);
});
afterEach(cleanup);

describe('detail state belongs to the resource in the URL', () => {
  it('clears V1 input and keeps a late proof error on its original receipt', async () => {
    const proof = pending<never>();
    calls.getReceipt.mockReturnValue(proof.promise);
    const navigate = open('/receipt/1');
    const input = await screen.findByPlaceholderText('0x... transaction hash');
    fireEvent.change(input, { target: { value: 'first receipt input' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify Proof' }));
    await waitFor(() => expect(calls.getReceipt).toHaveBeenCalledWith('1'));
    await navigate('/receipt/2');
    await act(async () => { proof.reject(new Error('first receipt failed')); });
    expect((screen.getByPlaceholderText('0x... transaction hash') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('first receipt failed')).toBeNull();
  });

  it('finishes an already submitted write on its original receipt after navigating away', async () => {
    const write = pending<void>();
    const tx = '0x' + '1'.repeat(64);
    calls.getReceipt.mockResolvedValue({ intentHash: computeIntentHash(digest.normalizedIntent) });
    calls.linkExecution.mockReturnValue(write.promise);
    const navigate = open('/receipt/1');
    fireEvent.change(await screen.findByPlaceholderText('0x... transaction hash'), { target: { value: tx } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & record on-chain' }));
    await waitFor(() => expect(calls.linkExecution).toHaveBeenCalledWith('1', tx, true));
    await navigate('/receipt/2');
    await act(async () => { write.resolve(); });
    expect(getDigest('1')?.linkedTxHash).toBe(tx);
    expect(getDigest('2')?.linkedTxHash).toBeUndefined();
    expect(screen.queryByPlaceholderText('0x... transaction hash')).not.toBeNull();
  });

  it.each(['receipt', 'agent'] as const)('scopes Fleet %s errors to both the ID and the chain', async kind => {
    const read = kind === 'receipt' ? calls.readReceipt : calls.readAgent;
    const old = pending<never>();
    read.mockRejectedValueOnce(new Error('first ID failed')).mockReturnValueOnce(old.promise)
      .mockRejectedValueOnce(new Error('new chain failed'));
    const navigate = open(`/fleet/${kind}/1`);
    await screen.findByText('first ID failed');
    await navigate(`/fleet/${kind}/2`);
    expect(screen.queryByText('first ID failed')).toBeNull();
    expect(read).toHaveBeenCalledWith(2, 'monad');
    await navigate(`/fleet/bot/${kind}/2`);
    await screen.findByText('new chain failed');
    expect(read).toHaveBeenCalledWith(2, 'bot');
    await act(async () => { old.reject(new Error('late Monad failure')); });
    expect(screen.queryByText('late Monad failure')).toBeNull();
    expect(screen.getByText('new chain failed')).toBeDefined();
  });
});

it('shows a proof only for the selected receipt and the current modal session', async () => {
  calls.getReceipt.mockResolvedValue({ proofHash: computeProofHash(digest) });
  open('/');
  const launcher = await screen.findByRole('button', { name: 'Already have a receipt? Verify it' });
  fireEvent.click(launcher);
  const input = screen.getByLabelText('Receipt ID');
  fireEvent.change(input, { target: { value: '1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  await screen.findByText('Proof Valid');
  fireEvent.change(input, { target: { value: '2' } });
  expect(screen.queryByText('Proof Valid')).toBeNull();
  fireEvent.change(input, { target: { value: 'missing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
  const missing = screen.getByText(/local data not found/i);
  fireEvent.change(input, { target: { value: '1' } });
  expect(missing.isConnected).toBe(false);
  fireEvent.click(screen.getByText('Close', { selector: 'button' }));
  fireEvent.click(launcher);
  fireEvent.change(screen.getByLabelText('Receipt ID'), { target: { value: '1' } });
  expect(screen.queryByText('Proof Valid')).toBeNull();
});
