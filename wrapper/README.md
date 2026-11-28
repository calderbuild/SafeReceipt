# wrapper -- agent fleet accountability layer

Wraps a unit of agent work in the commit-reveal flow against `ActionRegistry.sol`.
Turns "the agent says it did X" into "here is the on-chain, independently
verifiable record of what it declared and what it produced."

## Files

| File                    | What it is                                                                                                                                                                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `canonicalize.mjs`      | Trace and intent hashing shared with the browser. Implementation in `frontend/protocol/canonicalize.mjs`.                                                        |
| `policy.mjs`            | Wrapper entry for the shared trace scorer. Rules for scope creep, budget overruns, errors and empty traces live in [the protocol module](../frontend/protocol/policy.mjs). |
| `abi.mjs` | Loads the ABIs, enums and public network metadata from `registry.json`, and the deployed addresses from `deployments.json`. The SDK honors `RPC_URL` for its transport. |
| `accountability.mjs`    | `AccountabilityClient`: `beginAction` (commit intent on-chain) / `emit` (append PipelineEvent) / `endAction({ policyResult, publish })` (hash the trace, publish it, and only then link the outcome on-chain).                          |
| `ledger.mjs`            | `ledgerPublisher`: commits the trace to a local accountability-ledger clone (its own git identity), pushes, and waits until the raw URL serves the same hash. `verifyAgainstChain`: the third-party check.                              |
| `register-agents.mjs`   | Registers three agent identities (doc-researcher, code-reviewer, security-scanner) on `AgentIdentityRegistry`.                                                                                                                          |
| `run-example.mjs`       | VERIFIED path. The wrapper itself runs `npm run test` under the code-reviewer identity; a failed run fires ERROR_STAGE and lands MISMATCH.                                                                                              |
| `run-mismatch-demo.mjs` | Staged MISMATCH path. Declared scope is `docs/`; the script also reads the files in `test/` and records their real paths, so SCOPE_CREEP fires. The overstep is scripted; the reads and the detection are real.                         |
| `run-participant-review.mjs` | One real LLM review from any wallet (Paid Gemini when `GEMINI_API_KEY` is set, falling back to DeepSeek via `DEEPSEEK_API_KEY`), hosted trace, default `NETWORK=bot`. Registers an agent unless `AGENT_ID` is set; `REVIEW_FILE` and `AGENT_NAME` pick the task. `PRIVATE_KEY` and `GEMINI_API_KEY` / `DEEPSEEK_API_KEY` from the environment. Used for BOT Chain receipt 10. |

After editing either registry file by hand, run `node scripts/sync-registry.cjs` from the repository root to refresh the Vercel snapshot. The V2 deployment script runs this step automatically.

PipelineEvent shape (`{stage, message, progress, data, timestamp}`) is ported
from `agentcut/backend/pipeline.py`.

## As a package

`packages/client/` ships these modules as `@safereceipt/client` (not on npm yet): `npm pack` there copies them into `lib/`. Edit them here; this folder stays the source.

## Run

```bash
# run from the repo root (.env there must have PRIVATE_KEY); Node 18
export NETWORK=monad LEDGER_DIR=../accountability-ledger   # a clone you can push to
node wrapper/register-agents.mjs     # one-time: register the three agents
node wrapper/run-example.mjs         # VERIFIED path
node wrapper/run-mismatch-demo.mjs   # staged MISMATCH path
```

Each run: commits intent on-chain, runs the action, publishes the trace to
`traces/v2.1/` (Monad; other networks use `traces/v2.1-<network>/`, since receipt ids restart per registry) in the
[accountability-ledger](https://github.com/calderbuild/accountability-ledger)
repo, links the outcome on-chain once the trace is readable, then re-fetches the
published trace and recomputes the hash to confirm it matches the chain.
Traces are public and unredacted.

## Trust boundary

See [`../docs/ACCOUNTABILITY.md`](../docs/ACCOUNTABILITY.md). Short version: the
chain timestamps the result immutably and makes the trace tamper-evident; it
does not attest that the trace is a truthful account of what the agent did.
