import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useVerify } from '../useVerify';
import * as storage from '../../lib/storage';
import * as canonicalize from '../../lib/canonicalize';
import * as contract from '../../lib/contract';
import type { CanonicalDigest } from '../../lib/canonicalize';

// Mock modules
vi.mock('../../lib/storage');
vi.mock('../../lib/canonicalize');
vi.mock('../../lib/contract');

describe('useVerify', () => {
  const mockDigest: CanonicalDigest = {
    version: '1.0',
    actionType: 'APPROVE',
    chainId: 10143,
    normalizedIntent: { token: '0x1234', spender: '0x5678', amount: '1000' },
    riskScore: 65,
    rulesTriggered: ['UNLIMITED_ALLOWANCE'],
    liabilityNotice: 'User acknowledged: UNLIMITED_ALLOWANCE',
    createdAt: 1704067200,
  };

  const mockProofHash = '0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';
  const chain = { isDeployed: vi.fn(), getReceipt: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(storage.getDigest).mockReturnValue(mockDigest);
    vi.mocked(canonicalize.computeProofHash).mockReturnValue(mockProofHash);
    vi.mocked(contract.createReceiptRegistryContract).mockReturnValue(
      chain as unknown as contract.ReceiptRegistryContract,
    );
    chain.isDeployed.mockReturnValue(true);
  });

  it.each([
    [mockProofHash, true],
    [mockProofHash.toUpperCase(), true],
    ['0x' + '1'.repeat(64), false],
  ] as const)('compares the on-chain hash %s with the stored digest', async (proofHash, isValid) => {
    chain.getReceipt.mockResolvedValue({ proofHash });
    const { result } = renderHook(useVerify);
    await act(async () => {
      const proof = await result.current.verifyProof('1');
      expect(proof).toMatchObject({ receiptId: '1', digest: mockDigest, isValid, localProofHash: mockProofHash, onChainProofHash: proofHash });
    });
    expect(result.current.error).toEqual(isValid ? null : expect.stringContaining('mismatch'));
  });

  it.each([
    ['missing digest', /not found in local storage/, () => vi.mocked(storage.getDigest).mockReturnValue(null)],
    ['undeployed registry', /not deployed/, () => chain.isDeployed.mockReturnValue(false)],
    ['RPC failure', /Network error/, () => chain.getReceipt.mockRejectedValue(new Error('Network error'))],
  ] as const)('preserves the evidence available on %s', async (failure, expectedError, fail) => {
    fail();
    const { result } = renderHook(useVerify);
    await act(async () => { await result.current.verifyProof('1'); });
    expect(result.current.lastResult).toMatchObject({
      isValid: false, onChainProofHash: '',
      digest: failure === 'undeployed registry' ? mockDigest : null,
      localProofHash: failure === 'undeployed registry' ? mockProofHash : '',
    });
    expect(result.current.error).toMatch(expectedError);
    expect(result.current.isVerifying).toBe(false);
  });

  it('keeps the latest request visible when an earlier response arrives last', async () => {
    let finish!: (receipt: { proofHash: string }) => void;
    chain.getReceipt.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    chain.getReceipt.mockResolvedValueOnce({ proofHash: mockProofHash });
    const { result } = renderHook(useVerify);
    expect(result.current.isVerifying).toBe(false);
    let earlier!: ReturnType<typeof result.current.verifyProof>;
    act(() => { earlier = result.current.verifyProof('1'); });
    expect(result.current.isVerifying).toBe(true);
    await act(async () => { await result.current.verifyProof('2'); });
    await act(async () => {
      finish({ proofHash: 'different' });
      expect((await earlier).isValid).toBe(false);
    });
    expect(result.current.lastResult).toMatchObject({ receiptId: '2', isValid: true });
    expect(result.current.error).toBeNull();
    expect(result.current.isVerifying).toBe(false);
  });
});
