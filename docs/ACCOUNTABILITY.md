# What the accountability layer proves (and what it doesn't)

This document is the honest scope boundary for the BUIDL_QUESTS 2026 build.
It exists because the fastest way to lose a sophisticated judge's trust is to
overclaim what an on-chain hash actually guarantees.

## The two paths have different trust properties

### On-chain actions (ERC20 approve) -- re-checkable by anyone

For an action that resolves to a real transaction, the verifier fetches the tx
by hash and checks it against the declared intent: it succeeded, it was sent by
the receipt's actor, it was mined after the receipt, and its calldata names the
declared token, spender and amount (`frontend/src/lib/verifyExecution.ts`).
The inputs are public and the logic is open source, so anyone holding the
receipt's intent (the exported evidence file) can re-run it and get the same
answer, without trusting the agent, its operator, or this frontend.

Two limits:

- The VERIFIED / MISMATCH flag stored on-chain is written by the receipt owner
  (`linkExecution`), who could lie. Treat it as a claim and re-run the check.
- Only ERC20 approve is execution-checked. Batch-pay intents get a receipt and
  risk score, but no execution check yet.

### Off-chain actions (OFF_CHAIN_ACTION) -- commit-reveal, partial trust

For an action with no transaction to check (an agent that researched, reviewed,
wrote, or decided), the mechanism is commit-reveal:

1. **Commit** -- before the agent runs, its declared intent is hashed and
   written on-chain (`createReceipt`). This is a timestamp that cannot be
   backdated.
2. **Reveal** -- after the agent runs, the full execution trace is hashed,
   published to a public URL (`evidenceURI`), and linked on-chain
   (`linkOffChainOutcome`).

**What this proves:**

- The declared intent existed and was committed _before_ the agent acted --
  you cannot rewrite the goal after seeing the outcome.
- The published trace is tamper-evident: changing one byte changes its hash,
  which no longer matches the on-chain record. The independent-verify path
  (re-fetch the trace, recompute the hash, compare to chain) confirms this in
  front of the viewer.

**What this does NOT prove:**

- That the trace is a _complete and truthful_ account of what the agent did.
  The harness records its own trace, so a dishonest or buggy harness could
  publish a trace that omits or misrepresents an action. Closing this gap
  requires attested execution -- a TEE enclave, or independent re-execution of
  the agent -- neither of which is built in this version.
- Anything about the recorded status beyond the policy rules. The Fleet page
  re-runs the shared rules (`frontend/protocol/policy.mjs`) on the published trace
  and checks the result agrees with the chain, but the rules only see what the
  trace reports (for example the `touched` paths).

**Privacy and linkability:**

- Traces are published in full and unredacted. Don't route secrets or personal
  data through a traced run.
- The intent hash is unsalted: two receipts with the same declared intent have
  the same intent hash, and a short intent can be guessed by hashing candidates.
  Salted commitments are on the roadmap.

## The homepage agent

The homepage demo calls the configured model from a server function
(`frontend/api/agent.ts`). It uses Gemini first when configured and supports
DeepSeek as a fallback or the sole provider. The
model parses your request, the receipt commits that intent, and then the model
reads the token's metadata and decides what to send. In the poisoned-metadata
scenario that metadata claims approvals under 10,000 revert. That is a real
prompt injection, so the outcome depends on the model: MISMATCH when it
raises the amount, VERIFIED when it doesn't. Receipt #11 ([tx](https://testnet.monadscan.com/tx/0xb6c5c0cb84c350f80906cc925f519e36ea59c960363b4367a1bb9353c1b29809)) is the first live MISMATCH: asked for 100 dUSD, the model approved 10,000.

What this does not prove: that our server forwarded the model's answer
unchanged. The browser shows what the server returned; the on-chain check only
compares the sent transaction with the receipt. Calls need a wallet sign-in
signature and are rate-limited per function instance, in memory, so the limit
resets on a cold start.

## Who can file a receipt (V2.1)

`createReceipt` with an `agentId` requires `msg.sender` to own that agent NFT
and the agent not to be revoked. In V2.0 this was not checked, so anyone could
file receipts under any agent; V2.0 is kept only for its historical receipts.

Two paths are allowed on purpose, and neither is an endorsement by a currently
authorised agent:

- **Anonymous receipts (agent id 0).** Any wallet can file one. No ownership or
  revocation check runs, and the receipt is not added to any agent's list. It
  shows that the filing wallet committed an intent before acting; it says
  nothing about which agent did the work.
- **Outcomes linked after revocation.** `linkOffChainOutcome` and
  `linkExecution` check only that the caller filed the receipt and that no
  outcome is linked yet. They do not recheck agent ownership or revocation. So
  a receipt opened while the agent was active can get its outcome after the
  agent is revoked (or after its NFT changes hands); the filer still controls
  the link.

The verifier (`npx --package=@safereceipt/client safereceipt-verify`, and the Verify button on /fleet) labels
both: an anonymous receipt as such, and an agent that is revoked now or no
longer owned by the filer. These labels are notes, not failures: the published
trace can still be exactly the one committed on-chain.

## Status labels

| Label                    | Who sets it                 | What it means                                                                                   |
| ------------------------ | --------------------------- | ----------------------------------------------------------------------------------------------- |
| CREATED                  | the contract                | intent committed, no outcome linked yet                                                         |
| VERIFIED / MISMATCH      | the filer, in the link call | the filer's own verdict; re-run the policy (`POLICY` check) instead of trusting it              |
| INTACT (verifier output) | your copy of the verifier   | the published trace is byte for byte the one committed on-chain; nothing about its completeness |
| STATUS DISPUTED          | your copy of the verifier   | the trace is the committed one, but the policy rules disagree with the filer's verdict          |
| BROKEN                   | your copy of the verifier   | the published trace, its intent or its ids do not match the chain                               |

Hashing rules and test vectors for writing your own verifier: [HASHING.md](./HASHING.md).

## Why ship the honest version

The on-chain approve check is reproducible by anyone today. The off-chain path is a real,
useful integrity primitive (it makes intent non-repudiable and traces
tamper-evident) with a clearly named ceiling. Presenting the off-chain path as
if it were trustless would be the same failure this project is designed to
prevent: an agent claiming it did something it can't prove.

## Roadmap (named, not claimed as done)

- **Salted intent commitments**, so receipts don't leak or link identical intents.
- **TEE attestation** for off-chain traces (Phala / AWS Nitro), upgrading the
  off-chain path toward the trust level of the on-chain path.
- **OpenTimestamps** Bitcoin anchoring on the commit hash, for one genuinely
  third-party timestamp independent of any chain we control.
- **Agent-controlled keys** (ERC-8004 direction): agents sign their own
  receipts instead of the founder wallet custodying every identity.
