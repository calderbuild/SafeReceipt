/**
 * Risk Engine for SafeReceipt
 *
 * Evaluates transaction intents and calculates risk scores based on 6 MVP rules.
 * Each rule has a weight that contributes to the total risk score (0-100).
 */

import type { ethers } from 'ethers';
import { approvalMedian, hasRecentApproval } from './approvalHistory';
import { isUnlimitedAmount, type ApproveIntent, type BatchPayRecipient } from './intentParser';
import { generateLiabilityNotice } from './liabilityNotice';

// ============================================================================
// Types and Interfaces
// ============================================================================

export interface RuleDetail {
  ruleName: string;
  weight: number;
  triggered: boolean;
  description: string;
  recommendation?: string;
}

export interface RiskResult {
  riskScore: number;           // 0-100
  rulesTriggered: string[];    // ["UNLIMITED_ALLOWANCE", ...]
  ruleDetails: RuleDetail[];   // Detailed info for each rule
  recommendations: string[];   // List of recommendations
  liabilityNotice: string;     // Liability statement
}

// ============================================================================
// Risk Rule Definitions
// ============================================================================

export const RISK_RULES = {
  UNLIMITED_ALLOWANCE: {
    weight: 40,
    description: 'Approval amount is unlimited (max uint256)',
    recommendation: 'Consider approving only the exact amount needed',
  },
  SPENDER_IS_UNKNOWN_CONTRACT: {
    weight: 25,
    description: 'Spender contract is not in the known safe contracts list',
    recommendation: 'Verify the contract is legitimate before approving',
  },
  REPEAT_APPROVE_PATTERN: {
    weight: 15,
    description: 'Multiple approvals to same token+spender within 24 hours',
    recommendation: 'Check if previous approval is still active',
  },
  DUPLICATE_RECIPIENTS: {
    weight: 10,
    description: 'Batch payment contains duplicate recipient addresses',
    recommendation: 'Review recipient list for duplicates',
  },
  RECIPIENT_IS_CONTRACT: {
    weight: 5,
    description: 'Payment recipient is a contract address',
    recommendation: 'Verify the contract can receive payments',
  },
  OUTLIER_AMOUNT: {
    weight: 5,
    description: 'Amount is over 10x the median of your recent approvals of this token',
    recommendation: 'Double-check the amount is correct',
  },
} as const;

// ============================================================================
// Rule Evaluation Functions
// ============================================================================

/**
 * Check if spender is in known contracts whitelist
 */
function checkSpenderIsUnknown(spender: string, knownContracts: string[]): boolean {
  const normalizedSpender = spender.toLowerCase();
  const normalizedKnown = knownContracts.map(addr => addr.toLowerCase());
  return !normalizedKnown.includes(normalizedSpender);
}

/**
 * Check for duplicate recipients in batch payment
 */
function checkDuplicateRecipients(recipients: BatchPayRecipient[]): boolean {
  const addresses = recipients.map(r => r.address.toLowerCase());
  const uniqueAddresses = new Set(addresses);
  return addresses.length !== uniqueAddresses.size;
}

/**
 * Check if address has contract code. An RPC failure counts as "not a
 * contract" (the rule is weight 5; a lookup hiccup should not block the receipt).
 */
async function checkIsContract(
  address: string,
  provider?: ethers.Provider
): Promise<boolean> {
  if (!provider) {
    return false;
  }

  try {
    const code = await provider.getCode(address);
    // If code length > 2 (more than "0x"), it's a contract
    return code.length > 2;
  } catch {
    return false;
  }
}

/**
 * Check if amount is more than 10x the historical median
 */
function checkOutlierAmount(
  amount: string,
  historicalMedian?: string
): boolean {
  if (!historicalMedian) {
    return false;
  }

  try {
    const amountBigInt = BigInt(amount);
    const medianBigInt = BigInt(historicalMedian);
    const threshold = medianBigInt * BigInt(10);
    return amountBigInt > threshold;
  } catch {
    return false;
  }
}

// ============================================================================
// Score Calculation
// ============================================================================

