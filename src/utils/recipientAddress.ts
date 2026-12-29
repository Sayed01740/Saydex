/**
 * Checks a wallet address someone typed for another network. Funds sent to a wrong address are gone,
 * so anything that is not certainly a normal wallet address is refused.
 */
import { hasValidChecksum } from './checksum';

export type AddressKind = 'evm' | 'svm' | 'bvm';

export type ParsedAddress = { address: string; error?: undefined } | { address?: undefined; error: string };

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function decodeBase58(text: string): Uint8Array | null {
  let value = 0n;
  for (const char of text) {
    const digit = BASE58.indexOf(char);
    if (digit < 0) return null;
    value = value * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  for (; value > 0n; value >>= 8n) bytes.unshift(Number(value & 255n));
  const zeros = /^1*/.exec(text)![0].length;
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes]);
}

// ---------------------------------------------------------------- Solana

const P = 2n ** 255n - 19n;
const mod = (n: bigint) => ((n % P) + P) % P;

function power(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  for (let b = mod(base), e = exponent; e > 0n; e >>= 1n) {
    if (e & 1n) result = (result * b) % P;
    b = (b * b) % P;
  }
  return result;
}

const D = mod(-121665n * power(121666n, P - 2n));

/** Personal wallets are points on the ed25519 curve. Token accounts and other program accounts are not. */
function isOnCurve(bytes: Uint8Array): boolean {
  let y = 0n;
  for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 127 : bytes[i]);
  if (y >= P) return false;
  const y2 = (y * y) % P;
  // x² = (y² - 1) / (dy² + 1) must have a square root.
  return power(mod(y2 - 1n) * mod(D * y2 + 1n), (P - 1n) / 2n) !== P - 1n;
}

function parseSolana(text: string): ParsedAddress {
  const bytes = decodeBase58(text);
  if (!bytes || bytes.length !== 32) return { error: 'This is not a complete Solana address.' };
  if (bytes.every((b) => b === 0)) return { error: 'This address belongs to Solana itself, not to a wallet.' };
  if (!isOnCurve(bytes)) return { error: 'This is a token or program account, not a wallet. Use the main address of the wallet.' };
  return { address: text };
}

// ---------------------------------------------------------------- Bitcoin

/** SHA-256 for short input. The browser's own version is asynchronous, which a form check cannot wait for. */
export function sha256(input: Uint8Array): Uint8Array {
  const isPrime = (n: number) => {
    for (let i = 2; i * i <= n; i++) if (n % i === 0) return false;
    return true;
  };
  const fraction = (n: number) => ((n - Math.floor(n)) * 2 ** 32) | 0;
  const h: number[] = [];
  const k: number[] = [];
  for (let n = 2; k.length < 64; n++) {
    if (!isPrime(n)) continue;
    if (h.length < 8) h.push(fraction(Math.sqrt(n)));
    k.push(fraction(Math.cbrt(n)));
  }
  const padded = new Uint8Array(Math.ceil((input.length + 9) / 64) * 64);
  padded.set(input);
  padded[input.length] = 128;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 4, input.length * 8);

  const rotate = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < padded.length; offset += 64) {
    const w: number[] = [];
    for (let i = 0; i < 64; i++) {
      if (i < 16) {
        w.push(view.getInt32(offset + i * 4));
        continue;
      }
      const s0 = rotate(w[i - 15], 7) ^ rotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotate(w[i - 2], 17) ^ rotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w.push((w[i - 16] + s0 + w[i - 7] + s1) | 0);
    }
    let [a, b, c, d, e, f, g, last] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (last + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
      const t2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      [a, b, c, d, e, f, g, last] = [(t1 + t2) | 0, a, b, c, (d + t1) | 0, e, f, g];
    }
    [a, b, c, d, e, f, g, last].forEach((v, i) => (h[i] = (h[i] + v) | 0));
  }
  const out = new DataView(new ArrayBuffer(32));
  h.forEach((v, i) => out.setInt32(i * 4, v));
  return new Uint8Array(out.buffer);
}

function isLegacyBitcoin(text: string): boolean {
  const bytes = decodeBase58(text);
  // Version byte, 20-byte hash, 4-byte checksum. 0 and 5 are the two mainnet kinds.
  if (!bytes || bytes.length !== 25 || (bytes[0] !== 0 && bytes[0] !== 5)) return false;
  const check = sha256(sha256(bytes.slice(0, 21)));
  return bytes.slice(21).every((b, i) => b === check[i]);
}

function isSegwitBitcoin(text: string): boolean {
  const data = [...text.slice(3)].map((c) => BECH32.indexOf(c));
  if (data.length < 8 || data.includes(-1)) return false;
  // "bc" expanded as BIP 173 describes, then the data.
  let sum = 1;
  for (const value of [3, 3, 0, 2, 3, ...data]) {
    const top = sum >>> 25;
    sum = ((sum & 0x1ffffff) << 5) ^ value;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => {
      if ((top >> i) & 1) sum ^= g;
    });
  }
  const version = data[0];
  const words = data.slice(1, -6);
  const bytes = Math.floor((words.length * 5) / 8);
  const spare = (words.length * 5) % 8;
  if (spare > 4 || (words[words.length - 1] & ((1 << spare) - 1)) !== 0) return false;
  // Version 0 uses the first checksum, taproot the second. Later versions have no wallets yet.
  if (version === 0) return sum === 1 && (bytes === 20 || bytes === 32);
  return version === 1 && sum === 0x2bc830a3 && bytes === 32;
}

function parseBitcoin(text: string): ParsedAddress {
  if (/^(tb1|bcrt1|[mn2])/i.test(text)) return { error: 'This is a Bitcoin test network address. Use a mainnet one.' };
  if (/^bc1/i.test(text)) {
    // All upper case is allowed, as QR codes use it. Mixed case is a typing mistake.
    const lower = text.toLowerCase();
    if ((text === lower || text === text.toUpperCase()) && isSegwitBitcoin(lower)) return { address: lower };
  } else if (isLegacyBitcoin(text)) {
    return { address: text };
  }
  return { error: 'This Bitcoin address has a mistake in it. Copy it again from your wallet.' };
}

// ----------------------------------------------------------------

export function parseRecipient(kind: AddressKind, input: string): ParsedAddress {
  const text = input.trim();
  const isEvm = /^0x[0-9a-fA-F]{40}$/.test(text);
  if (kind === 'evm') {
    if (!isEvm || /^0x0{40}$/.test(text)) return { error: 'Enter a 0x wallet address.' };
    return hasValidChecksum(text) ? { address: text } : { error: 'This address has a typing mistake. Copy it again from the wallet.' };
  }
  const name = kind === 'svm' ? 'Solana' : 'Bitcoin';
  if (/^0x/i.test(text)) return { error: `This is an Ethereum style address. Enter a ${name} one.` };
  if (kind === 'svm') return parseSolana(text);
  return parseBitcoin(text);
}
