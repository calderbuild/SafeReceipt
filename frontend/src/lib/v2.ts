import { ethers } from 'ethers';
import registryConfig from '../../protocol/registry.json';
import { hashIntent, hashTrace } from '../../protocol/canonicalize.mjs';

export { hashTrace } from '../../protocol/canonicalize.mjs';
import { NETWORKS } from './contract';
import { evaluateTrace } from './tracePolicy';
import type { OffChainTrace, PolicyVerdict } from './tracePolicy';

// V2.1 (2026-09-25). The V2.0 registries (0x89FF…e133 / 0x8aee…cFA6) are listed in DEPLOYMENTS.md.
export const V2_NETWORK = NETWORKS.monad;
function addressesOf(net: FleetNet) {
  const { agentIdentityRegistry, actionRegistry } = registryConfig.deployments[net];
  return { agentIdentityRegistry, actionRegistry };
}
export const V2_ADDRESSES = addressesOf('monad');

/** The chains the fleet pages can read. `monad` is the default everywhere; `bot` is the BOT Chain mainnet pilot (2026-10-15). */
export type FleetNet = 'monad' | 'bot';

export const FLEET_NETS: Record<
  FleetNet,
  { network: { chainId: number; name: string; rpcUrl: string; blockExplorer: string }; addresses: { agentIdentityRegistry: string; actionRegistry: string } }
> = {
  monad: { network: V2_NETWORK, addresses: V2_ADDRESSES },
  bot: {
    network: {
      chainId: registryConfig.networks.bot.chainId,
      name: registryConfig.networks.bot.name,
      rpcUrl: registryConfig.networks.bot.rpc,
      blockExplorer: registryConfig.networks.bot.explorer,
    },
    addresses: addressesOf('bot'),
  },
};

/** The wallet that deployed the registries and runs the fleet's own agents (doc-researcher, code-reviewer, security-scanner). */
export const DEPLOYER = '0x636011edE26fCe9cb675Ac42543d69f3b9CcA9Dc';

/** /fleet reads at most this many of the newest agents and receipts; each one also has its own page. */
export const FLEET_PAGE_LIMIT = 50;

function enumNames<T extends string>(values: Record<T, number>): T[] {
  return (Object.keys(values) as T[]).sort((a, b) => values[a] - values[b]);
}
export const V2_STATUS = enumNames(registryConfig.statuses);
export type V2Status = (typeof V2_STATUS)[number];

export const V2_ACTION_TYPES = enumNames(registryConfig.actionTypes);

export interface AgentMetadata {
  name?: string;
  role?: string;
  model?: string;
  capabilities?: string[];
  controllerNote?: string;
}

export interface AgentProfile {
  id: number;
  tokenURI: string;
  active: boolean;
  owner: string;
  metadata: AgentMetadata | null;
}

export interface V2Receipt {
  id: number;
  actor: string;
  agentId: number;
  actionType: string;
  riskScore: number;
  timestamp: number;
  intentHash: string;
  proofHash: string;
  outcomeHash: string;
  evidenceURI: string;
  status: V2Status;
}

export interface IndependentVerification {
  trace: Record<string, unknown>;
  recomputedOutcomeHash: string;
  outcomeMatches: boolean;
  recomputedIntentHash: string;
  intentMatches: boolean;
  /** The trace names this receipt and agent (a valid trace copied from another receipt fails here). */
  idsMatch: boolean;
  /**
   * Who stands behind the receipt, read now. Anonymous (agent id 0) receipts can be filed by any wallet.
   * The contract checks ownership and revocation only when a receipt is opened, not when its outcome is linked.
   */
  agent: { anonymous: true } | { anonymous: false; filerOwnsAgent: boolean; revoked: boolean };
  /** Policy rules re-run on the trace in this browser, and whether they agree with the recorded status. */
  policy: PolicyVerdict;
  policyAgrees: boolean;
}

export const shortHash = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;

function registry(net: FleetNet, name: 'actionRegistry' | 'agentIdentityRegistry') {
  const { network, addresses } = FLEET_NETS[net];
  const identity = name === 'agentIdentityRegistry';
  // A page shares its transport. Keep batches within the previous per-record RPC limits.
  const provider = new ethers.JsonRpcProvider(network.rpcUrl, network.chainId, {
    staticNetwork: true, batchMaxCount: identity ? 3 : 1,
  });
  return new ethers.Contract(addresses[name], identity ? registryConfig.agentIdentityAbi : registryConfig.actionRegistryAbi, provider);
}

// The public Monad RPC now and then fails a single eth_call with an empty revert; a short retry clears it.
async function withRetry<T>(fn: () => Promise<T>, delayMs = 400): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i === 3) throw error;
      await new Promise((r) => setTimeout(r, delayMs * i));
    }
  }
}

/** Allocate only the IDs actually shown on this page. */
function newest(next: bigint): number[] {
  const total = Number(next - 1n);
  return Array.from({ length: Math.min(total, FLEET_PAGE_LIMIT) }, (_, i) => total - i);
}

async function fetchMetadata(uri: string): Promise<AgentMetadata | null> {
  try {
    const res = await fetch(uri);
    return res.ok ? ((await res.json()) as AgentMetadata) : null;
  } catch {
    return null;
  }
}

export async function readAgent(id: number, net: FleetNet = 'monad'): Promise<AgentProfile> {
  return readProfile(registry(net, 'agentIdentityRegistry'), id);
}

async function readProfile(identity: ethers.Contract, id: number): Promise<AgentProfile> {
  const [tokenURI, active, owner] = await Promise.all([
    withRetry(() => identity.tokenURI(id) as Promise<string>),
    withRetry(() => identity.isActive(id) as Promise<boolean>),
    withRetry(() => identity.ownerOf(id) as Promise<string>),
  ]);
  return { id, tokenURI, active, owner, metadata: await fetchMetadata(tokenURI) };
}

