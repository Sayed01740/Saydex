/**
 * Saydex pools on Ink.
 *   npm run deploy:ink              shows the cost and sends nothing
 *   CONFIRM_DEPLOY=yes, same command   deploys with PRIVATE_KEY from contracts/.env
 * The deploying wallet becomes the owner of the factory: it alone can switch on and collect the protocol fee.
 */
import * as fs from "fs";
import * as path from "path";
import { ethers } from "hardhat";
import { ContractFactory, Transaction } from "ethers";
import { Addresses, deployPools, poolSteps, WETH } from "../lib/saydexPools";

const FILE = path.join(__dirname, "../deployments/ink.json");
const PLACEHOLDER = "0x000000000000000000000000000000000000dEaD";
const L1_FEE_ORACLE = "0x420000000000000000000000000000000000000F";

async function estimate(done: Addresses): Promise<bigint> {
  const { maxFeePerGas, gasPrice } = await ethers.provider.getFeeData();
  const price = gasPrice ?? maxFeePerGas!;
  const oracle = new ethers.Contract(L1_FEE_ORACLE, ["function getL1Fee(bytes) view returns (uint256)"], ethers.provider);
  const known: Addresses = new Proxy({ ...done }, { get: (t, k: string) => t[k] || PLACEHOLDER });
  const costs = await Promise.all(
    (await poolSteps())
      .filter((s) => !done[s.name])
      .map(async (s) => {
        const { data } = await new ContractFactory(s.artifact.abi, s.artifact.bytecode).getDeployTransaction(...s.args(known));
        const gas = await ethers.provider.estimateGas({ data });
        const raw = Transaction.from({ type: 2, chainId: 57073, nonce: 0, gasLimit: gas, maxFeePerGas: price, data }).unsignedSerialized;
        const l1: bigint = await oracle.getL1Fee(raw);
        console.log(`  ${s.name.padEnd(20)} ${gas.toString().padStart(8)} gas  ${ethers.formatEther(gas * price + l1)} ETH`);
        return gas * price + l1;
      })
  );
  return costs.reduce((a, b) => a + b, 0n);
}

async function main() {
  const { chainId } = await ethers.provider.getNetwork();
  if (chainId !== 57073n) throw new Error(`Expected Ink (57073), got ${chainId}`);
  if ((await ethers.provider.getCode(WETH)) === "0x") throw new Error("WETH was not found on this network");

  const done: Addresses = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")).contracts : {};
  console.log("Cost at the current gas price:");
  const total = await estimate(done);
  console.log(`  Total ${ethers.formatEther(total)} ETH`);

  if (process.env.CONFIRM_DEPLOY !== "yes") {
    console.log("Nothing was sent. Set CONFIRM_DEPLOY=yes to deploy.");
    return;
  }
  const [signer] = await ethers.getSigners();
  if (!signer) throw new Error("Set PRIVATE_KEY in contracts/.env");
  const balance = await ethers.provider.getBalance(signer.address);
  if (balance < total * 2n) throw new Error(`${signer.address} holds ${ethers.formatEther(balance)} ETH. Keep at least twice the total.`);

  const save = (contracts: Addresses) => {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify({ chainId: 57073, deployer: signer.address, weth: WETH, contracts }, null, 2) + "\n");
  };
  console.log(await deployPools(signer, done, save));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
