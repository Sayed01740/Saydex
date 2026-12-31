import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import * as dotenv from "dotenv";

dotenv.config();

const accounts = process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [];

const config: HardhatUserConfig = {
  solidity: {
    compilers: [
      {
        version: "0.7.6",
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
          metadata: {
            bytecodeHash: "none",
          },
        },
      },
    ],
    overrides: {
      "contracts/SaydexRouter.sol": {
        version: "0.8.30",
        settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 } },
      },
      // The settings Uniswap built the original with. They keep the contract under the size limit.
      "contracts/pools/SaydexPositionManager.sol": {
        version: "0.7.6",
        settings: { evmVersion: "istanbul", optimizer: { enabled: true, runs: 2000 }, metadata: { bytecodeHash: "none" } },
      },
    },
  },
  networks: {
    // Lets the tests run on a local copy of Ink.
    hardhat: { chains: { 57073: { hardforkHistory: { cancun: 0 } } } },
    ink: {
      url: process.env.INK_RPC_URL || "https://rpc-gel.inkonchain.com",
      chainId: 57073,
      accounts: accounts,
    },
    giwaSepolia: {
      url: process.env.GIWA_RPC_URL || "https://sepolia-rpc.giwa.io",
      chainId: 91342,
      accounts: accounts,
    },
    arcMainnet: {
      url: process.env.ARC_MAINNET_RPC_URL || "https://rpc.mainnet.arc.io",
      chainId: 5042,
      accounts: accounts,
    },
    arcTestnet: {
      url: process.env.ARC_TESTNET_RPC_URL || "https://rpc.testnet.arc.network",
      chainId: 5042002,
      accounts: accounts,
    },
  },
  etherscan: {
    apiKey: {
      giwaSepolia: process.env.ETHERSCAN_API_KEY || "giwa",
      arcMainnet: process.env.ARC_EXPLORER_API_KEY || "arc",
      arcTestnet: process.env.ARC_EXPLORER_API_KEY || "arc",
    },
    customChains: [
      {
        network: "giwaSepolia",
        chainId: 91342,
        urls: {
          apiURL: "https://sepolia-explorer.giwa.io/api",
          browserURL: "https://sepolia-explorer.giwa.io",
        },
      },
      {
        network: "arcMainnet",
        chainId: 5042,
        urls: {
          apiURL: "https://explorer.arc.io/api",
          browserURL: "https://explorer.arc.io",
        },
      },
      {
        network: "arcTestnet",
        chainId: 5042002,
        urls: {
          apiURL: "https://testnet.arcscan.app/api",
          browserURL: "https://testnet.arcscan.app",
        },
      },
    ],
  },
  sourcify: {
    enabled: false,
  },
};

export default config;
