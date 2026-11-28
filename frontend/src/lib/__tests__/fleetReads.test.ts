import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FLEET_NETS, listAgentReceipts, listAgents, listReceipts, readFleet } from '../v2';

const rpc = vi.hoisted(() => ({
  provider: vi.fn(),
  nextReceiptId: vi.fn(),
  getReceipt: vi.fn(),
  getAgentReceipts: vi.fn(),
  nextAgentId: vi.fn(),
}));

vi.mock('ethers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ethers')>();
  return { ...actual, ethers: { ...actual.ethers,
    JsonRpcProvider: class { constructor(...args: unknown[]) { rpc.provider(...args); } },
    Contract: class {
      nextReceiptId = rpc.nextReceiptId;
      getReceipt = rpc.getReceipt;
      getAgentReceipts = rpc.getAgentReceipts;
      nextAgentId = rpc.nextAgentId;
    },
  } };
});

beforeEach(() => {
  vi.resetAllMocks();
  rpc.getReceipt.mockImplementation(async (id: number) => ({
    actor: id === 5 ? '0x' + '0'.repeat(40) : '0x1', agentId: 2n,
    riskScore: 10n, actionType: 2n, timestamp: 100n, status: 2n,
  }));
});

describe('Fleet registry reads', () => {
  it('keeps the newest 50 IDs in order and names the chain for missing rows', async () => {
    rpc.nextReceiptId.mockResolvedValue(55n);
    const page = await listReceipts('bot');
    expect(page.total).toBe(54);
    expect(page.receipts.map(r => r.id)).toEqual(Array.from({ length: 50 }, (_, i) => 54 - i));
    expect(page.receipts.at(-1)).toEqual({ id: 5, error: 'Receipt #5 does not exist on BOT Chain Mainnet' });
    expect(rpc.provider).toHaveBeenCalledTimes(1);
    expect(rpc.provider).toHaveBeenCalledWith(FLEET_NETS.bot.network.rpcUrl, 677, { staticNetwork: true, batchMaxCount: 1 });
  });

  it('reads a bounded page even when the total exceeds the maximum JS array length', async () => {
    rpc.nextReceiptId.mockResolvedValue(5_000_000_001n);
    const page = await listReceipts();
    expect(page.total).toBe(5_000_000_000);
    expect(page.receipts).toHaveLength(50);
    expect(page.receipts[0].id).toBe(page.total);
  });

  it('retries a page-level failure before exposing an error to the fleet', async () => {
    vi.useFakeTimers();
    try {
      rpc.nextAgentId.mockResolvedValue(1n);
      rpc.nextReceiptId.mockRejectedValueOnce(new Error('RPC unavailable')).mockResolvedValue(1n);
      const result = readFleet('monad');
      await vi.advanceTimersByTimeAsync(600);
      expect(await result).toEqual({ agentTotal: 0, receiptTotal: 0, agents: [], receipts: [] });
      expect(rpc.nextReceiptId).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves agent-specific receipt IDs and the empty fleet', async () => {
    rpc.getAgentReceipts.mockResolvedValue([2n, 9n]);
    const page = await listAgentReceipts(7);
    expect(page.receipts.map(r => r.id)).toEqual([9, 2]);
    expect(page.total).toBe(2);
    expect(rpc.getAgentReceipts).toHaveBeenCalledWith(7);
    rpc.nextAgentId.mockResolvedValue(1n);
    expect(await listAgents()).toEqual({ agents: [], total: 0 });
  });
});
