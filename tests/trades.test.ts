import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEeLogTrades, parseTradeMessage, computeTradeStats, rankFarmTargets, type TradeRecord } from '../shared/trades';

const START = '2026-10-24T10:00:00.000Z';

const SELL_LOG = [
  '120.500 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade?',
  'You are offering',
  'Hydroid Prime Systems Blueprint x2',
  'and will receive from Tenno_42 the following:',
  '50 Platinum, title= leftItem=nil, rightItem=nil)',
  '125.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=The trade was successful!, title= leftItem=nil)'
].join('\n');

test('EE.log: completed sale is captured with partner, quantity and plat split', () => {
  const [t, ...rest] = parseEeLogTrades(SELL_LOG, START, 'f1');
  assert.equal(rest.length, 0);
  assert.equal(t.kind, 'SELL');
  assert.equal(t.partner, 'Tenno_42');
  assert.equal(t.plat, 50);
  assert.deepEqual(t.items, [{ name: 'Hydroid Prime Systems Blueprint', quantity: 2, plat: 50 }]);
  assert.equal(t.at, '2026-10-24T10:02:00.500Z');
  assert.equal(t.sourceKey, 'f1:120.5');
});

test('EE.log: purchase paid in platinum is a negative BUY', () => {
  const log = [
    '10.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade?',
    'You are offering',
    'Platinum x 30',
    'and will receive from Seller the following:',
    'Nyx Prime Neuroptics Blueprint, title=)',
    '12.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=The trade was successful!)'
  ].join('\n');
  const [t] = parseEeLogTrades(log, START, 'f2');
  assert.equal(t.kind, 'BUY');
  assert.equal(t.plat, -30);
  assert.equal(t.items[0].name, 'Nyx Prime Neuroptics Blueprint');
});

test('EE.log: confirm without success, or a failed trade, records nothing', () => {
  const failed = SELL_LOG.replace('The trade was successful!', 'The trade failed.');
  assert.equal(parseEeLogTrades(failed, START, 'f3').length, 0);
  assert.equal(parseEeLogTrades(SELL_LOG.split('\n').slice(0, 5).join('\n'), START, 'f3').length, 0);
});

test('Chat quick log: "sold …" and "bought …" lines', () => {
  assert.deepEqual(parseTradeMessage('sold hydroid prime systems 25p'), { kind: 'SELL', name: 'hydroid prime systems', quantity: 1, plat: 25, partner: undefined });
  assert.deepEqual(parseTradeMessage('sold 3x Wyrm Prime Carapace 45 to Bob'), { kind: 'SELL', name: 'Wyrm Prime Carapace', quantity: 3, plat: 45, partner: 'Bob' });
  assert.equal(parseTradeMessage('bought nyx prime neuroptics x2 30plat')?.quantity, 2);
  assert.equal(parseTradeMessage('price hydroid?'), null);
});

const trade = (kind: TradeRecord['kind'], name: string, plat: number, daysAgo: number, qty = 1): TradeRecord => ({
  id: `${name}-${daysAgo}-${plat}`,
  at: new Date(Date.parse('2026-10-24T12:00:00Z') - daysAgo * 86_400_000).toISOString(),
  kind,
  plat: kind === 'BUY' ? -plat : plat,
  items: [{ name, quantity: qty, plat }],
  source: 'manual'
});

test('Stats: earned, spent, net and per-item averages', () => {
  const s = computeTradeStats([trade('SELL', 'A', 20, 1), trade('SELL', 'A', 30, 2), trade('BUY', 'B', 15, 3)], 4, new Date('2026-10-24T12:00:00Z'));
  assert.equal(s.earned, 50);
  assert.equal(s.spent, 15);
  assert.equal(s.net, 35);
  assert.equal(s.topItems[0].avgPrice, 25);
  assert.equal(s.weekly.length, 4);
  assert.equal(s.weekly.reduce((n, w) => n + w.earned, 0), 50);
});

test('Farm targets: repeat recent sellers beat a one-off, parts roll up to sets', () => {
  const now = new Date('2026-10-24T12:00:00Z');
  const trades = [
    ...[1, 2, 3, 4, 5].map(d => trade('SELL', 'Hydroid Prime Systems', 15, d)),
    trade('SELL', 'Hydroid Prime Chassis', 10, 2),
    trade('SELL', 'Rare One-off', 80, 90)
  ];
  const ranked = rankFarmTargets(trades, n => (n.startsWith('Hydroid Prime') ? 'Hydroid Prime' : undefined), now);
  assert.equal(ranked[0].name, 'Hydroid Prime');
  assert.equal(ranked[0].soldCount, 6);
  assert.equal(ranked[1].name, 'Rare One-off');
});
