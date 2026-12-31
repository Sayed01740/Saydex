import { expect } from "chai";
import { ethers, network } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { Addresses, deployPools, WETH } from "../lib/saydexPools";

// These run on a local copy of Ink with its real WETH and USDT0. Nothing is sent to Ink.
const INK_RPC = process.env.INK_RPC_URL || "https://rpc-gel.inkonchain.com";
const USDT0 = "0x0200C29006150606B650577BBE7B6248F58470c1";
const POOL_CODE_HASH = "0xe34f199b19b2b4f47f68442619d555527d244f78a3297ea89325f843f87b8b54";
const FEE = 3000;
const MAX = 2n ** 128n - 1n;

const poolAbi = require("@uniswap/v3-core/artifacts/contracts/UniswapV3Pool.sol/UniswapV3Pool.json").abi;
const factoryAbi = require("@uniswap/v3-core/artifacts/contracts/UniswapV3Factory.sol/UniswapV3Factory.json").abi;
const routerAbi = require("@uniswap/swap-router-contracts/artifacts/contracts/SwapRouter02.sol/SwapRouter02.json").abi;
const quoterAbi = require("@uniswap/swap-router-contracts/artifacts/contracts/lens/QuoterV2.sol/QuoterV2.json").abi;
const erc20 = [
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function deposit() payable",
];

const sqrt = (n: bigint) => {
  let x = n, y = (x + 1n) / 2n;
  while (y < x) [x, y] = [y, (y + n / y) / 2n];
  return x;
};
/** The price of 1 ETH = 3000 USDT0, the way a pool stores it. USDT0 is token0. */
const SQRT_PRICE = sqrt((10n ** 18n * 2n ** 192n) / (3000n * 10n ** 6n));
const deadline = async () => (await ethers.provider.getBlock("latest"))!.timestamp + 600;

async function giveUsdt(to: string, amount: bigint) {
  const usdt = new ethers.Contract(USDT0, erc20, ethers.provider);
  for (const slot of [51, 0, 1, 2, 3, 4, 5, 9]) {
    const key = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [to, slot]));
    const before = await ethers.provider.getStorage(USDT0, key);
    await network.provider.send("hardhat_setStorageAt", [USDT0, key, ethers.toBeHex(amount, 32)]);
    if ((await usdt.balanceOf(to)) === amount) return;
    await network.provider.send("hardhat_setStorageAt", [USDT0, key, before]);
  }
  throw new Error("USDT0 balance slot not found");
}

async function setup() {
  const [owner, lp, trader] = await ethers.getSigners();
  const a: Addresses = await deployPools(owner);
  const factory = new ethers.Contract(a.factory, factoryAbi, owner);
  const manager = await ethers.getContractAt("SaydexPositionManager", a.positionManager, lp);
  const router = new ethers.Contract(a.swapRouter02, routerAbi, trader);
  const quoter = new ethers.Contract(a.quoterV2, quoterAbi, trader);
  const usdt = new ethers.Contract(USDT0, erc20, lp);
  const weth = new ethers.Contract(WETH, erc20, lp);

  await giveUsdt(lp.address, 300_000n * 10n ** 6n);
  await giveUsdt(trader.address, 10_000n * 10n ** 6n);
  await (weth.deposit as any)({ value: ethers.parseEther("100") });
  await manager.createAndInitializePoolIfNecessary(USDT0, WETH, FEE, SQRT_PRICE);
  await usdt.approve(a.positionManager, ethers.MaxUint256);
  await weth.approve(a.positionManager, ethers.MaxUint256);
  await manager.mint({
    token0: USDT0, token1: WETH, fee: FEE, tickLower: 190_200, tickUpper: 202_200,
    amount0Desired: 300_000n * 10n ** 6n, amount1Desired: ethers.parseEther("100"),
    amount0Min: 0, amount1Min: 0, recipient: lp.address, deadline: await deadline(),
  });
  const pool = new ethers.Contract(await factory.getPool(USDT0, WETH, FEE), poolAbi, owner);
  return { a, owner, lp, trader, factory, manager, router, quoter, usdt, weth, pool };
}

