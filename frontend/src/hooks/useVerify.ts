import { useState, useCallback, useRef } from 'react';
import { getDigest } from '../lib/storage';
import { computeProofHash } from '../lib/canonicalize';
import { createReceiptRegistryContract, getReadOnlyProvider } from '../lib/contract';
import type { CanonicalDigest } from '../lib/canonicalize';
import { messageOf } from '../lib/errors';

export interface VerificationResult {
  receiptId: string;
  isValid: boolean;
  onChainProofHash: string;
  localProofHash: string;
  digest: CanonicalDigest | null;
  error?: string;
}

export interface UseVerifyReturn {
  verifyProof: (receiptId: string) => Promise<VerificationResult>;
  isVerifying: boolean;
  lastResult: VerificationResult | null;
  error: string | null;
}

async function readProof(receiptId: string): Promise<VerificationResult> {
  const missing = { receiptId, isValid: false, onChainProofHash: '', localProofHash: '', digest: null };
  try {
    const digest = getDigest(receiptId);
    if (!digest) {
      return { ...missing, error: 'Digest not found in local storage. Cannot verify proof without original data.' };
    }

    const localProofHash = computeProofHash(digest);
    const contract = createReceiptRegistryContract(getReadOnlyProvider());
    if (!contract.isDeployed()) {
      return { ...missing, digest, localProofHash, error: 'Contract not deployed. Please deploy the contract first.' };
    }

    const { proofHash: onChainProofHash } = await contract.getReceipt(receiptId);
    const isValid = onChainProofHash.toLowerCase() === localProofHash.toLowerCase();
    return {
      receiptId, isValid, digest, localProofHash, onChainProofHash,
      error: isValid ? undefined : 'Proof hash mismatch. The stored digest does not match the on-chain proof.',
    };
  } catch (error) {
    return { ...missing, error: messageOf(error) || 'Unknown error occurred during verification' };
  }
}

export function useVerify(): UseVerifyReturn {
  const [isVerifying, setIsVerifying] = useState(false);
  const [lastResult, setLastResult] = useState<VerificationResult | null>(null);
  const latest = useRef(0);

  const verifyProof = useCallback(async (receiptId: string) => {
    const request = ++latest.current;
    setIsVerifying(true);
    const result = await readProof(receiptId);
    if (request === latest.current) {
      setLastResult(result);
      setIsVerifying(false);
    }
    return result;
  }, []);

  return { verifyProof, isVerifying, lastResult, error: isVerifying ? null : lastResult?.error ?? null };
}
