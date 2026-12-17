import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computePriceInsight, watcherHit, weightedMedian, type MarketStatEntry, type MarketOrder, type PriceWatcher } from '../shared/pricing';

const NOW = new Date('2026-10-24T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const stat = (h: number, median: number, volume = 2, mod_rank?: number): MarketStatEntry => ({ datetime: hoursAgo(h), median, volume, mod_rank });
const sell = (platinum: number, status = 'ingame', rank?: number): MarketOrder => ({ type: 'sell', platinum, user: { status }, rank });
const buy = (platinum: number, status = 'online'): MarketOrder => ({ type: 'buy', platinum, user: { status } });

test('weightedMedian weights by volume', () => {
  assert.equal(weightedMedian([{ value: 10, weight: 1 }, { value: 30, weight: 5 }]), 30);
  assert.equal(weightedMedian([]), 0);
});

test('24h median, previous median, trend and volume', () => {
  const hourly = [stat(1, 30, 4), stat(5, 32, 4), stat(20, 28, 2), stat(30, 25, 3), stat(40, 25, 3)];
  const i = computePriceInsight({ slug: 'x', hourly, orders: [], now: NOW });
  assert.equal(i.median24h, 30);
  assert.equal(i.medianPrev24h, 25);
  assert.equal(i.trendPct, 20);
  assert.equal(i.volume24h, 10);
  assert.equal(i.basis, 'stats');
  assert.equal(i.confidence, 'medium');
});

test('sell suggestion undercuts the cheapest online seller near the median', () => {
  const i = computePriceInsight({ slug: 'x', hourly: [stat(2, 30, 20)], orders: [sell(31), sell(35), sell(20, 'offline'), buy(22)], now: NOW });
  assert.equal(i.lowestSell, 31);
  assert.equal(i.suggestSell, 30);
  assert.equal(i.highestBuy, 22);
  assert.equal(i.suggestBuy, 26);
  assert.equal(i.confidence, 'high');
});

test('sell suggestion follows sellers when the median is stale, but stays above best buy', () => {
  const crashed = computePriceInsight({ slug: 'x', hourly: [stat(2, 40)], orders: [sell(25), buy(10)], now: NOW });
  assert.equal(crashed.suggestSell, 25);
  const squeezed = computePriceInsight({ slug: 'x', hourly: [stat(2, 20)], orders: [sell(21), buy(24)], now: NOW });
  assert.equal(squeezed.suggestSell, 25);
});

test('falls back to live orders when no trades closed, and to none when nothing exists', () => {
  const i = computePriceInsight({ slug: 'x', hourly: [stat(30, 50)], orders: [sell(12), sell(14), sell(15), sell(40)], now: NOW });
  assert.equal(i.basis, 'orders');
  assert.equal(i.median24h, 0);
  assert.ok(i.suggestSell >= 11 && i.suggestSell <= 14);
  assert.equal(i.confidence, 'low');
  const none = computePriceInsight({ slug: 'x', hourly: [], orders: [], now: NOW });
  assert.equal(none.basis, 'none');
  assert.equal(none.suggestSell, 0);
});

test('mod ranks are priced separately', () => {
  const hourly = [stat(1, 15, 5, 0), stat(2, 120, 5, 10)];
  const orders = [sell(14, 'ingame', 0), sell(110, 'ingame', 10)];
  assert.equal(computePriceInsight({ slug: 'serration', hourly, orders, rank: 10, now: NOW }).median24h, 120);
  assert.equal(computePriceInsight({ slug: 'serration', hourly, orders, rank: 0, now: NOW }).lowestSell, 14);
});

test('watcher hits: reached, near (within margin), and silent', () => {
  const insight = computePriceInsight({ slug: 'x', hourly: [stat(1, 30, 10)], orders: [sell(31)], now: NOW });
  const w = (side: PriceWatcher['side'], target: number, marginPct = 0): PriceWatcher =>
    ({ id: 'w', name: 'X', slug: 'x', side, target, marginPct, enabled: true, createdAt: NOW.toISOString() });
  assert.equal(watcherHit(w('SELL', 28), insight)?.status, 'reached');
  assert.equal(watcherHit(w('SELL', 32, 10), insight)?.status, 'near');
  assert.equal(watcherHit(w('SELL', 40, 10), insight), null);
  assert.equal(watcherHit(w('BUY', 31), insight)?.status, 'reached');
  assert.equal(watcherHit(w('BUY', 25, 5), insight), null);
  assert.equal(watcherHit({ ...w('SELL', 20), enabled: false }, insight), null);
});
