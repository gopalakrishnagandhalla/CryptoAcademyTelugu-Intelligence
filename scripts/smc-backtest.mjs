// Crypto Academy Telugu · SMC 15M backtest: the live rules (D) and the earlier models A (indicators), B (SMC only), C (hybrid) on the same candles and costs.
// Uses assets/smc.js, the same walk as the live scan. Settings are fixed in advance (M.CONF); this job never picks parameters,
// it reports three groups apart: the data the live rules were chosen on, the data they were compared on, and coins first opened
// after the rules were fixed (the final test).
// Usage: node scripts/smc-backtest.mjs --out <folder> [--cache <folder with candles>]
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {get, bitget, pace} from './exchange.mjs';

const require = createRequire(import.meta.url), here = dirname(fileURLToPath(import.meta.url)), assets = join(here, '..', 'assets');
const E = require(join(assets, 'engine.js')), A = require(join(assets, 'analysis.js'))(E), M = require(join(assets, 'smc.js'))(E, A);
const CFG = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8')).smc, BT = CFG.backtest;
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; }, OUT = arg('--out') || 'out', CACHE = arg('--cache');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a), DAY = 864e5;

const end = Math.floor(Date.now() / DAY) * DAY, start = end - Math.round(BT.months * 30.5) * DAY;
async function load(sym) {
  const f = CACHE && join(CACHE, sym);
  if (f && existsSync(f + '-15m.json')) return {rows: JSON.parse(readFileSync(f + '-15m.json')), fund: JSON.parse(readFileSync(f + '-fund.json'))};
  const rows = []; let s = start;
  while (s < end) { const r = await bitget.candles(sym, '15m', 4000, s, end); if (!r.length) break; for (const x of r) if (x[0] + M.M15 <= end) rows.push(x.slice(0, 6)); s = r[r.length - 1][0] + M.M15; if (r.length < 4000) break; }
  const fund = (await get(`/fapi/v1/fundingRate?symbol=${sym}&startTime=${start}`)).map(x => [x.fundingTime, x.fundingRate]);
  if (f) { mkdirSync(CACHE, {recursive: true}); writeFileSync(f + '-15m.json', JSON.stringify(rows)); writeFileSync(f + '-fund.json', JSON.stringify(fund)); }
  return {rows, fund};
}

/* A, B and C are the earlier models; D is what runs live. The rest change one thing in D */
const noGate = {rr: false}, use = (m, u = {}) => ({use: Object.assign({}, M.MODELS[m].use, u)}), D = o => ['D', M.live(o)];
const RUNS = {A: ['A', {}], B: ['B', use('B')], C: ['C', use('C')], 'C raw': ['C', use('C', noGate)], D: D(), '-btc': D({use: {btc: false}}), '-eq': D({sweepKinds: M.CONF.sweepKinds}), '-stop': D({minStopPct: 0}),
  '-displacement': D({use: {displacement: false}}), '-candle': D({use: {candle: false}}), '-fvg': D({use: {fvg: false}}), '-ob': D({use: {ob: false}}), '+htf': D({use: {htf: true}}), '+rsi': D({use: {rsi: true}}), '+rvol': D({use: {rvol: true}}),
  'tp 2': D({targets: [2], alloc: [1]}), 'tp 1/3': D({targets: [1, 3]}), 'tp 1/2/3': D({targets: [1, 2, 3], alloc: [0.2, 0.3, 0.5]})};

