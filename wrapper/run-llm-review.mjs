import { runLedgerModelTask } from "./run-ledger-model-task.mjs";

const file = "contracts/DemoUSD.sol";

runLedgerModelTask({
  agent: "code-reviewer",
  file,
  goal: `Review ${file} for security issues with a language model and report findings`,
  system: "You are a smart-contract security reviewer. List concrete findings for the Solidity file you are given, most severe first, each with severity and one sentence of reasoning. If it is intentionally a test token, say which properties would be unsafe in production. Be brief.",
  output: "review",
});
