/** What the /api/* addresses have in common. */
interface Statement {
  bind(...values: unknown[]): Statement;
  all<T>(): Promise<{ results: T[] }>;
}
/** The parts of Cloudflare's D1 that are used here. */
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
}

export interface ApiEnv {
  /** Cloudflare secret. Never commit it. */
  RELAY_API_KEY?: string;
  QUOTE_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
  /** Points, invite links and the pool list. Missing in branch previews, where nothing is counted. */
  DB?: Database;
}

export const WALLET = /^0x[0-9a-f]{40}$/;

type State = 'counted' | 'not-counted' | 'pending' | 'known' | 'unknown' | 'refused' | 'unavailable';

export const answer = (status: number, state: State) =>
  Response.json({ state }, { status, headers: { 'Cache-Control': 'no-store' } });

/** True while the visitor is within the limit. Each action is counted apart. */
export async function allowed(request: Request, env: ApiEnv, action: string): Promise<boolean> {
  const visitor = request.headers.get('CF-Connecting-IP') || 'unknown';
  return !env.QUOTE_LIMIT || (await env.QUOTE_LIMIT.limit({ key: `${action}:${visitor}` })).success;
}

export const fromOurPage = (request: Request) => request.headers.get('Origin') === new URL(request.url).origin;

/** A small JSON body, or null. */
export async function smallBody(request: Request): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  try {
    return text.length < 200 ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** One field of a small JSON body. */
export const bodyField = async (request: Request, name: string) => (await smallBody(request))?.[name];
