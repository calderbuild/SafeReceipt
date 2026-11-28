/**
 * Known contracts on Monad Testnet (chain 10143).
 *
 * Spenders on this list don't trigger SPENDER_IS_UNKNOWN_CONTRACT. Canonical
 * addresses come from https://docs.monad.xyz/developer-essentials/testnets;
 * each one was checked to have bytecode on Monad testnet. DemoUSD is
 * SafeReceipt's own test token (public mint) used by the agent demo.
 */

import registry from '../../protocol/registry.json';

const contracts = registry.networks.monad.knownContracts;
export const PERMIT2 = contracts.permit2;
export const DEMO_USD = registry.deployments.monad.demoUSD.toLowerCase();

export const KNOWN_CONTRACTS = [
  { address: PERMIT2, name: 'Permit2' },
  { address: contracts.wrappedMon, name: 'Wrapped MON' },
  { address: contracts.multicall3, name: 'Multicall3' },
  { address: DEMO_USD, name: 'SafeReceipt DemoUSD' },
] as const;

export const KNOWN_SAFE_CONTRACTS: readonly string[] = KNOWN_CONTRACTS.map((c) => c.address);

export function isKnownSafeContract(address: string): boolean {
  return KNOWN_SAFE_CONTRACTS.includes(address.toLowerCase());
}

/** Human-readable name for a known contract, or the address itself. */
export function getContractName(address: string): string {
  return KNOWN_CONTRACTS.find((c) => c.address === address.toLowerCase())?.name ?? address;
}
