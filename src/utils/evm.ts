import { rpcProviderWrapper } from './rpcProviderWrapper';

/** Exact amounts and hand-written ABI encoding, shared by Swap, Send and Pools. No floats touch an amount here. */

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
export const MAX_UINT128 = (1n << 128n) - 1n;
/** Same address on every network Saydex swaps on. */
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';

export const isAddress = (value?: string | null): value is string => /^0x[0-9a-fA-F]{40}$/.test(value || '');
export const isZeroAddress = (value?: string | null) => !value || value.toLowerCase() === ZERO_ADDRESS;
export const sameAddress = (a?: string | null, b?: string | null) => (a || ZERO_ADDRESS).toLowerCase() === (b || ZERO_ADDRESS).toLowerCase();

type TokenRef = { address?: string; chainId?: number };
/** Two tokens are the same only when network and address match. Symbols can be copied by anyone. */
export const sameToken = (a?: TokenRef | null, b?: TokenRef | null) =>
  Boolean(a && b && a.chainId === b.chainId && sameAddress(a.address, b.address));

/** "1.5" to base units. Digits past the token's precision are cut, never rounded up. Null when it is not a plain number. */
export function parseUnits(value: string, decimals: number): bigint | null {
  const text = (value || '').trim();
  if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt((whole || '0') + fraction.slice(0, decimals).padEnd(decimals, '0'));
}