/**
 * Calculate total risk score from triggered rules
 * @param triggeredRules - Array of triggered rule names
 * @returns Risk score (0-100)
 */
export function calculateScore(triggeredRules: string[]): number {
  let score = 0;

  for (const ruleName of triggeredRules) {
    if (Object.hasOwn(RISK_RULES, ruleName)) {
      score += RISK_RULES[ruleName as keyof typeof RISK_RULES].weight;
    }
  }

  // Cap at 100
  return Math.min(score, 100);
}

export type RiskLevel = 'HIGH' | 'MEDIUM' | 'LOW';

/** The one place score bands are defined; every badge and label uses it. */
export function riskLevel(score: number): RiskLevel {
  return score >= 50 ? 'HIGH' : score >= 25 ? 'MEDIUM' : 'LOW';
}

// ============================================================================
// Main Evaluation Functions
// ============================================================================

function ruleDetail(ruleName: keyof typeof RISK_RULES, triggered: boolean) {
  const { weight, description, recommendation } = RISK_RULES[ruleName];
  return { ruleName, weight, triggered, description, recommendation };
}

function riskResult(ruleDetails: ReturnType<typeof ruleDetail>[]): RiskResult {
  const triggered = ruleDetails.filter(rule => rule.triggered);
  const rulesTriggered = triggered.map(rule => rule.ruleName);
  return {
    riskScore: calculateScore(rulesTriggered),
    rulesTriggered,
    ruleDetails,
    recommendations: triggered.map(rule => rule.recommendation),
    liabilityNotice: generateLiabilityNotice(rulesTriggered),
  };
}

/**
 * Evaluate an Approve intent
 * @param intent - Approve intent with token, spender, amount
 * @param options - Optional parameters (knownContracts, userAddress)
 * @returns Risk evaluation result
 */
export function evaluateApprove(
  intent: ApproveIntent,
  options?: {
    knownContracts?: string[];
    userAddress?: string;
    historicalMedian?: string;
  }
): RiskResult {
  const knownContracts = options?.knownContracts || [];
  const userAddress = options?.userAddress || '';
  const historicalMedian = options?.historicalMedian ?? approvalMedian(userAddress, intent.token);

  return riskResult([
    ruleDetail('UNLIMITED_ALLOWANCE', isUnlimitedAmount(intent.amount)),
    ruleDetail('SPENDER_IS_UNKNOWN_CONTRACT', checkSpenderIsUnknown(intent.spender, knownContracts)),
    ruleDetail('REPEAT_APPROVE_PATTERN', hasRecentApproval(userAddress, intent.token, intent.spender)),
    ruleDetail('OUTLIER_AMOUNT', checkOutlierAmount(intent.amount, historicalMedian)),
  ]);
}

/**
 * Evaluate a BatchPay intent
 * @param recipients - Array of recipient addresses and amounts
 * @param options - Optional parameters (provider, historicalMedian)
 * @returns Risk evaluation result
 */
export async function evaluateBatchPay(
  recipients: BatchPayRecipient[],
  options?: {
    provider?: ethers.Provider;
    historicalMedian?: string;
  }
): Promise<RiskResult> {
  const provider = options?.provider;
  const historicalMedian = options?.historicalMedian;

  const ruleDetails = [ruleDetail('DUPLICATE_RECIPIENTS', checkDuplicateRecipients(recipients))];
  if (recipients.length > 0 && provider) {
    const flags = await Promise.all(recipients.map(r => checkIsContract(r.address, provider)));
    ruleDetails.push(ruleDetail('RECIPIENT_IS_CONTRACT', flags.some(Boolean)));
  }

  if (recipients.length > 0) {
    const totalAmount = recipients.reduce((sum, r) => {
      try {
        return sum + BigInt(r.amount);
      } catch {
        return sum;
      }
    }, BigInt(0));

    ruleDetails.push(ruleDetail('OUTLIER_AMOUNT', checkOutlierAmount(totalAmount.toString(), historicalMedian)));
  }

  return riskResult(ruleDetails);
}
