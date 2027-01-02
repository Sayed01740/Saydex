# Security

## Report a weakness

Please tell us privately, before you publish it. Send a direct message to [@SaydexProtocol](https://x.com/SaydexProtocol) on X.

Do not post the details in a public issue. Include what you found, how to repeat it, and what someone could do with it. Test only with your own wallet and funds.

## In scope

- The website at www.saydex.site and the code in this repository
- `SaydexRouter` on Ink: `0xecd91d71224b90a6505d98352bbe44e7c6114e41`

Uniswap and Relay contracts belong to other teams. Report problems in those to them.

## Quantum computers

| Part | Status |
| :--- | :--- |
| Browser to www.saydex.site | Hybrid post-quantum key exchange (X25519MLKEM768) when the browser supports it |
| Site certificate | Classical ECDSA. Public authorities do not issue post-quantum ones yet |
| Site to network nodes and Relay | Nearly all support X25519MLKEM768. `npm run check:pq` lists those that do not |
| `SaydexRouter` | No owner, admin key or upgrade, so there is no key to break |
| Wallets and transactions | Classical ECDSA, set by each network. Saydex cannot change this |

`npm run check:pq` tests the live connections. It fails if our site loses post-quantum key exchange or accepts TLS 1.2 or older, which cannot have it.

## What we never do

We never write to you first, and never ask for a seed phrase, a private key or a payment.
