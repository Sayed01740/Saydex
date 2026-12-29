/**
 * EIP-55: the capital letters of an EVM address are a check on the rest of it. A mistyped character
 * almost always breaks them, so an address that fails this must not be paid.
 */
const MASK = (1n << 64n) - 1n;
const rotl = (x: bigint, n: bigint) => (n ? ((x << n) | (x >> (64n - n))) & MASK : x);

function keccakF(a: bigint[]) {
  let lfsr = 1;
  for (let round = 0; round < 24; round++) {
    const c = [0, 1, 2, 3, 4].map((x) => a[x] ^ a[x + 5] ^ a[x + 10] ^ a[x + 15] ^ a[x + 20]);
    for (let i = 0; i < 25; i++) a[i] ^= c[(i + 4) % 5] ^ rotl(c[(i + 1) % 5], 1n);
    let [x, y, current] = [1, 0, a[1]];
    for (let t = 0; t < 24; t++) {
      [x, y] = [y, (2 * x + 3 * y) % 5];
      const next = a[x + 5 * y];
      a[x + 5 * y] = rotl(current, BigInt((((t + 1) * (t + 2)) / 2) % 64));
      current = next;
    }
    for (let row = 0; row < 25; row += 5) {
      const r = a.slice(row, row + 5);
      for (let i = 0; i < 5; i++) a[row + i] = r[i] ^ (~r[(i + 1) % 5] & MASK & r[(i + 2) % 5]);
    }
    for (let j = 0; j < 7; j++) {
      if (lfsr & 1) a[0] ^= 1n << BigInt((1 << j) - 1);
      lfsr = lfsr & 128 ? ((lfsr << 1) ^ 0x171) & 255 : lfsr << 1;
    }
  }
}

/** Keccak-256 of a short ASCII text, as hex. Longer than 135 characters is not supported. */
function keccak256(text: string): string {
  const block = new Uint8Array(136);
  for (let i = 0; i < text.length; i++) block[i] = text.charCodeAt(i);
  block[text.length] ^= 1;
  block[135] ^= 128;
  const state = new Array<bigint>(25).fill(0n);
  for (let i = 135; i >= 0; i--) state[i >> 3] = (state[i >> 3] << 8n) | BigInt(block[i]);
  keccakF(state);
  let hex = '';
  for (let i = 0; i < 32; i++) hex += Number((state[i >> 3] >> BigInt(8 * (i & 7))) & 255n).toString(16).padStart(2, '0');
  return hex;
}

/** False when the capitals contradict the address. An address in one case carries no check and passes. */
export function hasValidChecksum(address: string): boolean {
  const body = address.slice(2);
  const lower = body.toLowerCase();
  if (body === lower || body === body.toUpperCase()) return true;
  const hash = keccak256(lower);
  return [...lower].every((c, i) => body[i] === (parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c));
}
