import { ethers } from 'ethers';
import { recordApproval } from './approvalHistory';
import { computeIntentHash, computeProofHash, createCanonicalDigest } from './canonicalize';
import { ActionType, type ReceiptRegistryContract } from './contract';
import type { ApproveIntent, BatchPayIntent } from './intentParser';
import type { RiskResult } from './riskEngine';
import { addReceiptToUser, saveDigest } from './storage';

type FilingIntent =
  | { actionType: 'APPROVE'; normalized: ApproveIntent; enteredAddresses: Pick<ApproveIntent, 'token' | 'spender'> }
  | { actionType: 'BATCH_PAY'; normalized: BatchPayIntent };

/** File the V1 commitment, then save the evidence needed to verify it in this browser. */
export async function fileReceipt(
  registry: ReceiptRegistryContract,
  actor: string,
  intent: FilingIntent,
  risk: RiskResult,
  options: { signal?: AbortSignal; mockDelayMs?: number } = {},
): Promise<{ receiptId: string; txHash: string }> {
  const digest = createCanonicalDigest({
    actionType: intent.actionType,
    normalizedIntent: intent.normalized,
    riskScore: risk.riskScore,
    rulesTriggered: risk.rulesTriggered,
    liabilityNotice: risk.liabilityNotice,
  });
  const intentHash = computeIntentHash(intent.normalized);
  const proofHash = computeProofHash(digest);

  let filed: { receiptId: string; txHash: string };
  if (registry.isDeployed()) {
    filed = await registry.createReceipt(ActionType[intent.actionType], intentHash, proofHash, risk.riskScore);
  } else {
    if (options.mockDelayMs) await new Promise(resolve => setTimeout(resolve, options.mockDelayMs));
    filed = { receiptId: String(Math.floor(Math.random() * 100000)), txHash: ethers.hexlify(ethers.randomBytes(32)) };
  }

  options.signal?.throwIfAborted();
  saveDigest(filed.receiptId, digest);
  addReceiptToUser(actor, filed.receiptId);
  if (intent.actionType === 'APPROVE') {
    const { token, spender } = intent.enteredAddresses;
    recordApproval(token, spender, actor, intent.normalized.amount);
  }
  return filed;
}
