// Crypto Academy Telugu · SMC 15M backtest: model A (indicators), B (SMC only), C (hybrid) on the same candles and costs.
// Uses assets/smc.js, the same walk as the live scan. Settings are fixed in advance (M.CONF); this job never picks parameters,
// it only reports training 60% / validation 20% / final test 20% separately.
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

const noGate = {rr: false}, use = (m, u = {}) => ({use: Object.assign({}, M.MODELS[m].use, u)});
/* gate = the rules as written (net reward : risk of at least CONF.minNetRR). raw = the same without that filter: more trades, shows the entry idea itself */
const RUNS = {'A': ['A', {}], 'B': ['B', use('B')], 'C': ['C', use('C')], 'A raw': ['A', {use: noGate}], 'B raw': ['B', use('B', noGate)], 'C raw': ['C', use('C', noGate)], 'C final': ['C', Object.assign({rrBasis: 'final'}, use('C'))]};
/* ablation: the hybrid without the net filter, one part removed at a time (with the filter there are too few trades to compare) */
for (const k of ['sweep', 'mss', 'displacement', 'fvg', 'ob', 'pd', 'rsi', 'rvol', 'candle', 'ctx', 'htf']) RUNS['-' + k] = ['C', use('C', Object.assign({[k]: false}, noGate))];
for (const k of ['macd', 'vwap', 'bb']) RUNS['+' + k] = ['C', use('C', Object.assign({[k]: true}, noGate))];
for (const [k, o] of Object.entries({'tp 1/2': {targets: [1, 2], alloc: [0.4, 0.6]}, 'tp 2': {targets: [2], alloc: [1]}, 'tp 3': {targets: [3], alloc: [1]}, 'tp 1/2/3 no break-even': {beAfterTp1: false}})) RUNS[k] = ['C', Object.assign({}, o, use('C', noGate))];

async function main() {
  mkdirSync(OUT, {recursive: true}); pace(60);
  let info = []; try { info = await get('/fapi/v1/exchangeInfo'); } catch (e) { log('contract details unavailable, default fees used:', e.message); }
  const T = {}, skipped = {}, coins = [], rejects = {}; let t0 = Infinity, t1 = 0, fundFrom = Infinity;
  for (const sym of CFG.coins) {
    const {rows, fund} = await load(sym), bad = M.validate(rows, M.M15, {min: 20000});
    if (bad.length) { skipped[sym] = bad; log('skip', sym, JSON.stringify(bad)); continue; }
    const c = info.find(x => x.symbol === sym) || {}, base = {takerPct: c.takerPct || M.CONF.takerPct, makerPct: c.makerPct || M.CONF.makerPct}, P = M.prepare({m15: rows}, M.CONF, c.tick || 0);
    const warm = rows[0][0] + BT.warmupDays * DAY, from = rows.findIndex(r => r[0] >= warm); t0 = Math.min(t0, warm); t1 = Math.max(t1, rows[rows.length - 1][0] + M.M15); if (fund[0]) fundFrom = Math.min(fundFrom, fund[0][0]);
    for (const [k, [m, o]] of Object.entries(RUNS)) {
      const C = M.conf(Object.assign({}, base, o)), r = m === 'A' ? M.baseline(P, C, {from}) : M.run(P, C, {from});
      (T[k] = T[k] || []).push(...M.trades(P, r, C, fund).map(x => Object.assign(x, {sym})));
      if (k === 'C') for (const q in r.rejects) rejects[q] = (rejects[q] || 0) + r.rejects[q];
    }
    coins.push({sym, candles: rows.length, from: rows[0][0], to: rows[rows.length - 1][0] + M.M15, tick: c.tick || null, takerPct: base.takerPct, makerPct: base.makerPct}); log(sym, rows.length, 'candles');
  }
  if (coins.length < CFG.coins.length * 0.6) throw new Error('too few coins with clean history: ' + coins.length);
  const cut1 = t0 + (t1 - t0) * BT.split[0], cut2 = t0 + (t1 - t0) * (BT.split[0] + BT.split[1]), part = {train: x => x.t < cut1, val: x => x.t >= cut1 && x.t < cut2, test: x => x.t >= cut2, all: () => true};
  const cutUp = (l, key) => Object.fromEntries(Object.entries(part).map(([p, f]) => [p, M.stats(l.filter(f), key)]));
  const by = (l, f) => { const g = {}; for (const x of l) (g[f(x)] = g[f(x)] || []).push(x); return Object.fromEntries(Object.entries(g).sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, v]) => [k, M.stats(v)])); };
  const full = l => ({parts: cutUp(l), stress: cutUp(l, 'stress'), dir: by(l, x => x.dir > 0 ? 'LONG' : 'SHORT'), coins: by(l, x => x.sym), regimes: by(l, x => x.regime), quarters: by(l, x => { const d = new Date(x.t); return d.getUTCFullYear() + ' Q' + (Math.floor(d.getUTCMonth() / 3) + 1); }), limited: cutUp(M.portfolio(l))});
  const models = {}; for (const k of ['A', 'B', 'C']) models[k] = {label: M.MODELS[k].label, gate: full(T[k]), raw: full(T[k + ' raw'])};
  const c = models.C.gate, oos = M.stats(T.C.filter(x => x.t >= cut1)), te = c.parts.test, st = c.stress.test;
  // validated only if the untouched test part is clearly positive after costs, also under stressed costs, with enough trades
  const checks = {oosTrades: oos.n >= BT.minOosTrades, valPositive: c.parts.val.exp > 0, testPositive: te.n > 0 && te.expCI[0] > 0, stressPositive: st.exp > 0};
  const rep = {t: Date.now(), source: 'Bitget USDT-M futures, 15M candles; 1H and 4H built from them', from: t0, to: t1, cuts: [cut1, cut2], coins, skipped, conf: M.CONF, risk: M.RISK, fundingFrom: Number.isFinite(fundFrom) ? fundFrom : null,
    models, oosC: oos, finalBasis: cutUp(T['C final']), ablation: Object.fromEntries(Object.keys(RUNS).filter(k => '+-'.includes(k[0]) || k.startsWith('tp ')).map(k => [k, cutUp(T[k])])), rejects,
    verdict: {validated: Object.values(checks).every(Boolean), limited: !checks.oosTrades, checks, minOosTrades: BT.minOosTrades},
    trades: ['A', 'B', 'C'].flatMap(m => T[m].map(x => [m, x.sym, x.t, x.xt, x.dir, x.regime, +x.net.toFixed(3), x.end]))};
  writeFileSync(join(OUT, 'smc-backtest.json'), JSON.stringify(rep));
  for (const [k, l] of Object.entries(T)) { const s = cutUp(l); log(k.padEnd(24), ['train', 'val', 'test', 'all'].map(p => `${p} n${s[p].n} ${s[p].exp ?? '-'}R PF ${s[p].pf ?? '-'}`).join(' | ')); }
  log('verdict', JSON.stringify(rep.verdict));
}
main().catch(e => { console.error(e); process.exit(1); });
