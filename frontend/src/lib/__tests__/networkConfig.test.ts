// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { V2_ADDRESSES, V2_NETWORK } from '../v2';
import { DEMO_USD, PERMIT2, KNOWN_CONTRACTS } from '../knownContracts';
import * as server from '../../../api/agent';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const deployments = JSON.parse(source('../../../../wrapper/deployments.json'));
const lower = (a: string) => a.toLowerCase();

describe('network config has one source of truth', () => {
  it('ships the exact generated registry snapshot under the Vercel root', () => {
    const registry = JSON.parse(source('../../../../wrapper/registry.json'));
    const expected = JSON.stringify({ ...registry, deployments }, null, 2) + '\n';
    expect(source('../../../protocol/registry.json')).toBe(expected);
  });

  it('frontend V2 addresses match the deploy output', () => {
    expect(V2_NETWORK.chainId).toBe(deployments.monad.chainId);
    expect(lower(V2_ADDRESSES.agentIdentityRegistry)).toBe(lower(deployments.monad.agentIdentityRegistry));
    expect(lower(V2_ADDRESSES.actionRegistry)).toBe(lower(deployments.monad.actionRegistry));
    expect(DEMO_USD).toBe(lower(deployments.monad.demoUSD));
  });

  it('keeps the four Monad allowlist entries in order and exposes the same agent addresses', () => {
    const permit2 = '0x000000000022d473030f116ddee9f6b43ac78ba3';
    const wmon = '0xfb8bf4c1cc7a94c73d209a149ea2abea852bc541';
    const multicall3 = '0xca11bde05977b3631167028862be2a173976ca11';
    const demoUSD = lower(deployments.monad.demoUSD);
    expect(KNOWN_CONTRACTS).toEqual([
      { address: permit2, name: 'Permit2' },
      { address: wmon, name: 'Wrapped MON' },
      { address: multicall3, name: 'Multicall3' },
      { address: demoUSD, name: 'SafeReceipt DemoUSD' },
    ]);
    expect([PERMIT2, DEMO_USD]).toEqual([permit2, demoUSD]);
    expect([server.PERMIT2, server.WMON, server.DEMO_USD]).toEqual([permit2, wmon, demoUSD]);
  });
});
