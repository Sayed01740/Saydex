/**
 * Invite links: https://www.saydex.site/?ref=<code>. The first link someone opens stays in their browser
 * and goes along with each quote. The server decides what it means, in worker/referrals.ts.
 */
const STORAGE_KEY = 'saydex_referral_v1';
const PARAM = 'ref';
const CODE = /^[a-z0-9]{8}$/;

const post = (path: string, body: object) =>
  fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });

/** The code of the link this browser came through, if any. */
export function getReferralCode(): string | null {
  try {
    const code = localStorage.getItem(STORAGE_KEY);
    return code && CODE.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** Takes the code out of the address and keeps it, unless an earlier link is already kept. */
export async function captureReferral() {
  const url = new URL(window.location.href);
  const code = url.searchParams.get(PARAM)?.toLowerCase();
  if (!code) return;
  url.searchParams.delete(PARAM);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  if (!CODE.test(code) || getReferralCode()) return;
  // A mistyped code must not take the place of a good one later. Without an answer, keep it: the server ignores bad ones.
  const res = await post('/api/referral/check', { code }).catch(() => null);
  if (res?.status === 404) return;
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {}
}

/** The wallet's own code. The server makes one the first time. */
export async function createReferralCode(wallet: string): Promise<string> {
  const res = await post('/api/referral/code', { wallet });
  if (!res.ok) throw new Error(`Invite link answered ${res.status}`);
  return (await res.json()).code;
}

export const referralLink = (code: string) => `${window.location.origin}/?${PARAM}=${code}`;