/** Sells ETH for USDT0 as the trader. */
const sellEth = async (s: Awaited<ReturnType<typeof setup>>, amountIn: bigint, amountOutMinimum = 0n) =>
  s.router.exactInputSingle(
    { tokenIn: WETH, tokenOut: USDT0, fee: FEE, recipient: s.trader.address, amountIn, amountOutMinimum, sqrtPriceLimitX96: 0 },
    { value: amountIn }
  );

const card = (uri: string) => {
  const json = JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString());
  return { ...json, svg: Buffer.from(json.image.split(",")[1], "base64").toString() };
};

describe("Saydex pools on a copy of Ink", function () {
  this.timeout(120_000);

  before(async () => {
    const latest = Number(await new ethers.JsonRpcProvider(INK_RPC).getBlockNumber());
    await network.provider.send("hardhat_reset", [{ forking: { jsonRpcUrl: INK_RPC, blockNumber: latest - 20 } }]);
  });

  it("creates pools where the routers look for them, owned by the deployer", async () => {
    const { a, owner, factory, pool } = await loadFixture(setup);
    const salt = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "uint24"], [USDT0, WETH, FEE]));
    expect(await pool.getAddress()).to.equal(ethers.getCreate2Address(a.factory, salt, POOL_CODE_HASH));
    expect(await factory.owner()).to.equal(owner.address);
    expect(await pool.liquidity()).to.be.greaterThan(0n);
  });

  it("gives the provider a Saydex NFT", async () => {
    const { manager, lp } = await loadFixture(setup);
    expect(await manager.name()).to.equal("Saydex Positions");
    expect(await manager.symbol()).to.equal("SAYDEX-POS");
    expect(await manager.ownerOf(1)).to.equal(lp.address);
    const { name, svg } = card(await manager.tokenURI(1));
    expect(name).to.match(/^Saydex .+\/WETH 0\.3% #1$/);
    expect(svg).to.contain("190200 to 202200").and.not.match(/uniswap/i);
  });

  it("keeps a hostile token symbol out of the card", async () => {
    const { manager, lp, a } = await loadFixture(setup);
    const token = await (await ethers.getContractFactory("HostileSymbolToken", lp)).deploy();
    const address = await token.getAddress();
    await token.approve(a.positionManager, ethers.MaxUint256);
    const [token0, token1] = BigInt(address) < BigInt(WETH) ? [address, WETH] : [WETH, address];
    await manager.createAndInitializePoolIfNecessary(token0, token1, 500, 2n ** 96n);
    // Only the hostile token is needed when the range is on its side of the price.
    const above = token0 === address;
    await manager.mint({
      token0, token1, fee: 500, tickLower: above ? 100 : -200, tickUpper: above ? 200 : -100,
      amount0Desired: above ? 10n ** 18n : 0n, amount1Desired: above ? 0n : 10n ** 18n,
      amount0Min: 0, amount1Min: 0, recipient: lp.address, deadline: await deadline(),
    });
    const { name, svg } = card(await manager.tokenURI(2));
    expect(name).to.contain("scriptx").and.contain("0.05%");
    expect(name + svg).to.not.contain("<script");
  });

  it("swaps both ways for exactly the quoted amount", async () => {
    const s = await loadFixture(setup);
    const quote = async (tokenIn: string, tokenOut: string, amountIn: bigint) =>
      (await s.quoter.quoteExactInputSingle.staticCall({ tokenIn, tokenOut, amountIn, fee: FEE, sqrtPriceLimitX96: 0 }))[0];

    const oneEth = ethers.parseEther("1");
    const usdtOut = await quote(WETH, USDT0, oneEth);
    expect(usdtOut).to.be.within(2_950n * 10n ** 6n, 3_000n * 10n ** 6n);
    const usdtBefore = await s.usdt.balanceOf(s.trader.address);
    await sellEth(s, oneEth, usdtOut);
    expect((await s.usdt.balanceOf(s.trader.address)) - usdtBefore).to.equal(usdtOut);

    const usdtIn = 1_000n * 10n ** 6n;
    const wethOut = await quote(USDT0, WETH, usdtIn);
    await (s.usdt.connect(s.trader) as any).approve(s.a.swapRouter02, usdtIn);
    await s.router.exactInputSingle({
      tokenIn: USDT0, tokenOut: WETH, fee: FEE, recipient: s.trader.address, amountIn: usdtIn, amountOutMinimum: wethOut, sqrtPriceLimitX96: 0,
    });
    expect(await s.weth.balanceOf(s.trader.address)).to.equal(wethOut);
  });

  it("cancels a swap that would pay less than the minimum", async () => {
    const s = await loadFixture(setup);
    await expect(sellEth(s, ethers.parseEther("1"), 3_001n * 10n ** 6n)).to.be.revertedWith("Too little received");
  });

  it("pays Saydex a fifth of the fee and the provider the rest", async () => {
    const s = await loadFixture(setup);
    await s.pool.setFeeProtocol(5, 5);
    const amountIn = ethers.parseEther("10");
    await sellEth(s, amountIn);
    const fee = (amountIn * 3n) / 1000n;

    const { token1: saydex } = await s.pool.protocolFees();
    expect(saydex).to.be.closeTo(fee / 5n, 2n);
    const wallet = ethers.Wallet.createRandom().address;
    await s.pool.collectProtocol(wallet, MAX, MAX);
    expect(await s.weth.balanceOf(wallet)).to.be.closeTo(saydex, 1n);

    const before = await s.weth.balanceOf(s.lp.address);
    await s.manager.collect({ tokenId: 1, recipient: s.lp.address, amount0Max: MAX, amount1Max: MAX });
    expect((await s.weth.balanceOf(s.lp.address)) - before).to.be.closeTo((fee * 4n) / 5n, 2n);
  });

  it("lets only the owner control fees, and nobody else touch a position", async () => {
    const s = await loadFixture(setup);
    const pool = s.pool.connect(s.trader) as any;
    await expect(pool.setFeeProtocol(5, 5)).to.be.reverted;
    await expect(pool.collectProtocol(s.trader.address, MAX, MAX)).to.be.reverted;
    await expect((s.factory.connect(s.trader) as any).setOwner(s.trader.address)).to.be.reverted;
    for (const other of [s.trader, s.owner]) {
      await expect(
        s.manager.connect(other).decreaseLiquidity({ tokenId: 1, liquidity: 1, amount0Min: 0, amount1Min: 0, deadline: await deadline() })
      ).to.be.revertedWith("Not approved");
    }
  });

  it("returns the whole deposit when the provider leaves", async () => {
    const s = await loadFixture(setup);
    const { liquidity } = await s.manager.positions(1);
    const held = [await s.usdt.balanceOf(await s.pool.getAddress()), await s.weth.balanceOf(await s.pool.getAddress())];
    const before = [await s.usdt.balanceOf(s.lp.address), await s.weth.balanceOf(s.lp.address)];
    await s.manager.decreaseLiquidity({ tokenId: 1, liquidity, amount0Min: 0, amount1Min: 0, deadline: await deadline() });
    await s.manager.collect({ tokenId: 1, recipient: s.lp.address, amount0Max: MAX, amount1Max: MAX });
    expect((await s.usdt.balanceOf(s.lp.address)) - before[0]).to.be.closeTo(held[0], 2n);
    expect((await s.weth.balanceOf(s.lp.address)) - before[1]).to.be.closeTo(held[1], 2n);
  });
});
