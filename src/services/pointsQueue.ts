import { reportQueue } from './reportQueue';

/** Tells the server which Relay trades to count points for. */
const queue = reportQueue('saydex_points_queue_v1', async (requestId) => {
  const res = await fetch('/api/points/trade', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestId }),
  });
  return res.status === 200 || res.status === 400;
});

export const countTrade = queue.add;
export const resumeQueue = queue.resume;
