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

  it('the server function uses the same token and spender addresses', () => {
    expect(server.DEMO_USD).toBe(DEMO_USD);
    expect(server.PERMIT2).toBe(PERMIT2);
    expect(server.WMON).toBe(KNOWN_CONTRACTS.find((c) => c.name === 'Wrapped MON')?.address);
  });
});
