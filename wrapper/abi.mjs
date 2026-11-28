import { readFileSync } from "node:fs";

const registry = JSON.parse(readFileSync(new URL("./registry.json", import.meta.url), "utf8"));
const deployed = JSON.parse(readFileSync(new URL("./deployments.json", import.meta.url), "utf8"));

export const AGENT_IDENTITY_ABI = registry.agentIdentityAbi;
export const ACTION_REGISTRY_ABI = registry.actionRegistryAbi;
export const ACTION_TYPE = registry.actionTypes;
export const STATUS = Object.keys(registry.statuses).sort((a, b) => registry.statuses[a] - registry.statuses[b]);

export const DEPLOYMENTS = Object.fromEntries(
  Object.entries(registry.networks).map(([name, net]) => [
    name,
    { chainId: net.chainId, rpc: process.env.RPC_URL || net.rpc, explorer: net.explorer, ...deployed[name] },
  ]),
);
