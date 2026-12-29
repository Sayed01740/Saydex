/**
 * Saydex's own contract on each network (contracts/contracts/SaydexRouter.sol). It passes a trade on to Relay.
 * A network without an entry calls Relay directly.
 */
export const SAYDEX_ROUTERS: Record<number, string | undefined> = {
  57073: '0xecd91d71224b90a6505d98352bbe44e7c6114e41', // Ink
};

/** The Relay contracts the router was deployed with. It refuses every other one. */
export const ROUTER_TARGETS: Record<number, string[]> = {
  57073: [
    '0x0729e2a4716d9f7dd17858d5d504426d228697f7',
    '0x5567954cd026cebfe486062cb75848e0f1c12e58',
    '0x4cd00e387622c35bddb9b4c962c136462338bc31',
  ],
};
