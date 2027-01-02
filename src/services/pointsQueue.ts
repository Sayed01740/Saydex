/**
 * Tells the server which Relay trades to count points for. A trade stays in this browser's queue until
 * the server has an answer, so a closed tab or a lost connection does not cost anyone their points.
 */
const STORAGE_KEY = 'saydex_points_queue_v1';
const KEEP_MS = 7 * 86_400_000;
const MAX_TRADES = 50;
/** Seconds before each new try while the page is open. The next visit starts over. */
const RETRY_AFTER = [10, 20, 60, 300, 900];

type Waiting = { requestId: string; at: number };

function read(): Waiting[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as Waiting[];
    return saved.filter((t) => Date.now() - t.at < KEEP_MS);
  } catch {
    return [];
  }
}

function write(queue: Waiting[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue.slice(-MAX_TRADES)));
  } catch {}
}

/** True once the server has decided, either way. */
async function report(requestId: string): Promise<boolean> {
  const res = await fetch('/api/points/trade', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId }),
  });
  return res.status === 200 || res.status === 400;
}

const active = new Set<string>();

async function follow(requestId: string) {
  if (active.has(requestId)) return;
  active.add(requestId);
  try {
    for (const seconds of [0, ...RETRY_AFTER]) {
      await new Promise((r) => setTimeout(r, seconds * 1000));
      if (await report(requestId).catch(() => false)) return write(read().filter((t) => t.requestId !== requestId));
    }
  } finally {
    active.delete(requestId);
  }
}

/** Reports the trades left over from an earlier visit. */
export function resumeQueue() {
  for (const { requestId } of read()) void follow(requestId);
}

export function countTrade(requestId: string) {
  write([...read().filter((t) => t.requestId !== requestId), { requestId, at: Date.now() }]);
  void follow(requestId);
}
