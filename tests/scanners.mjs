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
console.log('Scanner tests passed: ' + n);
