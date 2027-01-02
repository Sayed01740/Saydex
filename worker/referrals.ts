/**
 * POST /api/referral/code { wallet }: the code for a wallet's invite link, made on the first request.
 * POST /api/referral/check { code }: whether a code exists.
 *
 * Anyone can ask for any wallet's code. That is harmless: whatever the link earns goes to that wallet.
 */
import { allowed, answer, bodyField, fromOurPage, WALLET, type ApiEnv, type Database } from './shared';

export interface Referral {
  code: string;
  /** The wallet that shared the link. */
  wallet: string;
}

const CODE = /^[a-z0-9]{8}$/;
/** Without the characters that are easy to mix up. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(8)), (n) => LETTERS[n % LETTERS.length]).join('');

export async function findReferral(db: Database, code: unknown): Promise<Referral | null> {
  if (typeof code !== 'string' || !CODE.test(code)) return null;
  const { results } = await db.prepare('SELECT code, wallet FROM referral_codes WHERE code = ?').bind(code).all<Referral>();
  return results[0] || null;
}

export async function codeOf(db: Database, wallet: string): Promise<string | null> {
  const { results } = await db.prepare('SELECT code FROM referral_codes WHERE wallet = ?').bind(wallet).all<{ code: string }>();
  return results[0]?.code || null;
}

export async function handleReferralCode(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method !== 'POST') return answer(405, 'refused');
  if (!fromOurPage(request)) return answer(403, 'refused');
  if (!env.DB) return answer(503, 'unavailable');
  if (!(await allowed(request, env, 'referral-code'))) return answer(429, 'unavailable');
  const given = await bodyField(request, 'wallet');
  const wallet = typeof given === 'string' ? given.toLowerCase() : '';
  if (!WALLET.test(wallet) || /^0x0{40}$/.test(wallet)) return answer(400, 'refused');
  try {
    let code = await codeOf(env.DB, wallet);
    // A new code that is already taken is ignored, so try another.
    for (let i = 0; !code && i < 3; i++) {
      await env.DB.batch([
        env.DB.prepare('INSERT OR IGNORE INTO referral_codes (code, wallet, at) VALUES (?, ?, ?)').bind(newCode(), wallet, Date.now()),
      ]);
      code = await codeOf(env.DB, wallet);
    }
    return code ? Response.json({ code }, { headers: { 'Cache-Control': 'no-store' } }) : answer(502, 'unavailable');
  } catch (error) {
    console.error('Making an invite link failed', error);
    return answer(502, 'unavailable');
  }
}

export async function handleReferralCheck(request: Request, env: ApiEnv): Promise<Response> {
  if (request.method !== 'POST') return answer(405, 'refused');
  if (!fromOurPage(request)) return answer(403, 'refused');
  if (!env.DB) return answer(503, 'unavailable');
  if (!(await allowed(request, env, 'referral-check'))) return answer(429, 'unavailable');
  try {
    return (await findReferral(env.DB, await bodyField(request, 'code'))) ? answer(200, 'known') : answer(404, 'unknown');
  } catch (error) {
    console.error('Checking an invite link failed', error);
    return answer(502, 'unavailable');
  }
}
