// Assemble the standalone SDK from the wrapper and shared protocol sources.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..");
const WRAPPER = join(PKG, "..", "..", "wrapper");
const PROTOCOL = join(PKG, "..", "..", "frontend", "protocol");
const WRAPPER_FILES = ["accountability.mjs", "abi.mjs", "ledger.mjs", "hosted.mjs", "verify.mjs", "verify-cli.mjs", "deployments.json", "registry.json", "test-vectors.json"];

const PROTOCOL_FILES = ["policy.mjs", "policy.d.mts", "canonicalize.mjs", "signedMessages.mjs", "signedMessages.d.mts"];

const LIB = join(PKG, "lib");
rmSync(LIB, { recursive: true, force: true });
mkdirSync(LIB);
for (const f of WRAPPER_FILES) copyFileSync(join(WRAPPER, f), join(LIB, f));
for (const f of PROTOCOL_FILES) copyFileSync(join(PROTOCOL, f), join(LIB, f));

// npm ships a LICENSE only from the package root.
copyFileSync(join(PKG, "..", "..", "LICENSE"), join(PKG, "LICENSE"));
