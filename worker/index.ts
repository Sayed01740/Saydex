/**
 * Runs only for requests that match no built file (such as /api/*); Cloudflare serves the files themselves.
 */
import { handlePointsTop, handlePointsTrade, handlePointsWallet } from './points';
import { handlePools } from './pools';
import { handleReferralCheck, handleReferralCode } from './referrals';
import { handleRelayQuote } from './relay';
import type { ApiEnv } from './shared';

interface Env extends ApiEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/relay/quote') return handleRelayQuote(request, env);
    if (pathname === '/api/points/trade') return handlePointsTrade(request, env);
    if (pathname === '/api/points/wallet') return handlePointsWallet(request, env);
    if (pathname === '/api/points/top') return handlePointsTop(request, env);
    if (pathname === '/api/referral/code') return handleReferralCode(request, env);
    if (pathname === '/api/referral/check') return handleReferralCheck(request, env);
    if (pathname === '/api/pools') return handlePools(request, env);
    if (pathname.startsWith('/api/')) {
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    // A file from an older build is gone. Answering with index.html would let browsers
    // store the page under the script's name for a year.
    if (pathname.startsWith('/assets/')) {
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return env.ASSETS.fetch(request);
  },
};
