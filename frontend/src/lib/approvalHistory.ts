import { isUnlimitedAmount } from './intentParser';

interface Approval {
  token: string;
  spender: string;
  amount?: string; // Older records predate amount tracking.
  timestamp: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const historyKey = (userAddress: string) => `safereceipt:approvals:${userAddress}`;

function readApprovals(userAddress: string): Approval[] {
  const stored = localStorage.getItem(historyKey(userAddress));
  return stored ? JSON.parse(stored) : [];
}

export function recordApproval(token: string, spender: string, userAddress: string, amount?: string): void {
  try {
    const approvals = readApprovals(userAddress);
    approvals.push({ token, spender, amount, timestamp: Date.now() });
    const cutoff = Date.now() - 30 * DAY_MS;
    localStorage.setItem(historyKey(userAddress), JSON.stringify(approvals.filter(a => a.timestamp > cutoff)));
  } catch (error) {
    console.error('Failed to record approval:', error);
  }
}

export function hasRecentApproval(userAddress: string, token: string, spender: string): boolean {
  if (!userAddress) return false;
  try {
    const cutoff = Date.now() - DAY_MS;
    return readApprovals(userAddress).some(a =>
      a.token.toLowerCase() === token.toLowerCase() &&
      a.spender.toLowerCase() === spender.toLowerCase() &&
      a.timestamp > cutoff
    );
  } catch {
    return false;
  }
}

/** Upper median of the token's finite allowances, once three samples are available. */
export function approvalMedian(userAddress: string, token: string): string | undefined {
  if (!userAddress) return undefined;
  try {
    const amounts = readApprovals(userAddress)
      .filter(a => a.token.toLowerCase() === token.toLowerCase() && a.amount && !isUnlimitedAmount(a.amount))
      .map(a => BigInt(a.amount!))
      .sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
    if (amounts.length < 3) return undefined;
    return amounts[Math.floor(amounts.length / 2)].toString();
  } catch {
    return undefined;
  }
}