/** Newest first, at most FLEET_PAGE_LIMIT. */
export async function listAgents(net: FleetNet = 'monad'): Promise<{ agents: AgentProfile[]; total: number }> {
  const identity = registry(net, 'agentIdentityRegistry');
  const next = await identity.nextAgentId();
  return { agents: await Promise.all(newest(next).map((id) => readProfile(identity, id))), total: Number(next) - 1 };
}

export async function readReceipt(id: number, net: FleetNet = 'monad'): Promise<V2Receipt> {
  return readReceiptFrom(registry(net, 'actionRegistry'), id, net);
}

async function readReceiptFrom(actions: ethers.Contract, id: number, net: FleetNet): Promise<V2Receipt> {
  const r = await withRetry(() => actions.getReceipt(id));
  if (/^0x0{40}$/i.test(r.actor)) throw new Error(`Receipt #${id} does not exist on ${FLEET_NETS[net].network.name}`);
  return {
    id,
    actor: r.actor,
    agentId: Number(r.agentId),
    actionType: V2_ACTION_TYPES[Number(r.actionType)] ?? `TYPE_${r.actionType}`,
    riskScore: Number(r.riskScore),
    timestamp: Number(r.timestamp),
    intentHash: r.intentHash,
    proofHash: r.proofHash,
    outcomeHash: r.outcomeHash,
    evidenceURI: r.evidenceURI,
    status: V2_STATUS[Number(r.status)],
  };
}

type ReceiptOrError = V2Receipt | { id: number; error: string };

/** A receipt whose read fails comes back as `{ id, error }` instead of failing the page. */
async function readMany(actions: ethers.Contract, ids: number[], net: FleetNet): Promise<ReceiptOrError[]> {
  const settled = await Promise.allSettled(ids.map((id) => readReceiptFrom(actions, id, net)));
  return settled.map((s, i) =>
    s.status === 'fulfilled' ? s.value : { id: ids[i], error: s.reason instanceof Error ? s.reason.message : String(s.reason) }
  );
}

/** Newest first, at most FLEET_PAGE_LIMIT. */
export async function listReceipts(net: FleetNet = 'monad'): Promise<{ receipts: ReceiptOrError[]; total: number }> {
  const actions = registry(net, 'actionRegistry');
  const next = await actions.nextReceiptId();
  return { receipts: await readMany(actions, newest(next), net), total: Number(next) - 1 };
}

/** One agent's receipts, newest first, at most FLEET_PAGE_LIMIT. */
export async function listAgentReceipts(agentId: number, net: FleetNet = 'monad'): Promise<{ receipts: ReceiptOrError[]; total: number }> {
  const actions = registry(net, 'actionRegistry');
  const ids: bigint[] = await withRetry(() => actions.getAgentReceipts(agentId));
  const page = ids.slice(-FLEET_PAGE_LIMIT).reverse().map(Number);
  return { receipts: await readMany(actions, page, net), total: ids.length };
}

/** A failed list read retries the page. Individual receipt errors remain in their rows. */
export function readFleet(net: FleetNet) {
  return withRetry(async () => {
    const [agents, receipts] = await Promise.all([listAgents(net), listReceipts(net)]);
    return { agents: agents.agents, agentTotal: agents.total, receipts: receipts.receipts, receiptTotal: receipts.total };
  }, 600);
}

export async function verifyIndependently(receipt: V2Receipt, net: FleetNet = 'monad'): Promise<IndependentVerification> {
  const res = await fetch(receipt.evidenceURI, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Could not fetch the published trace (HTTP ${res.status})`);
  const trace = (await res.json()) as Record<string, unknown>;
  return checkTrace(receipt, trace, await readAgentState(receipt.agentId, net));
}

/** null for agent id 0, which has no identity token to read. */
async function readAgentState(agentId: number, net: FleetNet): Promise<AgentState | null> {
  if (agentId === 0) return null;
  const identity = registry(net, 'agentIdentityRegistry');
  const [owner, revoked] = await Promise.all([
    withRetry(() => identity.ownerOf(agentId) as Promise<string>),
    withRetry(() => identity.revoked(agentId) as Promise<boolean>),
  ]);
  return { owner, revoked };
}

export interface AgentState {
  owner: string;
  revoked: boolean;
}

/** Every comparison the Verify button makes, given the fetched trace and the agent's current state (null when anonymous). */
export function checkTrace(receipt: V2Receipt, trace: Record<string, unknown>, agentState: AgentState | null): IndependentVerification {
  const recomputedOutcomeHash = hashTrace(trace);
  const recomputedIntentHash = hashIntent((trace.declaredIntent ?? {}) as object);
  const policy = evaluateTrace(trace as OffChainTrace);
  return {
    trace,
    recomputedOutcomeHash,
    outcomeMatches: recomputedOutcomeHash.toLowerCase() === receipt.outcomeHash.toLowerCase(),
    recomputedIntentHash,
    intentMatches: recomputedIntentHash.toLowerCase() === receipt.intentHash.toLowerCase(),
    idsMatch: trace.receiptId === receipt.id && trace.agentId === receipt.agentId,
    agent: agentState
      ? { anonymous: false, filerOwnsAgent: agentState.owner.toLowerCase() === receipt.actor.toLowerCase(), revoked: agentState.revoked }
      : { anonymous: true },
    policy,
    policyAgrees: (policy.verified ? 'VERIFIED' : 'MISMATCH') === receipt.status,
  };
}