async function main() {
  mkdirSync(OUT, {recursive: true}); pace(60);
  let info = []; try { info = await get('/fapi/v1/exchangeInfo'); } catch (e) { log('contract details unavailable, default fees used:', e.message); }
  const T = {}, skipped = {}, coins = [], rejects = {}; let t0 = Infinity, t1 = 0, fundFrom = Infinity;
  const btc = M.prepare({m15: (await load('BTCUSDT')).rows}), only = arg('--coins');
  for (const sym of only ? only.split(',') : CFG.coins) {
    const {rows, fund} = await load(sym), bad = M.validate(rows, M.M15, {min: 9000});
    if (bad.length) { skipped[sym] = bad; log('skip', sym, JSON.stringify(bad)); continue; }
    const c = info.find(x => x.symbol === sym) || {}, base = {takerPct: c.takerPct || M.CONF.takerPct, makerPct: c.makerPct || M.CONF.makerPct}, P = M.prepare({m15: rows}, M.CONF, c.tick || 0, btc);
    const warm = rows[0][0] + BT.warmupDays * DAY, from = rows.findIndex(r => r[0] >= warm); t0 = Math.min(t0, warm); t1 = Math.max(t1, rows[rows.length - 1][0] + M.M15); if (fund[0]) fundFrom = Math.min(fundFrom, fund[0][0]);
    for (const [k, [m, o]] of Object.entries(RUNS)) {
      const C = M.conf(Object.assign({}, base, o)), r = m === 'A' ? M.baseline(P, C, {from}) : M.run(P, C, {from});
      (T[k] = T[k] || []).push(...M.trades(P, r, C, fund).map(x => Object.assign(x, {sym})));
      if (k === 'D') for (const q in r.rejects) rejects[q] = (rejects[q] || 0) + r.rejects[q];
    }
    coins.push({sym, candles: rows.length, from: rows[0][0], to: rows[rows.length - 1][0] + M.M15, tick: c.tick || null, takerPct: base.takerPct, makerPct: base.makerPct}); log(sym, rows.length, 'candles');
  }
  if (arg('--part')) { writeFileSync(join(OUT, arg('--part')), JSON.stringify({T, skipped, coins, rejects, t0, t1, fundFrom})); return; }
  report({T, skipped, coins, rejects, t0, t1, fundFrom});
}
function report({T, skipped, coins, rejects, t0, t1, fundFrom}) {
  if (coins.length < CFG.coins.length * 0.6) throw new Error('too few coins with clean history: ' + coins.length);
  const until = Date.parse(BT.pickUntil), isPick = x => BT.pick.includes(x.sym) && x.t < until, known = x => BT.pick.includes(x.sym) || BT.check.includes(x.sym);
  const part = {train: isPick, val: x => known(x) && !isPick(x), test: x => !known(x), all: () => true};
  const cutUp = (l, key) => Object.fromEntries(Object.entries(part).map(([p, f]) => [p, M.stats(l.filter(f), key)]));
  const by = (l, f) => { const g = {}; for (const x of l) (g[f(x)] = g[f(x)] || []).push(x); return Object.fromEntries(Object.entries(g).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, v]) => [k, M.stats(v)])); };
  const full = l => ({parts: cutUp(l), stress: cutUp(l, 'stress'), dir: by(l, x => x.dir > 0 ? 'LONG' : 'SHORT'), coins: by(l, x => x.sym), regimes: by(l, x => x.regime), quarters: by(l, x => { const d = new Date(x.t); return d.getUTCFullYear() + ' Q' + (Math.floor(d.getUTCMonth() / 3) + 1); }), limited: cutUp(M.portfolio(l))});
  const models = {}; for (const k of ['A', 'B', 'C', 'D']) models[k] = Object.assign({label: M.MODELS[k].label}, full(T[k]));
  const c = models.D, te = c.parts.test, st = c.stress.test;
  // validated only if the coins opened after the rules were fixed are clearly positive after costs, also under stressed costs, with enough trades
  const checks = {oosTrades: te.n >= BT.minOosTrades, valPositive: c.parts.val.exp > 0, testPositive: te.n > 0 && te.expCI[0] > 0, stressPositive: st.exp > 0};
  const rep = {t: Date.now(), source: 'Bitget USDT-M futures, 15M candles; 1H and 4H built from them', from: t0, to: t1, pickUntil: until, groups: {pick: BT.pick.length, check: BT.check.length, fresh: coins.filter(x => !known(x)).length}, coins, skipped, conf: M.live(), risk: M.RISK, fundingFrom: Number.isFinite(fundFrom) ? fundFrom : null,
    models, rawC: cutUp(T['C raw']), ablation: Object.fromEntries(Object.keys(RUNS).filter(k => '+-'.includes(k[0]) || k.startsWith('tp ')).map(k => [k, cutUp(T[k])])), rejects,
    verdict: {validated: Object.values(checks).every(Boolean), limited: !checks.oosTrades, checks, minOosTrades: BT.minOosTrades},
    trades: T.D.map(x => ['D', x.sym, x.t, x.xt, x.dir, x.regime, +x.net.toFixed(3), x.end])};
  writeFileSync(join(OUT, 'smc-backtest.json'), JSON.stringify(rep));
  for (const [k, l] of Object.entries(T)) { const s = cutUp(l); log(k.padEnd(24), ['train', 'val', 'test', 'all'].map(p => `${p} n${s[p].n} ${s[p].exp ?? '-'}R PF ${s[p].pf ?? '-'}`).join(' | ')); }
  log('verdict', JSON.stringify(rep.verdict));
}
/* --merge a.json,b.json: one report from parts made with --coins / --part */
if (arg('--merge')) { const L = arg('--merge').split(',').map(f => JSON.parse(readFileSync(f))), o = {T: {}, skipped: {}, coins: [], rejects: {}, t0: Infinity, t1: 0, fundFrom: Infinity}; for (const p of L) { for (const k in p.T) (o.T[k] = o.T[k] || []).push(...p.T[k]); Object.assign(o.skipped, p.skipped); o.coins.push(...p.coins); for (const k in p.rejects) o.rejects[k] = (o.rejects[k] || 0) + p.rejects[k]; o.t0 = Math.min(o.t0, p.t0); o.t1 = Math.max(o.t1, p.t1); o.fundFrom = Math.min(o.fundFrom, p.fundFrom ?? Infinity); } report(o); }
else main().catch(e => { console.error(e); process.exit(1); });
