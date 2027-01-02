/** Seconds before each new try while the page is open. The next visit starts over. */
const RETRY_AFTER = [10, 20, 60, 300, 900];
const KEEP_MS = 7 * 86_400_000;
const MAX_ITEMS = 50;

type Waiting = { id: string; at: number };

/**
 * Things to tell the server about. Each stays in this browser until the server has an answer, so a closed
 * tab or a lost connection loses nothing. `send` is true once the server has decided, either way.
 */
export function reportQueue(storageKey: string, send: (id: string) => Promise<boolean>) {
  const read = (): Waiting[] => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]') as (Waiting & { requestId?: string })[];
      // Trades saved by an older version are called requestId.
      return saved.map((t) => ({ id: t.id || t.requestId || '', at: t.at })).filter((t) => t.id && Date.now() - t.at < KEEP_MS);
    } catch {
      return [];
    }
  };
  const write = (queue: Waiting[]) => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(queue.slice(-MAX_ITEMS)));
    } catch {}
  };

  const active = new Set<string>();
  const follow = async (id: string) => {
    if (active.has(id)) return;
    active.add(id);
    try {
      for (const seconds of [0, ...RETRY_AFTER]) {
        await new Promise((r) => setTimeout(r, seconds * 1000));
        if (await send(id).catch(() => false)) return write(read().filter((t) => t.id !== id));
      }
    } finally {
      active.delete(id);
    }
  };

  return {
    add(id: string) {
      write([...read().filter((t) => t.id !== id), { id, at: Date.now() }]);
      void follow(id);
    },
    /** Sends what is left over from an earlier visit. */
    resume() {
      for (const { id } of read()) void follow(id);
    },
  };
}
