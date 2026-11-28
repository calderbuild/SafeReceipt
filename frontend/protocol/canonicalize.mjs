import { ethers } from "ethers";

// Historical SDK and browser receipt bytes. Published vectors live in wrapper/test-vectors.json.
export function sortObjectKeys(obj) {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(sortObjectKeys);
  if (typeof obj !== "object") return obj;

  const sorted = {};
  for (const key of Object.keys(obj).sort()) {
    sorted[key] = sortObjectKeys(obj[key]);
  }
  return sorted;
}

const RUNTIME_FIELDS = new Set(["status", "linkedTxHash", "outcomeHash"]);

export function canonicalize(trace) {
  const stripped = {};
  for (const key of Object.keys(trace)) {
    if (!RUNTIME_FIELDS.has(key)) stripped[key] = trace[key];
  }
  return JSON.stringify(sortObjectKeys(stripped));
}

export function hashTrace(trace) {
  return ethers.keccak256(ethers.toUtf8Bytes(canonicalize(trace)));
}

export function hashIntent(normalizedIntent) {
  return ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(sortObjectKeys(normalizedIntent))));
}
