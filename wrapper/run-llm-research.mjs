import { runLedgerModelTask } from "./run-ledger-model-task.mjs";

const file = "docs/ACCOUNTABILITY.md";

runLedgerModelTask({
  agent: "doc-researcher",
  file,
  goal: `Summarize ${file} for a new reader with a language model: what it proves and what it does not`,
  system: "You are a technical writer. Summarize the document you are given for a reader who has never heard of the project: in plain language, list what it proves and what it does not prove. Do not add claims the document does not make. Be brief.",
  output: "summary",
});