/** Base units to an exact decimal string without trailing zeros. */
export function formatUnits(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals ? digits.slice(-decimals).replace(/0+$/, '') : '';
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Short form for display. Always cut downwards, so it never shows more than there is. */
export function displayUnits(value: bigint, decimals: number, places = 6): string {
  const [whole, fraction = ''] = formatUnits(value, decimals).split('.');
  // Small amounts keep four meaningful digits instead of turning into 0.
  const leadingZeros = fraction.match(/^0*/)![0].length;
  const keep = whole === '0' ? Math.max(places, leadingZeros + 4) : places;
  const cut = fraction.slice(0, keep).replace(/0+$/, '');
  return cut ? `${whole}.${cut}` : whole;
}

// ---------------------------------------------------------------- ABI

export const word = (value: bigint | number) => BigInt.asUintN(256, BigInt(value)).toString(16).padStart(64, '0');
export function addressWord(address: string): string {
  if (!isAddress(address)) throw new Error('That is not a valid address.');
  return address.slice(2).toLowerCase().padStart(64, '0');
}
const strip = (hex: string) => hex.replace(/^0x/, '');
/** The body of a `bytes` value: length, then content padded to whole words. */
export function bytesTail(hex: string): string {
  const body = strip(hex);
  return word(body.length / 2) + body.padEnd(Math.ceil(body.length / 64) * 64, '0');
}
/** A `bytes[]` value: count, offsets, then each item. */
export function bytesArray(items: string[]): string {
  const tails = items.map(bytesTail);
  let offset = items.length * 32;
  let heads = '';
  for (const tail of tails) {
    heads += word(offset);
    offset += tail.length / 2;
  }
  return word(items.length) + heads + tails.join('');
}
export const wordAt = (hex: string, index: number): bigint => {
  const part = strip(hex).slice(index * 64, index * 64 + 64);
  if (part.length !== 64) throw new Error('The network sent an incomplete answer.');
  return BigInt(`0x${part}`);
};
export const addressAt = (hex: string, index: number) => `0x${word(wordAt(hex, index)).slice(24)}`;
export const signedAt = (hex: string, index: number, bits = 256) => BigInt.asIntN(bits, wordAt(hex, index));

/** A `string` answer, or a bytes32 one from old tokens such as MKR. */
export function decodeString(hex: string): string {
  const body = strip(hex);
  const raw = body.length > 64 ? body.slice(128, 128 + Number(wordAt(hex, 1)) * 2) : body;
  const bytes = new Uint8Array((raw.match(/../g) || []).map((b) => parseInt(b, 16)));
  return new TextDecoder().decode(bytes).replace(/\0/g, '').trim();
}

export const encodeTransfer = (to: string, amount: bigint) => `0xa9059cbb${addressWord(to)}${word(amount)}`;
export const encodeApprove = (spender: string, amount: bigint) => `0x095ea7b3${addressWord(spender)}${word(amount)}`;

// ---------------------------------------------------------------- Network reads

export interface CallRequest {
  to: string;
  data: string;
  from?: string;
  value?: string;
}

export const ethCall = (chainId: number, request: CallRequest) => rpcProviderWrapper.call(chainId, request);

/** Runs many reads in one request. A read that reverts comes back as null. */
export async function multicall(chainId: number, calls: { to: string; data: string }[]): Promise<(string | null)[]> {
  if (!calls.length) return [];
  // aggregate3((address target, bool allowFailure, bytes callData)[])
  const items = calls.map((c) => addressWord(c.to) + word(1) + word(96) + bytesTail(c.data));
  let offset = items.length * 32;
  let heads = '';
  for (const item of items) {
    heads += word(offset);
    offset += item.length / 2;
  }
  const data = `0x82ad56cb${word(32)}${word(items.length)}${heads}${items.join('')}`;
  const result = strip(await ethCall(chainId, { to: MULTICALL3, data }));
  const at = (byte: number) => Number(BigInt(`0x${result.slice(byte * 2, byte * 2 + 64)}`));
  if (result.length < 128 || at(32) !== calls.length) throw new Error('The network sent an incomplete answer.');
  return calls.map((_, i) => {
    const item = 64 + at(64 + i * 32);
    const ok = at(item) === 1;
    const body = item + at(item + 32);
    const hex = result.slice((body + 32) * 2, (body + 32 + at(body)) * 2);
    return ok && hex ? `0x${hex}` : null;
  });
}

export async function getNativeBalance(chainId: number, owner: string): Promise<bigint> {
  return BigInt(await rpcProviderWrapper.execute<string>(chainId, 'eth_getBalance', [owner, 'latest']));
}

/** The exact balance, in base units. */
export async function getBalance(chainId: number, token: string, owner: string): Promise<bigint> {
  if (isZeroAddress(token)) return getNativeBalance(chainId, owner);
  return wordAt(await ethCall(chainId, { to: token, data: `0x70a08231${addressWord(owner)}` }), 0);
}

export async function getAllowance(chainId: number, token: string, owner: string, spender: string): Promise<bigint> {
  return wordAt(await ethCall(chainId, { to: token, data: `0xdd62ed3e${addressWord(owner)}${addressWord(spender)}` }), 0);
}

export async function isContract(chainId: number, address: string): Promise<boolean> {
  const code = await rpcProviderWrapper.execute<string>(chainId, 'eth_getCode', [address, 'latest']);
  return Boolean(code && code !== '0x');
}

/** Name, symbol and decimals as the token contract itself reports them. Null when there is no ERC-20 there. */
export async function readTokenMetadata(chainId: number, address: string) {
  const [symbol, name, decimals, supply] = await multicall(
    chainId,
    ['0x95d89b41', '0x06fdde03', '0x313ce567', '0x18160ddd'].map((data) => ({ to: address, data }))
  );
  if (!symbol || !decimals || !supply) return null;
  const places = Number(wordAt(decimals, 0));
  if (!(places >= 0 && places <= 36)) return null;
  const text = decodeString(symbol);
  return text ? { symbol: text, name: (name && decodeString(name)) || text, decimals: places } : null;
}

/** Keeps enough of the network's coin to pay for a transaction, with room for the fee to move. */
export async function gasReserve(chainId: number, gasUnits: bigint): Promise<bigint> {
  const price = await rpcProviderWrapper.getGasPrice(chainId);
  if (price === null) throw new Error('Could not read the network fee. Try again.');
  // Layer 2 networks add a separate charge for posting data, which gasPrice does not include.
  const postingFee = [10, 8453, 130, 480, 57073, 7777777, 91342].includes(chainId) ? 5_000_000_000_000n : 0n;
  return (price * gasUnits * 3n) / 2n + postingFee;
}

// ---------------------------------------------------------------- Sending

/** Turns a node's error into something a person can act on. */
export function explainFailure(error: any): string {
  const text = String(error?.message || error || '');
  if (/too little received|insufficient output|price slippage/i.test(text)) return 'The price moved more than your slippage allows. Get a new quote and try again.';
  if (/transaction too old/i.test(text)) return 'The time limit for this transaction ran out. Try again.';
  if (/\bSTF\b|transfer amount exceeds|exceeds balance|exceeds allowance|TRANSFER_FROM_FAILED/i.test(text)) return 'The token could not be moved. Check your balance. Some tokens also block or tax transfers.';
  if (/insufficient funds|OutOfFunds/i.test(text)) return 'There is not enough of the network coin in your wallet for this amount and the network fee.';
  if (/revert/i.test(text)) return 'The network says this transaction would fail, so it was not sent.';
  return 'Could not check this transaction with the network, so it was not sent. Try again.';
}

/** Runs a transaction without sending it. Throws a plain explanation when it would fail. */
export async function simulate(chainId: number, request: CallRequest): Promise<string> {
  try {
    return await ethCall(chainId, request);
  } catch (error) {
    throw new Error(explainFailure(error));
  }
}

export type SendTransaction = (params: {
  to: string;
  data?: string;
  value?: string;
  chainId: number;
  from?: string;
  title?: string;
}) => Promise<{ hash: string }>;

/** Null means it is still waiting, which is not the same as done. Throws when the network rejected it. */
export async function waitForSuccess(chainId: number, hash: string, maxWaitMs = 90_000): Promise<any | null> {
  const receipt = await rpcProviderWrapper.waitForTransactionReceipt(chainId, hash, maxWaitMs);
  if (receipt && BigInt(receipt.status ?? 1) === 0n) {
    throw new Error('The network rejected this transaction. Only the network fee was spent.');
  }
  return receipt;
}

/** Lets a contract take exactly `amount` of a token, no more. Does nothing when it already may. */
export async function ensureAllowance(params: {
  chainId: number;
  token: string;
  symbol: string;
  owner: string;
  spender: string;
  amount: bigint;
  send: SendTransaction;
  onPrompt?: () => void;
}): Promise<void> {
  const { chainId, token, symbol, owner, spender, amount, send, onPrompt } = params;
  const current = await getAllowance(chainId, token, owner, spender);
  if (current >= amount) return;

  const approve = async (value: bigint, title: string) => {
    onPrompt?.();
    const { hash } = await send({ to: token, data: encodeApprove(spender, value), value: '0x0', chainId, from: owner, title });
    if (!(await waitForSuccess(chainId, hash, 120_000))) {
      throw new Error('Your approval is still waiting on the network. Try again once it has gone through.');
    }
  };

  // Tokens such as USDT refuse to change an existing approval until it is back at zero.
  if (current > 0n) {
    const refused = await ethCall(chainId, { from: owner, to: token, data: encodeApprove(spender, amount) }).then(() => false, () => true);
    if (refused) await approve(0n, `Reset ${symbol} approval`);
  }
  await approve(amount, `Approve ${symbol}`);

  // Another node may lag behind the one that confirmed it. A wallet can also let people lower the amount.
  for (let i = 0; i < 10; i++) {
    if ((await getAllowance(chainId, token, owner, spender)) >= amount) return;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`The approved ${symbol} amount is lower than this transaction needs. Try again and approve the full amount.`);
}

// ---------------------------------------------------------------- Receipts

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const WITHDRAWAL = '0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65';

/** What an address really gained of a token, read from the receipt. */
export function receivedFromReceipt(receipt: any, token: string, owner: string): bigint {
  let total = 0n;
  for (const log of receipt?.logs || []) {
    if (!sameAddress(log.address, token) || log.topics?.[0] !== TRANSFER || log.topics.length !== 3) continue;
    const amount = BigInt(log.data);
    if (sameAddress(`0x${log.topics[2].slice(26)}`, owner)) total += amount;
    if (sameAddress(`0x${log.topics[1].slice(26)}`, owner)) total -= amount;
  }
  return total;
}

/** What a contract unwrapped to the network's coin, read from the receipt. */
export function unwrappedFromReceipt(receipt: any, wrapped: string, by: string): bigint {
  return (receipt?.logs || [])
    .filter((l: any) => sameAddress(l.address, wrapped) && l.topics?.[0] === WITHDRAWAL && sameAddress(`0x${l.topics[1].slice(26)}`, by))
    .reduce((sum: bigint, l: any) => sum + BigInt(l.data), 0n);
}

/** The network fee that was really paid, in the network's coin. */
export const feePaid = (receipt: any): bigint =>
  receipt?.gasUsed && receipt?.effectiveGasPrice
    ? BigInt(receipt.gasUsed) * BigInt(receipt.effectiveGasPrice) + BigInt(receipt.l1Fee || 0)
    : 0n;
