// Tests for assets/scanners.js: no look-ahead on real candles, plus hand-calculated calculator values.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require = createRequire(import.meta.url);
const E = require('../assets/engine.js'), A = require('../assets/analysis.js')(E), X = require('../assets/scanners.js')(E, A);
const rows = JSON.parse(readFileSync(new URL('./fixtures/btcusdt-4h.json', import.meta.url))).rows, MS = 144e5;
let n = 0; const test = (name, f) => { f(); n++; };
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('no look-ahead: a reading made at candle N is the same when later candles exist', () => {
  const full = X.load(rows, MS); let seen = {bo: 0, sw: 0, dv: 0};
  for (let k = 80; k < rows.length; k++) {
    const now = rows[k][0] + MS, a = X.tfScan(full, now), b = X.tfScan(X.load(rows.slice(0, k + 1), MS), now);
    assert.deepEqual(a, b); assert.ok(a.ct < now);
    for (const q of Object.keys(seen)) if (a[q]) seen[q]++;
    if (a.fl != null) assert.ok((a.p - a.fl) * a.tr >= 0, 'price is on the trend side of the flip level');
  }
  assert.ok(seen.bo && seen.sw && seen.dv, 'each scanner fires on the fixture: ' + JSON.stringify(seen));
});
test('the forming candle is ignored', () => {
  const d = X.load(rows, MS), last = rows[rows.length - 1][0];
  assert.equal(X.tfScan(d, last + 1000).ct, last - 1);
});
test('distance to the flip level', () => {
  near(X.flipDist({fl: 95}, 100), -5); assert.equal(X.flipDist({fl: null}, 100), null); assert.equal(X.flipDist({fl: 95}, null), null);
});
test('levels: supports below, resistances above', () => {
  const d = X.load(rows, MS), p = d.c[d.n - 1], L = X.levels(d, A.structure(d), p);
  assert.ok(L.res.every(x => x > p) && L.sup.every(x => x < p));
});
test('calculators match hand values', () => {
  near(X.liqPrice(100, 10, 1, 0.005), 90 / 0.995); near(X.liqPrice(100, 10, -1, 0.005), 110 / 1.005);
  const r = X.pnl(100, 110, 1000, 10, 1, 0.1); near(r.gross, 100); near(r.fees, 2.1); near(r.net, 97.9); near(r.roe, 97.9);
  near(X.pnl(100, 110, 1000, 10, -1, 0).net, -100);
  const q = X.riskReward(100, 95, [[105, 1], [115, 1]], 0); near(q.gross, 2); near(q.breakEven, 1 / 3);
});
test('liquidation estimate: only OI rises add positions, touched levels disappear', () => {
  const t0 = Math.floor(Date.now() / 36e5) * 36e5 - 5 * 36e5, H = i => t0 + i * 36e5;
  const mk = lows => X.load(lows.map((l, i) => [H(i), 100, 100.1, l, 100, 1]), 36e5);
  const flat = X.liqMap(mk([99.9, 99.9, 99.9]), [[H(0), 100], [H(1), 200], [H(2), 200]], 100);
  assert.ok(flat.rows.some(r => r[1] === 1) && flat.rows.some(r => r[1] === -1));
  assert.equal(X.liqMap(mk([99.9, 99.9, 99.9]), [[H(0), 200], [H(1), 150], [H(2), 100]], 100).rows.length, 0);
  const hit = X.liqMap(mk([99.9, 99.9, 95]), [[H(0), 100], [H(1), 200], [H(2), 200]], 100);
  assert.ok(!hit.rows.some(r => r[1] === 1 && r[0] > 95.5), 'long levels above the low were cleared');
});
test('open-interest history: one sample per hour (the latest), 30 days, nothing invented when the source fails', () => {
  const H = 36e5, d = 40 * 864e5;
  let l = X.addOi([], d, 10); l = X.addOi(l, d + 5 * 6e4, 11); l = X.addOi(l, d + H, 12);
  assert.deepEqual(l, [[d + 5 * 6e4, 11], [d + H, 12]]);
  assert.deepEqual(X.addOi(l, d + H + 1, null), l); assert.deepEqual(X.addOi(l, d + 5 * H, 0), l);
  assert.deepEqual(X.addOi([[d - 31 * 864e5, 5], ...l], d + 2 * H, 13).map(x => x[1]), [11, 12, 13]);
});
test('carried readings: the newer one wins, each keeps its own time, stale and delisted ones are dropped', () => {
  const H = 36e5, now = 100 * H, r = (h, p) => ({ct: now - h * H, p});
  const m = X.mergeReadings({A: {'1h': r(3, 1), '4h': r(5, 1)}, B: {'1h': r(7, 1), '4h': r(11, 1)}, C: {'1h': r(1, 1)}, D: {'1h': r(1, 9)}},
    {A: {'1h': r(1, 2)}, D: {'1h': r(2, 8)}}, now, s => s !== 'C');
  assert.deepEqual(m, {A: {'1h': r(1, 2), '4h': r(5, 1)}, B: {'4h': r(11, 1)}, D: {'1h': r(1, 9)}});
  assert.equal(X.lastClose('4h', 4 * 144e5 + 5), 4 * 144e5 - 1);
});
{
  // scanMarket hook: every coin once, 1H only on request, prep() candles read the same as load() ones, setups unchanged
  const MSs = {'1h': 36e5, '4h': 144e5, '1d': 864e5, '1w': 6048e5};
  const get = async path => {
    if (path.startsWith('/fapi/v1/klines')) { const ms = MSs[/interval=(\w+)/.exec(path)[1]], end = Math.floor(Date.now() / ms) * ms; return rows.map((k, i) => { const t = end - (rows.length - 1 - i) * ms; return [t, ...k.slice(1, 6), t + ms - 1]; }); }
    if (path.includes('/depth')) return {bids: [[99, 1e6]], asks: [[101, 1e6]], T: Date.now()};
    return ['BTCUSDT', 'ETHUSDT'].map(symbol => ({symbol, count: 1, lastPrice: 100, priceChangePercent: 0, quoteVolume: 1e9, closeTime: Date.now(), bidPrice: 100, askPrice: 100.01}));
  };
  const run = async o => { const seen = {}; const sc = await E.scanMarket(get, {coins: 5, ...o, onCoin: (s, D) => { seen[s] = D; if (o.boom) throw new Error('hook'); }}); return {seen, sc}; };
  const [a, b] = await Promise.all([run({}), run({with1h: true, boom: true})]);
  assert.deepEqual(Object.keys(b.seen).sort(), ['BTCUSDT', 'ETHUSDT']); assert.equal(a.seen.ETHUSDT['1h'], undefined); assert.equal(b.seen.ETHUSDT['1h'].n, rows.length);
  assert.equal(b.sc.coins, 2, 'an error in the hook does not stop the scan');
  assert.deepEqual(b.sc.setups.map(s => [s.id, s.entry, s.score]), a.sc.setups.map(s => [s.id, s.entry, s.score]));
  const d = b.seen.ETHUSDT['4h'], raw = await get('/fapi/v1/klines?interval=4h');
  assert.deepEqual(X.tfScan(d), X.tfScan(X.load(raw, 144e5))); n++;
}
console.log('Scanner tests passed: ' + n);
