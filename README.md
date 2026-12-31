<div align="center">
  <img src="public/SAYDEX_logo.svg" alt="Saydex" width="320" />
  <p><strong>Swap, bridge and send from your own wallet.</strong></p>
  <p><a href="https://www.saydex.site">saydex.site</a> · <a href="https://www.saydex.site/docs">Docs</a> · <a href="https://x.com/SaydexProtocol">X</a></p>
</div>

Saydex is a website that prepares transactions. Your wallet signs them, and public contracts carry them out. Saydex never holds your funds.

## What is ours

| Part | What it does | Where |
| :--- | :--- | :--- |
| **Saydex Route** | Asks every pool for a pair, and paths with one token in between, and takes the one that pays the most | `src/services/uniswapV3Service.ts` |
| **SaydexRouter** | Passes swaps on Ink and bridges out of Ink to Relay. No owner, no fee, no upgrades | `contracts/contracts/SaydexRouter.sol`, live on Ink at `0xecd91d71224b90a6505d98352bbe44e7c6114e41` |
| **Saydex Pools** | Our own pool contracts, built from Uniswap V3's open source code | GIWA Sepolia (test network) |

## What we build on

- **Uniswap V3** holds the pools Saydex Route trades in on the main networks.
- **Relay** carries out bridge transfers, and swaps on Ink.

The review shows which contracts a swap uses before you sign. All addresses are in the [docs](https://www.saydex.site/docs/contracts). Saydex is not affiliated with Uniswap Labs or Relay.

## Security

- A contract may take only the amount of the trade. Saydex asks for no unlimited approvals.
- Every swap has a minimum you receive and a deadline.
- Transactions are tested on the network before the wallet opens.
- **Neither the website nor the contracts have been audited.** Do not trade more than you can afford to lose.

Found a weakness? See [SECURITY.md](SECURITY.md).

## Run it locally

Needs [Node.js](https://nodejs.org/) 20 or later.

```bash
git clone https://github.com/Sayed01740/Saydex.git
cd Saydex
npm install
npm run dev      # http://localhost:3000
npm test         # checks for amounts, prices and response headers
npm run build    # production files in dist/
```

It works with public network nodes. To use your own, copy `.env.example` to `.env.local`.

Every push to `main` goes live through Cloudflare.

## License

[MIT](LICENSE). Files that carry their own license header keep that license.
