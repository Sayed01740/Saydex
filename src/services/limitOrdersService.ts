import { Token } from '../types';
import { livePriceService } from './livePriceService';

/**
 * A price target kept in this browser. Nothing is signed, locked or sent when it is created.
 * When the market reaches the target, the person reviews and confirms a normal swap.
 */
export interface LimitOrder {
  id: string;
  userAddress: string;
  chainId: number;
  tokenIn: Token;
  tokenOut: Token;
  amountIn: string;
  /** Market price of tokenIn in dollars. */
  targetPrice: number;
  currentPriceAtCreation: number;
  condition: 'gte' | 'lte';
  status: 'OPEN' | 'READY' | 'FILLED' | 'CANCELLED' | 'EXPIRED';
  createdAt: number;
  /** 0 means it does not expire. */
  expiresAt: number;
  filledAt?: number;
  txHash?: string;
}

type OrderListener = (orders: LimitOrder[]) => void;

const STORAGE_KEY = 'saydex_limit_orders_v2';
const CHECK_EVERY_MS = 10_000;

const isActive = (order: LimitOrder) => order.status === 'OPEN' || order.status === 'READY';

class LimitOrdersService {
  private orders: LimitOrder[] = [];
  private listeners: Set<OrderListener> = new Set();

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (Array.isArray(saved)) this.orders = saved;
    } catch {}
    setInterval(() => this.checkPrices(), CHECK_EVERY_MS);
  }

  private commit(orders: LimitOrder[]) {
    this.orders = orders;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
    } catch {}
    this.listeners.forEach((listener) => listener(orders));
  }

  private update(id: string, change: Partial<LimitOrder>) {
    this.commit(this.orders.map((o) => (o.id === id ? { ...o, ...change } : o)));
  }

  subscribe(listener: OrderListener): () => void {
    this.listeners.add(listener);
    listener(this.orders);
    return () => {
      this.listeners.delete(listener);
    };
  }

  createLimitOrder(order: Omit<LimitOrder, 'id' | 'createdAt' | 'status'>) {
    const created: LimitOrder = {
      ...order,
      id: `limit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
      status: 'OPEN',
    };
    this.commit([created, ...this.orders]);
  }

  cancelOrder(id: string) {
    const order = this.orders.find((o) => o.id === id);
    if (order && isActive(order)) this.update(id, { status: 'CANCELLED' });
  }

  /** Call only after the network confirmed the swap. */
  markFilled(id: string, txHash: string) {
    const order = this.orders.find((o) => o.id === id);
    if (order && isActive(order)) this.update(id, { status: 'FILLED', filledAt: Date.now(), txHash });
  }

  private checkPrices() {
    const now = Date.now();
    let changed = false;
    const next = this.orders.map((order) => {
      if (!isActive(order)) return order;
      let status: LimitOrder['status'] = order.status;
      if (order.expiresAt > 0 && now >= order.expiresAt) {
        status = 'EXPIRED';
      } else {
        const price = livePriceService.getCachedPrice(order.tokenIn)?.priceUSD || 0;
        // Without a live price nothing changes.
        if (price > 0) {
          const reached = order.condition === 'gte' ? price >= order.targetPrice : price <= order.targetPrice;
          status = reached ? 'READY' : 'OPEN';
        }
      }
      if (status === order.status) return order;
      changed = true;
      return { ...order, status };
    });
    if (changed) this.commit(next);
  }
}

export const limitOrdersService = new LimitOrdersService();
