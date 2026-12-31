import { ethers, artifacts } from "hardhat";
import { ContractFactory, Signer } from "ethers";

// The pool code itself is Uniswap's own build, byte for byte. The routers find a pool from the hash of that code.
const FactoryArtifact = require("@uniswap/v3-core/artifacts/contracts/UniswapV3Factory.sol/UniswapV3Factory.json");
const SwapRouter02Artifact = require("@uniswap/swap-router-contracts/artifacts/contracts/SwapRouter02.sol/SwapRouter02.json");
const QuoterV2Artifact = require("@uniswap/swap-router-contracts/artifacts/contracts/lens/QuoterV2.sol/QuoterV2.json");
const TickLensArtifact = require("@uniswap/v3-periphery/artifacts/contracts/lens/TickLens.sol/TickLens.json");

export const WETH = "0x4200000000000000000000000000000000000006";

export type Addresses = Record<string, string>;

interface Step {
  name: string;
  artifact: { abi: any; bytecode: string };
  args: (a: Addresses) => unknown[];
}

/** Everything a Saydex pool deployment needs, in order. Later contracts are given the addresses of earlier ones. */
export async function poolSteps(): Promise<Step[]> {
  return [
    { name: "factory", artifact: FactoryArtifact, args: () => [] },
    { name: "positionDescriptor", artifact: await artifacts.readArtifact("SaydexPositionDescriptor"), args: () => [] },
    {
      name: "positionManager",
      artifact: await artifacts.readArtifact("SaydexPositionManager"),
      args: (a) => [a.factory, WETH, a.positionDescriptor],
    },
    {
      name: "swapRouter02",
      artifact: SwapRouter02Artifact,
      // There is no V2 factory.
      args: (a) => [ethers.ZeroAddress, a.factory, a.positionManager, WETH],
    },
    { name: "quoterV2", artifact: QuoterV2Artifact, args: (a) => [a.factory, WETH] },
    { name: "tickLens", artifact: TickLensArtifact, args: () => [] },
  ];
}

/** Deploys what is not in `done` yet. `saved` runs after each contract, so a stopped run can carry on. */
export async function deployPools(signer: Signer, done: Addresses = {}, saved: (a: Addresses) => void = () => {}): Promise<Addresses> {
  const addresses = { ...done };
  for (const step of await poolSteps()) {
    if (addresses[step.name]) {
      if ((await ethers.provider.getCode(addresses[step.name])) === "0x") {
        throw new Error(`${step.name}: there is no contract at ${addresses[step.name]}`);
      }
      continue;
    }
    const contract = await new ContractFactory(step.artifact.abi, step.artifact.bytecode, signer).deploy(...step.args(addresses));
    await contract.waitForDeployment();
    addresses[step.name] = await contract.getAddress();
    saved(addresses);
  }
  return addresses;
}
