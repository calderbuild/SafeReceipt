import { evaluatePolicy } from '../../protocol/policy.mjs';
import type { OffChainTrace } from '../../protocol/policy.mjs';

export type { OffChainTrace } from '../../protocol/policy.mjs';

export interface PolicyVerdict {
  verified: boolean;
  score: number;
  rulesTriggered: string[];
  outOfScope: string[];
}

export function evaluateTrace(trace: OffChainTrace): PolicyVerdict {
  // The browser has always treated a missing duration as zero on partial traces.
  const { verified, score, rulesTriggered, findings } = evaluatePolicy({ ...trace, durationMs: trace.durationMs ?? 0 });
  const paths = findings.find((finding) => finding.id === 'SCOPE_CREEP')?.detail?.outOfScope;
  return { verified, score, rulesTriggered, outOfScope: Array.isArray(paths) ? paths : [] };
}
