// The EIP-191 signing payload includes the exact text, casing and line breaks.
export function signInMessage(address, issuedAt) {
  return `SafeReceipt sign-in\nAddress: ${address.toLowerCase()}\nIssued at: ${issuedAt}\n\nThis lets the SafeReceipt agent use its language model for you. It costs no gas.`;
}

export function traceUploadMessage(chainId, receiptId, traceHash) {
  return `SafeReceipt trace upload\nChain: ${chainId}\nReceipt: ${receiptId}\nTrace hash: ${traceHash.toLowerCase()}`;
}
