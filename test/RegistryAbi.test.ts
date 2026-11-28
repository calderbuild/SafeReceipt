import { expect } from "chai";
import { EventFragment, Fragment, FunctionFragment, Interface } from "ethers";
import { artifacts } from "hardhat";
import registry from "../wrapper/registry.json";

describe("V2 SDK registry ABIs", function () {
  const contracts = {
    AgentIdentityRegistry: registry.agentIdentityAbi,
    ActionRegistry: registry.actionRegistryAbi,
  };

  for (const [contract, entries] of Object.entries(contracts)) {
    it(`matches every SDK fragment to the compiled ${contract}`, async function () {
      const artifact = await artifacts.readArtifact(contract);
      const compiled = new Interface(artifact.abi);
      expect(entries).not.to.be.empty;

      for (const entry of entries) {
        const sdk = Fragment.from(entry);
        const signature = sdk.format("sighash");
        if (sdk instanceof FunctionFragment) {
          // Solidity may omit or rename input labels. The signature fixes their types and order.
          const actual = compiled.getFunction(signature);
          expect(actual, signature).not.to.be.null;
          expect(sdk.stateMutability, signature).to.equal(actual!.stateMutability);
          // Fleet and SDK consumers also look up decoded receipt tuple fields by name.
          expect(sdk.outputs.map(output => output.format("full")), signature)
            .to.deep.equal(actual!.outputs.map(output => output.format("full")));
        } else if (sdk instanceof EventFragment) {
          const actual = compiled.getEvent(signature);
          // The full format includes event parameter names, indexing and declaration order.
          expect(sdk.format("full"), signature).to.equal(actual?.format("full"));
        } else {
          throw new Error(`Unexpected SDK fragment: ${entry}`);
        }
      }
    });
  }
});
