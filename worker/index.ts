/**
 * Runs only for requests that match no built file; Cloudflare serves the files themselves.
 */
interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // A file from an older build is gone. Answering with index.html would let browsers
    // store the page under the script's name for a year.
    if (new URL(request.url).pathname.startsWith('/assets/')) {
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    return env.ASSETS.fetch(request);
  },
};
