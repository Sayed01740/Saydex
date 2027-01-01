/**
 * npm run check:pq: shows which connections resist "record now, decrypt later" attacks.
 * Each host is offered only X25519MLKEM768 (ML-KEM-768 with X25519), so a finished handshake proves support.
 * Needs Node 22.20 or later, built with OpenSSL 3.5. Fails only on our own site; the other hosts are not ours.
 */
import { readFileSync } from 'node:fs';
import { connect } from 'node:tls';

const SITE = ['www.saydex.site', 'saydex.site'];
const SOURCES = ['src/config/chains.ts', 'src/utils/rpcProviderWrapper.ts', 'worker/relay.ts'];

/** Resolves to null when the handshake finishes, or to the reason it did not. */
function handshake(host, options) {
  return new Promise((resolve) => {
    const socket = connect({ host, port: 443, servername: host, ...options });
    const end = (reason) => {
      socket.destroy();
      resolve(reason);
    };
    socket.setTimeout(8000, () => end('ETIMEDOUT'));
    socket.once('secureConnect', () => end(null));
    socket.once('error', (e) => end(e.code || e.message));
  });
}

const postQuantum = (host) => handshake(host, { minVersion: 'TLSv1.3', ecdhCurve: 'X25519MLKEM768' });
/** TLS 1.2 and older have no post-quantum key exchange at all. */
const oldTls = (host) => handshake(host, { maxVersion: 'TLSv1.2' });

const text = SOURCES.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
const nodes = [...text.matchAll(/https:\/\/([a-z0-9.-]+)/g)]
  .map((m) => m[1])
  .filter((h) => !/scan|explorer|githubusercontent|etherscan/.test(h));
const hosts = [...new Set(nodes)].sort();

const [site, others] = await Promise.all([
  Promise.all(SITE.map(async (host) => ({ host, pq: await postQuantum(host), old: await oldTls(host) }))),
  Promise.all(hosts.map(async (host) => ({ host, pq: await postQuantum(host) }))),
]);

let failed = false;
console.log('Our site');
for (const { host, pq, old } of site) {
  console.log(`  ${host}: post-quantum key exchange ${pq ? `NO (${pq})` : 'yes'}`);
  // Only a TLS refusal counts. A timeout says nothing about the setting.
  const refused = old !== null && /SSL|TLS|ECONNRESET/.test(old);
  console.log(`  ${host}: TLS 1.2 and older ${old === null ? 'STILL ACCEPTED' : refused ? 'refused' : `unknown (${old})`}`);
  if (pq || !refused) failed = true;
}

const weak = others.filter((o) => o.pq);
console.log(`Network nodes and services: ${others.length - weak.length} of ${others.length} support it`);
for (const { host, pq } of weak) console.log(`  ${host}: no (${pq})`);
process.exitCode = failed ? 1 : 0;
