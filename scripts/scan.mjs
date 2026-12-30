// Crypto Academy Telugu · server scan (every 5 minutes)
// 1. scans the market with the same engine as the website (Bitget USDT-M futures only)
// 2. publishes setups to the live track record at the price the server saw, and follows them with the half-at-1R plan
// 3. posts new validated high-score setups, partial exits and results to Telegram
// Usage: node scripts/scan.mjs --prev <folder with last data> --out <output folder>
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {get, getJSON, pickMarket} from './exchange.mjs';
import {coingecko} from './coingecko.mjs';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const E = require(join(here, '..', 'assets', 'engine.js'));
const A = require(join(here, '..', 'assets', 'analysis.js'))(E), X = require(join(here, '..', 'assets', 'scanners.js'))(E, A), M = require(join(here, '..', 'assets', 'smc.js'))(E, A);
const CFG = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'));
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const PREV = arg('--prev') || 'prev', OUT = arg('--out') || 'out';
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN, TG_CHAT = process.env.TELEGRAM_CHAT_ID;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const readJSON = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { return d; } };
const fp = x => { const a = Math.abs(x); return a >= 1000 ? x.toLocaleString('en-US', {maximumFractionDigits: 2}) : a >= 1 ? x.toFixed(4) : x.toFixed(Math.min(12, Math.ceil(-Math.log10(a)) + 3)); };
const esc = s => String(s).replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));
const round = x => +(+x).toPrecision(8);

async function tg(method, body) {
  if (!TG_TOKEN || !TG_CHAT) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/${method}`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({chat_id: TG_CHAT, ...body})});
    const j = await r.json(); if (!j.ok) log('telegram error:', j.description); return j.ok ? j.result : null;
  } catch (e) { log('telegram failed:', e.message); return null; }
}
/* Telegram post in the published format: every level, the net reward : risk after costs, and the gate checks */
const LAYER = {A: 'Trend', B: 'Structure', C: 'Liquidity', D: 'Volume & momentum', E: 'Derivatives', F: 'Risk', G: 'Data quality'};
function setupText(r, s, v, market, g) {
  const base = r.sym.replace(/USDT$/, ''), stopPct = (Math.abs(r.entry - r.sl) / r.entry * 100).toFixed(2), tf = E.TF[r.tf].label;
  const rr = r.tpR || E.CONF.rr, c = r.costR || 0, netRR = ((rr - c) / (1 + c)).toFixed(2), blend = (E.CONF.partialPct * E.CONF.partial + (1 - E.CONF.partialPct) * rr).toFixed(2);
  const warn = (s.warn || []).map(w => w.k === 'wall' ? `Swing level at ${fp(w.v)} (${w.r.toFixed(1)}R) before the target` : w.k === 'crowd' ? 'Funding shows a crowded trade' : w.k === 'oi' ? 'Open interest jumped' : w.k === 'news' ? 'High-impact news soon: ' + w.v : '').filter(Boolean);
  const layers = g ? Object.keys(LAYER).map(L => { const xs = g.checks.filter(x => x.layer === L && x.pass != null); if (!xs.length) return null; const ok = xs.every(x => x.pass); const man = xs.some(x => x.mandatory); return `• ${LAYER[L]}: ${ok ? 'PASS' : man ? 'FAIL' : 'weak (optional)'}`; }).filter(Boolean) : [];
  return `<b>CRYPTO ACADEMY TELUGU INTELLIGENCE</b>\n` + (r.track === 'opp' ? `🟡 <b>OPPORTUNITY SIGNAL · lower confidence</b>\nExtra setup for a quiet day (${r.oppRule === '1h-strict' ? '1H breakout with 4H and 1D agreeing' : 'short in extreme fear'}). Backtest: about 0R per trade on average. Use smaller size.\n` : `🟢 <b>CORE SIGNAL</b>\n`) + `\n` +
    `PAIR: <b>${esc(base)}USDT${market === 'futures' ? ' PERP' : ''}</b>\nDIRECTION: <b>${r.dir > 0 ? '🟢 LONG' : '🔴 SHORT'}</b>\nSTRATEGY: ${esc(r.type)} (V3) · ${tf}\n\n` +
    `ENTRY: <code>${fp(r.entry)}</code> (valid up to <code>${fp(r.entry + r.dir * E.CONF.entryTolR * r.R)}</code>)\nSTOP LOSS: <code>${fp(r.sl)}</code> (${stopPct}%)\n` +
    `TP1: <code>${fp(r.tp1)}</code> (${E.CONF.partial}R · close ${Math.round(E.CONF.partialPct * 100)}%, stop to entry)\nTP2: <code>${fp(r.tp2)}</code> (${rr}R · just before the next swing level)\n\n` +
    `RISK/REWARD: 1 : ${rr} (net after est. costs 1 : ${netRR}; about ${blend}R if both targets hit)\nCAT SCORE: ${r.score}/100 · ${r.score >= 75 ? '🟢 High conviction' : r.score >= 60 ? '🟡 Watchlist' : '⚪ Early'} (a ranking, not a win probability)\n` +
    (r.marketRegime ? `MARKET REGIME: BTC daily ${r.marketRegime}\n` : '') +
    (s.conf?.fng != null ? `SENTIMENT: Fear & Greed ${s.conf.fng}\n` : '') +
    (layers.length ? `\nCONFIRMATION:\n${layers.join('\n')}\n` : '') +
    `\nINVALIDATION: price trades through ${fp(r.sl)}.` +
    (v ? `\nBACKTEST (out-of-sample): ${v.oos.n} trades, ${(v.oos.avgR >= 0 ? '+' : '') + v.oos.avgR}R per trade after costs` : '') +
    (warn.length ? '\n⚠️ ' + warn.map(esc).join('\n⚠️ ') : '') +
    `\n\nSIGNAL ID: <code>${esc(r.id)}</code>` +
    `\nData: Bitget USDT-M futures (last price). Risk at most 0.5–1% of capital per trade. Crypto products are unregulated and can be highly risky. Educational only, not financial advice.` + (CFG.siteUrl ? `\n<a href="${esc(CFG.siteUrl)}">${esc(CFG.brand)}</a>` : `\n${esc(CFG.brand)}`);
}

async function main() {
  mkdirSync(OUT, {recursive: true});
  const now = Date.now();
  const pm = await pickMarket(CFG.market || 'futures'); if (pm.note) log(pm.note);
  const bt = readJSON(join(PREV, 'backtest.json'), null);
  log(`scanning ${pm.market}…`, bt ? `deep backtest from ${new Date(bt.t).toISOString().slice(0, 10)}` : 'no deep backtest yet');
  let fng = null;
  try { fng = E.parseFng(await getJSON(E.FNG_URL)); log(`fear & greed: ${fng.length} days, latest ${fng[fng.length - 1]?.[1]}`); }
  catch (e) { log('fear & greed unavailable, sentiment filter skipped this run:', e.message); }
  /* Setups are decided on closed 4H / 1D candles, so the wide universe is scanned once after every 4H close;
     the runs in between scan the most traded coins plus every coin that has a setup on the board. */
  const U = CFG.universe || {}, prevLatest = readJSON(join(PREV, 'latest.json'), null);
  const last4h = Math.floor(now / 144e5) * 144e5;
  const full = process.env.CAT_FULL === '1' || !prevLatest?.fullScanAt || prevLatest.fullScanAt < last4h;
  const extraSyms = full ? [] : [...new Set((prevLatest?.setups || []).filter(s => ['active', 'tp1'].includes(s.status)).map(s => s.sym))];
  log(full ? `full scan: up to ${U.fullCoins || 300} coins` : `quick scan: top ${U.quickCoins || 40} + ${extraSyms.length} coins with setups`);
  /* every Bitget USDT-M crypto perpetual with enough volume is scanned; the gate's spread and order-book checks
     decide what is tradable. CoinGecko adds each coin's name, market-cap rank and market cap (refreshed every
     12 hours, kept for a day if CoinGecko does not answer). */
  let cg = prevLatest?.cg && now - prevLatest.cg.at < 864e5 && prevLatest.cg.map ? prevLatest.cg : null;
  if (!cg || now - cg.at > 12 * 36e5) {
    try {
      const C = await coingecko(), tick = await get(E.PATHS[pm.market].tick);
      if (C.coins >= 250) {
        const map = {}; for (const t of tick) if (/USDT$/.test(t.symbol)) { const x = C.lookup(t.symbol.slice(0, -4)); if (x) map[t.symbol] = [x.rank, x.mcap, x.name, x.id]; }
        cg = {at: now, coins: C.coins, map, error: C.error};
      } else log('coingecko: too few coins', C.coins, C.error);
    } catch (e) { log('coingecko failed:', e.message); }
  }
  log(cg ? `coingecko: ${Object.keys(cg.map).length} Bitget coins matched (top ${cg.coins} by market cap)` : 'coingecko unavailable this run');
  /* scanner readings (information only, see assets/scanners.js) of every scanned coin on 1H, 4H and 1D.
     1H candles are loaded on full scans and on the first run after an hourly close. */
  const prevScanners = readJSON(join(PREV, 'scanners.json'), null), readings = {}, hourClose = X.lastClose('1h', now);
  const hourly = !prevScanners || !(prevScanners.hourAt >= hourClose);
  const scan = await E.scanMarket(get, {
    with1h: full || hourly,
    onCoin: (sym, D) => { const c = readings[sym] = {}; for (const tf of ['1h', '4h', '1d']) { const x = D[tf] && X.tfScan(D[tf], now); if (x) c[tf] = x; } },
    market: pm.market, fng, keepData: false, concurrency: full ? 8 : 6,
    coins: full ? (U.fullCoins || 300) : (U.quickCoins || 40), extraSyms,
    filters: bt?.filters?.enabled, validation: bt, maxCostR: bt?.maxCostR ?? null,
    minQuoteVolumeUsd: full ? (U.fullMinQuoteVolumeUsd ?? U.minQuoteVolumeUsd) : U.minQuoteVolumeUsd,
    excludedSymbols: CFG.universe?.excludedSymbols,
    maxSpreadBps: CFG.liquidity?.maxSpreadBps,
    requireLiveBook: CFG.liquidity?.requireLiveBook,
    minScore: CFG.minScoreToRecord, requireSentiment: true, opportunity: (CFG.opportunity || {}).enabled !== false,
    onProg: (d, n) => { if (d % 25 === 0) log(`coins ${d}/${n}`); }
  });
  log(`scanned ${scan.coins} coins: ${scan.setups.length} setups, ${scan.blocked.length} blocked by filters`);
  /* quick scans cover the top coins only: keep the last full scan's scanner rows for the others, and their gate
     candidates while they still belong to the current closed candle (a newer candle needs a fresh check) */
  if (!full && prevLatest) {
    const seen = new Set(scan.syms), lastClose = {'4h': Math.floor(now / 144e5) * 144e5 - 1, '1d': Math.floor(now / 864e5) * 864e5 - 1};
    scan.rows = (scan.rows || []).concat((prevLatest.rows || []).filter(r => !seen.has(r.sym)).map(r => Object.assign({}, r, {from: r.from || prevLatest.fullScanAt || prevLatest.t})));
    scan.candidates = (scan.candidates || []).concat((prevLatest.candidates || []).filter(g => !seen.has(g.sym) && g.t === lastClose[g.tf]));
  }
  { const v = {}; for (const g of scan.candidates || []) v[g.verdict] = (v[g.verdict] || 0) + 1; log(`gate: ${(scan.candidates || []).length} candidates`, JSON.stringify(v)); }
  const livePrices = {};
  try {
    const rows = await get('/fapi/v1/ticker/price');
    for (const row of (Array.isArray(rows) ? rows : [rows])) {
      if (row?.symbol && Number.isFinite(+row.price)) livePrices[row.symbol] = +row.price;
    }
    for (const sym of scan.syms) if (livePrices[sym] > 0) scan.prices[sym] = livePrices[sym];
  } catch (e) { log('fresh ticker-price snapshot unavailable; no new records this run:', e.message); }
  try { await E.applyDerivs(scan, get); log('funding / OI applied'); } catch (e) { log('futures funding/OI unavailable:', e.message); scan.derivs = false; }
  for (const r of scan.rows || []) { const x = cg && cg.map[r.sym]; r.cgRank = x ? x[0] : null; r.mcap = x ? x[1] : null; r.cgName = x ? x[2] : null; }
  for (const g of scan.candidates || []) if (!g.checks.some(x => x.key === 'mcap')) {
    const x = cg && cg.map[g.sym];
    g.checks.push({layer: 'C', key: 'mcap', mandatory: false, pass: !cg ? null : !!(x && x[1] >= 2e7), value: x ? x[1] : cg ? 'not in CoinGecko top ' + cg.coins : 'n/a'});
  }
  /* our own open-interest and spread history: Bitget publishes no OI history, so every run keeps one sample per
     coin per hour (26 h kept). The 24 h OI change and the spread's normal level come only from these real
     observations; until a coin has a sample from about a day ago its OI change stays unavailable. */
  const mh = readJSON(join(PREV, 'market-hist.json'), {syms: {}});
  for (const r of scan.rows || []) {
    if (r.from) continue;   // carried from the last full scan: not a new observation
    const h = mh.syms[r.sym] = (mh.syms[r.sym] || []).filter(x => x[0] > now - 26 * 36e5);
    if (!h.length || now - h[h.length - 1][0] >= 55 * 60000) h.push([now, r.oiUsd ?? null, r.spreadBps ?? null, r.price]);
    const old = h.filter(x => x[0] <= now - 20 * 36e5 && x[0] >= now - 28 * 36e5 && x[1] > 0)[0];
    r.oiChg24 = old && r.oiUsd ? +((r.oiUsd / old[1] - 1) * 100).toFixed(1) : null;
    const ago = (lo, hi) => h.filter(x => x[0] <= now - lo && x[0] >= now - hi && x[1] > 0).pop();
    const o1 = ago(45 * 60000, 2 * 36e5), o4 = ago(3.5 * 36e5, 5 * 36e5);
    r.oiChg1 = o1 && r.oiUsd ? +((r.oiUsd / o1[1] - 1) * 100).toFixed(1) : null;
    r.oiChg4 = o4 && r.oiUsd ? +((r.oiUsd / o4[1] - 1) * 100).toFixed(1) : null;
    r.pxChg4 = o4 && o4[3] ? +((r.price / o4[3] - 1) * 100).toFixed(2) : null;
    r.pxChg24 = old && old[3] ? +((r.price / old[3] - 1) * 100).toFixed(2) : null;
    const sp = h.map(x => x[2]).filter(x => x != null).sort((a, b) => a - b);
    r.spreadMed = sp.length >= 6 ? sp[Math.floor(sp.length / 2)] : null;
    r.oiHours = h.length ? Math.round((now - h[0][0]) / 36e5) : 0;
  }
  for (const k of Object.keys(mh.syms)) if (!mh.syms[k].some(x => x[0] > now - 26 * 36e5)) delete mh.syms[k];
  mh.t = now;
  // gate evidence from that history (optional: it never decides alone)
  for (const g of scan.candidates || []) {
    const r = (scan.rows || []).find(x => x.sym === g.sym); if (!r || g.checks.some(x => x.key === 'oiChange')) continue;
    const crowded = g.checks.find(x => x.key === 'funding' && x.pass === false);
    g.checks.push({layer: 'E', key: 'oiNow', mandatory: false, pass: r.oiUsd ? true : null, value: r.oiUsd || 'n/a'});
    g.checks.push({layer: 'E', key: 'oiChange', mandatory: false, pass: r.oiChg24 == null ? null : !(crowded && r.oiChg24 > E.CONF.oiJump), value: r.oiChg24 == null ? `collecting (${r.oiHours}h of 24h)` : r.oiChg24});
    // price and OI together: rising OI with the move = new positions behind it; falling OI = mostly closing positions
    g.checks.push({layer: 'E', key: 'oiPrice', mandatory: false, pass: r.oiChg24 == null || r.pxChg24 == null ? null : !(r.pxChg24 * g.dir > 0 && r.oiChg24 < -5), value: r.oiChg24 == null ? 'n/a' : `price ${r.pxChg24 > 0 ? '+' : ''}${r.pxChg24}% · OI ${r.oiChg24 > 0 ? '+' : ''}${r.oiChg24}%`});
    const sp = g.checks.find(x => x.key === 'spread');
    g.checks.push({layer: 'C', key: 'spreadStable', mandatory: false, pass: r.spreadMed == null || !sp || typeof sp.value !== 'number' ? null : sp.value <= Math.max(2 * r.spreadMed, r.spreadMed + 5), value: r.spreadMed == null ? 'collecting' : 'median ' + r.spreadMed + ' bps'});
    g.optionalTotal = g.checks.filter(x => !x.mandatory && x.pass != null).length; g.optionalPass = g.checks.filter(x => !x.mandatory && x.pass).length;
  }
  /* positioning for the most traded coins and every gate candidate (Bitget market data, as Bitget reports it):
     accounts long vs short and taker buy vs sell volume, hourly. Liquidation data is not public on Bitget. */
  {
    const fresh = (scan.rows || []).filter(r => !r.from).sort((a, b) => b.vol - a.vol);
    const watch = [...new Set([...fresh.slice(0, 40).map(r => r.sym), ...(scan.candidates || []).map(g => g.sym)])];
    let okN = 0;
    await E.pool(watch, 4, async sym => {
      const r = scan.rows.find(x => x.sym === sym); if (!r) return;
      // Bitget leaves the long/short ratio empty for some coins: that coin then shows it as unavailable
      try {
        const ls = await get(`/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=1h&limit=30`);
        const L = ls[ls.length - 1], L24 = L ? ls.filter(x => x.timestamp <= L.timestamp - 23 * 36e5).pop() : null;
        r.ls = L ? +L.longShortRatio.toFixed(2) : null; r.lsLong = L ? +(L.longAccount * 100).toFixed(1) : null;
        r.lsChg24 = L && L24 ? +((L.longShortRatio / L24.longShortRatio - 1) * 100).toFixed(1) : null;
      } catch (e) { r.ls = null; r.lsLong = null; r.lsChg24 = null; }
      try {
        const tk = await get(`/futures/data/takerlongshortRatio?symbol=${sym}&period=1h&limit=30`);
        const sum = n => { const xs = tk.slice(-n), b = xs.reduce((a, x) => a + x.buyVol, 0), s0 = xs.reduce((a, x) => a + x.sellVol, 0); return s0 > 0 && xs.length === n ? +(b / s0).toFixed(2) : null; };
        r.taker1 = sum(1); r.taker4 = sum(4); r.taker24 = sum(24); r.posAt = now; okN++;
      } catch (e) {}
    });
    log(`positioning: ${okN}/${watch.length} coins`);
  }
  /* 1H readings for the rest of the 100 most traded coins, once after every hourly close. Coins outside the top 100
     are read at the full scan after each 4H close and keep that reading, with its own time, until the next one. */
  let tickAll = [];
  try { tickAll = await get(E.PATHS.futures.tick); } catch (e) { log('scanner tickers unavailable:', e.message); }
  let hourAt = prevScanners?.hourAt || 0;
  if (hourly && tickAll.length) {
    const top = E.universe(tickAll, {minQuoteVolumeUsd: U.fullMinQuoteVolumeUsd ?? U.minQuoteVolumeUsd, excludedSymbols: U.excludedSymbols}).sort((a, b) => +b.quoteVolume - +a.quoteVolume).slice(0, 100).map(x => x.symbol);
    const due = top.filter(s => !(readings[s]?.['1h']?.ct >= hourClose)); let failed = 0;
    await E.pool(due, 6, async sym => {
      try { const x = X.tfScan(X.load(await get(`${E.PATHS.futures.kl}?symbol=${sym}&interval=1h&limit=${X.LIMITS['1h']}`), 36e5), now); if (x) (readings[sym] = readings[sym] || {})['1h'] = x; }
      catch (e) { failed++; }
    });
    // a few coins may fail; when many do, the next run tries again
    if (failed <= top.length / 10) hourAt = hourClose;
    log(`scanners: 1H refreshed for ${due.length - failed}/${due.length} more coins of the top ${top.length}`);
  }
  const tickBy = new Map(tickAll.map(x => [x.symbol, x])), merged = X.mergeReadings(prevScanners?.coins, readings, now, s => !tickAll.length || tickBy.has(s));
  for (const [sym, c] of Object.entries(merged)) {   // price, 24h change and volume are of this run (null when the ticker failed)
    const x = tickBy.get(sym); c.p = x ? +x.lastPrice : null; c.chg = x ? +(+x.priceChangePercent).toFixed(2) : null; c.vol = x ? Math.round(+x.quoteVolume) : null;
  }
  log(`scanners: ${Object.keys(merged).length} coins`);
  /* estimated liquidation levels for the large coins in config.json (a model from open interest, see assets/scanners.js).
     The current open interest is stored on every run, one sample per hour, for 30 days; the levels are worked out
     again after every hourly close. The first run starts from the 26 hours in market-hist.json. */
  const prevOi = readJSON(join(PREV, 'oi-hist.json'), null), prevLiq = readJSON(join(PREV, 'liqmap.json'), null), oiHist = {t: now, syms: {}}, liq = {t: now, coins: {}};
  await E.pool((CFG.liquidationMap || {}).coins || [], 4, async sym => {
    const x = tickBy.get(sym), at = x && +x.closeTime || now;
    const list = prevOi?.syms?.[sym] || (mh.syms[sym] || []).filter(s => s[1] > 0 && s[3] > 0).reduce((a, s) => X.addOi(a, s[0], s[1] / s[3]), []);
    const oi = oiHist.syms[sym] = X.addOi(list, at, x ? +x.openInterest : null), old = prevLiq?.coins?.[sym];
    if (old) liq.coins[sym] = old;
    if (!x || (old && old.hourAt >= hourClose)) return;
    try {
      const hrs = X.closed(X.load(await get(`${E.PATHS.futures.kl}?symbol=${sym}&interval=1h&limit=${X.LIQ.days * 24 + 1}`), 36e5), now), m = X.liqMap(hrs, oi, +x.lastPrice, now);
      if (m) liq.coins[sym] = Object.assign({at: now, hourAt: hourClose, price: +x.lastPrice}, m);
    } catch (e) { log('liquidation estimate failed for', sym, e.message); }
  });
  liq.coins = Object.fromEntries(((CFG.liquidationMap || {}).coins || []).filter(s => liq.coins[s]).map(s => [s, liq.coins[s]]));
  log(`liquidation estimate: ${Object.keys(liq.coins).length} coins`);
  /* SMC 15M (assets/smc.js): one reading per coin after every 15M close, and a paper record of every confirmed signal.
     Paper only: signals can be posted to Telegram (smc.telegram in config.json), nothing is ever sent to the exchange. */
  const smc = await smcScan(tickBy, now);
  /* Market Mood (deterministic, every factor shown on the site):
     BTC 1D trend ±2 · BTC 4H trend ±1 · breadth (60%+ of coins up +1, 40% or less −1) ·
     open interest of the 40 largest markets vs BTC's 24h move (OI up 3%+ with BTC up +1, with BTC down −1) ·
     funding extremes as squeeze risk (average above +0.05% per 8h −1, below −0.03% +1).
     Bullish at +2 or more, Bearish at −2 or less, otherwise Neutral. */
  scan.mood = E.marketMood((scan.rows || []).filter(r => !r.from), scan.btc, now);
  log(`mood: ${scan.mood.label} (${scan.mood.score})`);


  let events = [];
  try { events = E.parseFF(await getJSON('https://nfs.faireconomy.media/ff_calendar_thisweek.json')); } catch (e) { log('calendar unavailable:', e.message); }
  for (const e of readJSON(join(here, '..', 'data', 'events.json'), [])) { const t = Date.parse(e.time); if (isFinite(t)) events.push({title: e.title, time: t, impact: 'High'}); }
  events = events.filter(e => e.time > now - DAYMS && e.time < now + 7 * DAYMS).sort((a, b) => a.time - b.time);
  E.applyNews(scan, events, now);

  /* ---- live track record ---- */
  const hist = readJSON(join(PREV, 'history.json'), {records: []});
  const known = new Set(hist.records.map(r => r.id)), fresh = [];
  // a record is published at the price the server sees now, with the setup's own target in R
  const recordOf = (s, extra = {}) => {
    const p = +livePrices[s.sym], R = (p - s.sl) * s.dir;
    if (!(p > 0 && R > 0) || R > 4 * s.atr || (p - s.entry) * s.dir > E.CONF.entryTolR * s.R) return null;
    const recordCostR = E.costR(p, R);
    if (recordCostR > (bt?.maxCostR ?? E.CONF.maxCostR)) return null;
    return Object.assign({
      id:s.id,sym:s.sym,tf:s.tf,dir:s.dir,type:s.type,market:scan.market,
      entry:round(p),sl:s.sl,R:round(R),
      tp1:round(p+s.dir*E.CONF.partial*R),tp2:round(p+s.dir*(s.tpR||E.CONF.rr)*R),tpR:s.tpR||E.CONF.rr,
      score:s.score,valid:s.valid??null,t:s.t,rec:now,status:'open',
      costR:round(recordCostR),spreadBps:s.spreadBps,quoteVolume:s.quoteVolume,
      marketRegime:s.marketRegime,stopAtrMult:s.stopAtrMult,
      monitorState:null,lastMonitoredAt:0,fullOpen:true
    }, extra);
  };
  /* 🟢 core track (the 4H / 1D breakout rules; off while config strategy.publishBreakout is false) */
  const publishBreakout = (CFG.strategy || {}).publishBreakout !== false;
  for (const s of publishBreakout ? scan.setups : []) {
    if (s.track === 'opp') continue;
    if (s.status !== 'active' || s.tradeable !== true || s.age > 1 || s.paused || s.score < CFG.minScoreToRecord || known.has(s.id)) continue;
    if (s.verdict !== 'APPROVED') continue;   // only setups the Intelligence Gate approved are published
    if (bt && s.valid === false && !CFG.recordUnvalidated) continue;
    const r = recordOf(s); if (!r) continue;
    hist.records.push(r); fresh.push({r, s}); known.add(r.id);
  }
  /* 🟡 opportunity track (config opportunity.enabled; off since V4, its open trades are still followed below): only while the day (India time) has fewer than minDaily published setups, at most
     maxDaily a day, best score first. Labelled everywhere and kept apart in the record. */
  if ((CFG.opportunity || {}).enabled !== false) {
    const O = Object.assign({minDaily: 3, maxDaily: 3}, CFG.opportunity || {});
    const IST = 5.5 * 36e5, dayStart = Math.floor((now + IST) / 864e5) * 864e5 - IST;
    const today = hist.records.filter(r => r.rec >= dayStart), oppToday = today.filter(r => r.track === 'opp').length;
    let need = Math.min(O.maxDaily - oppToday, O.minDaily - today.length);
    const pool0 = scan.setups.filter(s => s.track === 'opp' && s.verdict === 'APPROVED' && s.status === 'active' && s.age <= 1 && !s.paused && !known.has(s.id)).sort((a, b) => b.score - a.score);
    for (const s of pool0) { if (need <= 0) break; const r = recordOf(s, {track: 'opp', oppRule: s.oppRule}); if (!r) continue; hist.records.push(r); fresh.push({r, s}); known.add(r.id); need--; }
    log(`opportunity track: ${today.length} published today, ${pool0.length} candidates, ${fresh.filter(x => x.r.track === 'opp').length} added`);
  }
  for (const r of hist.records.filter(r => r.status === 'open' || r.status === 'tp1' || r.fullOpen)) {
    const P = E.PATHS.futures;   // older spot records are followed on the futures contract too
    let cursor = r.lastMonitoredAt ? r.lastMonitoredAt + 1 : Math.ceil(r.rec / 60000) * 60000;
    let raw = [];
    try {
      for (let page = 0; page < 8; page++) {
        const batch = await get(`${P.kl}?symbol=${r.sym}&interval=1m&startTime=${cursor}&limit=1000`);
        if (!Array.isArray(batch) || !batch.length) break;
        raw.push(...batch);
        cursor = +batch[batch.length - 1][6] + 1;
        if (batch.length < 1000) break;
      }
    } catch (e) {
      // published before the switch to Bitget, on a contract Bitget does not list: it can no longer be followed honestly
      if (/does not exist|has been removed/i.test(e.message)) { r.status = 'void'; r.fullOpen = false; r.voidReason = 'Not listed on Bitget USDT-M futures'; r.closedAt = now; log('void (not on Bitget):', r.sym); }
      else log('1m monitor unavailable for', r.sym, e.message);
      continue;
    }
    if (!raw.length) continue;
    const res = E.resolveIntrabarRecord(r, raw, now);
    r.monitorState = res.state;
    r.lastMonitoredAt = res.state?.lastCloseAt || r.lastMonitoredAt || 0;
    if (res.part && r.status === 'open') { r.status = 'tp1'; r.tp1At = r.lastMonitoredAt || now; }
    if (res.full) { r.rFull = res.full.r; r.fullRes = res.full.res; r.fullOpen = false; }
    if (r.status === 'open' || r.status === 'tp1') {
      if (res.plan) { r.status = res.plan.status; r.r = res.plan.r; r.closedAt = res.plan.at || now; }
    }
  }
  const cutoff = now - (CFG.historyDays || 180) * DAYMS;
  hist.records = hist.records.filter(r => r.rec >= cutoff || r.status === 'open' || r.status === 'tp1');
  log(`record: ${fresh.length} new, ${hist.records.filter(r => r.status === 'open' || r.status === 'tp1').length} open`);

  /* ---- Telegram ---- */
  if (TG_TOKEN && TG_CHAT) {
    const t = CFG.telegram; let posted = 0;
    for (const {r, s} of fresh.filter(x => x.s.tradeable === true && (x.r.track === 'opp' ? t.postOpportunity !== false : x.r.score >= t.minScore && t.timeframes.includes(x.r.tf))).sort((a, b) => (a.r.track === 'opp') - (b.r.track === 'opp') || b.r.score - a.r.score)) {
      if (posted >= t.maxPostsPerRun) break;
      const m = await tg('sendMessage', {text: setupText(r, s, bt?.combos?.[r.tf + '|' + r.type], scan.market, (scan.candidates || []).find(g => g.sym === r.sym && g.tf === r.tf && g.t === s.t)), parse_mode: 'HTML', disable_web_page_preview: true});
      if (m) { r.msg = m.message_id; posted++; }
    }
    if (t.postResults) for (const r of hist.records.filter(r => r.msg)) {
      if (r.status === 'tp1' && !r.toldTp1) { if (await tg('sendMessage', {text: `🟡 TP1 hit (${+((r.tp1 - r.entry) / (r.entry - r.sl)).toFixed(1)}R): half closed, stop moved to entry ${fp(r.entry)}. The rest is now risk-free.`, reply_to_message_id: r.msg})) r.toldTp1 = true; }
      if (!['open', 'tp1'].includes(r.status) && !r.told) {
        const txt = r.status === 'win' ? `✅ TP2 hit (${r.tpR || +((r.tp2 - r.entry) / (r.entry - r.sl)).toFixed(1)}R). Plan result: +${r.r}R after fees.` : r.status === 'be' ? `⚪ Rest stopped at entry after TP1. Plan result: +${r.r}R after fees.` : r.status === 'loss' ? `❌ Stopped out. ${r.r}R after fees.` : `⏱ Time limit reached without stop or TP2. Plan result: ${r.r > 0 ? '+' : ''}${r.r}R.`;
        if (await tg('sendMessage', {text: txt, reply_to_message_id: r.msg})) r.told = true;
      }
    }
    if (CFG.smc.telegram) posted += await smcPosts(smc, readJSON(join(PREV, 'smc-backtest.json'), null));
    log(`telegram: ${posted} posted`);
  } else log('telegram: no token / chat id set');

  /* ---- write ---- */
  const latest = {t: now, strategy: {active: (CFG.strategy || {}).active || 'breakout', publishBreakout}, cg: cg || null, fullScanAt: full ? now : prevLatest?.fullScanAt ?? null, universeSize: full ? scan.coins : prevLatest?.universeSize ?? scan.coins, scanKind: full ? 'full' : 'quick', market: scan.market, note: pm.note, coins: scan.coins, syms: scan.syms, setups: scan.setups, blocked: scan.blocked.slice(0, 40), candidates: scan.candidates || [], rows: scan.rows || [], minScore: scan.minScore, mood: scan.mood || null, stats: scan.stats, btc: scan.btc, marketRegime: scan.marketRegime, liquidity: scan.liquidity, maxCostR: scan.maxCostR, derivs: scan.derivs, filters: scan.filters, sentiment: scan.sentiment, validated: bt ? Object.keys(bt.combos).filter(k => bt.combos[k].on) : null, events,
    chg: Object.fromEntries(scan.syms.map(s => [s, scan.chg[s]])), prices: Object.fromEntries(scan.syms.map(s => [s, scan.prices[s]]))};
  writeFileSync(join(OUT, 'latest.json'), JSON.stringify(latest));
  hist.t = now; writeFileSync(join(OUT, 'history.json'), JSON.stringify(hist));
  writeFileSync(join(OUT, 'market-hist.json'), JSON.stringify(mh));
  writeFileSync(join(OUT, 'scanners.json'), JSON.stringify({t: now, hourAt, source: 'Bitget USDT-M futures, closed candles', coins: merged}));
  writeFileSync(join(OUT, 'oi-hist.json'), JSON.stringify(oiHist));
  writeFileSync(join(OUT, 'liqmap.json'), JSON.stringify(liq));
  writeFileSync(join(OUT, 'smc.json'), JSON.stringify(smc.now)); writeFileSync(join(OUT, 'smc-hist.json'), JSON.stringify(smc.hist));
  if (existsSync(join(PREV, 'smc-backtest.json'))) copyFileSync(join(PREV, 'smc-backtest.json'), join(OUT, 'smc-backtest.json'));
  if (existsSync(join(PREV, 'backtest.json'))) copyFileSync(join(PREV, 'backtest.json'), join(OUT, 'backtest.json'));
  log('done');
}
/* each new signal once, then a reply when TP1 is hit and when it closes. Text: M.postText, also used by the website */
async function smcPosts(smc, bt) {
  let n = 0; const st = bt?.models?.D?.parts?.all || null, R = x => `${x > 0 ? '+' : ''}${x.toFixed(2)}R`;
  for (const r of smc.hist.records) {
    const g = smc.now.coins[r.sym]?.signal;
    if (!r.msg && !r.closed && g && g.signal_id === r.id && Date.now() - r.rec < 20 * 6e4) {
      const m = await tg('sendMessage', {text: M.postText(g, false, st) + (CFG.siteUrl ? `\n${CFG.siteUrl}` : ''), disable_web_page_preview: true}); if (m) { r.msg = m.message_id; n++; }
    }
    if (!r.msg) continue;
    const tp1 = r.log.some(x => x.status === 'TP1_HIT');
    if (tp1 && !r.closed && !r.toldTp1 && await tg('sendMessage', {text: '🟡 TP1 hit: half closed, stop moved to entry (fees included).', reply_to_message_id: r.msg})) r.toldTp1 = true;
    if (r.closed && !r.told) {
      const how = r.status === 'TP2_HIT' ? '✅ TP2 hit' : r.status === 'EXPIRED' ? '⏱ Time limit reached' : tp1 ? '⚪ TP1 hit, rest stopped at entry' : '❌ Stopped out';
      if (await tg('sendMessage', {text: `${how}. Result ${R(r.net)} after costs.`, reply_to_message_id: r.msg})) r.told = true;
    }
  }
  return n;
}
async function smcScan(tickBy, now) {
  const cfg = CFG.smc || {coins: []}, prev = readJSON(join(PREV, 'smc.json'), null), hist = readJSON(join(PREV, 'smc-hist.json'), {records: []}), out = {t: now, source: 'Bitget USDT-M futures, closed candles', coins: {}}, close = Math.floor(now / M.M15) * M.M15 - 1;
  let info = []; try { info = await get('/fapi/v1/exchangeInfo'); } catch (e) { log('smc: contract details unavailable:', e.message); }
  const known = new Set(hist.records.map(r => r.id)); let fresh = 0, bad = 0;
  const kl = (sym, tf, n) => get(`${E.PATHS.futures.kl}?symbol=${sym}&interval=${tf}&limit=${n}`), found = [];   // the same history length everywhere: 1500 / 400 / 1000 candles
  /* BTC's 4H direction is part of the rules: without it there are no signals this run */
  let btc = null; try { const [m15, h1, h4] = await Promise.all([kl('BTCUSDT', '15m', 1500), kl('BTCUSDT', '1h', 400), kl('BTCUSDT', '4h', 1000)]); btc = M.prepare({m15: M.closedRows(m15, M.M15, now), h1: M.closedRows(h1, M.H1, now), h4: M.closedRows(h4, M.H4, now)}); } catch (e) { log('smc: BTC candles unavailable:', e.message); return {now: prev || out, hist}; }
  await E.pool(cfg.coins, 4, async sym => {
    const x = tickBy.get(sym), price = x ? +x.lastPrice : null, old = prev?.coins?.[sym], c = info.find(q => q.symbol === sym);
    if (old && old.ct === close) { out.coins[sym] = Object.assign(old, {price}); return; }
    let r;
    try {
      const [m15, h1, h4] = await Promise.all([kl(sym, '15m', 1500), kl(sym, '1h', 400), kl(sym, '4h', 1000)]);
      r = M.snapshot(sym, {m15, h1, h4}, {now, tick: c?.tick || old?.tick || 0, price, btc, C: M.live(c ? {takerPct: c.takerPct, makerPct: c.makerPct} : {})});
      if (!r.reason) { const v = X.tfScan(X.load(m15, M.M15), now); r.rsiDiv = v?.dv || null; }   // the scanners' divergence rule on 15M
    } catch (e) { r = {sym, t: now, price, status: 'NO_TRADE', reason: 'DATA_QUALITY_FAILURE', reasons: ['data_quality'], quality: [{tf: '15M', code: 'UNAVAILABLE', n: 1}], safety: M.SAFETY}; log('smc: candles unavailable for', sym, e.message); }
    if (r.reason) { bad++; log('smc data quality:', sym, JSON.stringify(r.quality)); }
    out.coins[sym] = r;
    if (r.signal) found.push(r);
  });
  out.coins = Object.fromEntries(cfg.coins.filter(s => out.coins[s]).map(s => [s, out.coins[s]]));
  await E.pool(hist.records.filter(r => !r.closed && r.rec < now - 6e4), 4, async r => {
    try { const from = Math.ceil(r.rec / 6e4) * 6e4, rows = (await get(`${E.PATHS.futures.kl}?symbol=${r.sym}&interval=1m&startTime=${from}&limit=5000`)).filter(q => q[0] + 6e4 <= now); Object.assign(r, M.follow(r, rows)); }
    catch (e) { log('smc: 1m candles unavailable for', r.sym, e.message); }
  });
  /* new signals after the open ones were updated, inside the account limits (M.RISK); a signal over a limit is shown but not followed or posted */
  const day0 = Math.floor(now / DAYMS) * DAYMS, lost = hist.records.filter(r => r.closed >= day0).reduce((a, r) => a + r.net, 0);
  for (const r of found.sort((a, b) => a.sym < b.sym ? -1 : 1)) {
    const g = r.signal, open = hist.records.filter(q => !q.closed); if (known.has(g.signal_id) || open.some(q => q.sym === r.sym)) continue;
    if (!M.allowed(open, lost, g.side === 'LONG' ? 1 : -1)) { r.limit = true; log('smc: over the account limits, not followed:', g.signal_id); continue; }
    const rec = M.paperOf(g, r.price, now); if (rec) { rec.lev = g.leverage.max; rec.why = g.reasons; hist.records.push(rec); known.add(rec.id); fresh++; log('smc paper signal:', rec.id); }
  }
  hist.t = now; hist.records = hist.records.filter(r => !r.closed || r.rec >= now - (CFG.historyDays || 365) * DAYMS);
  log(`smc: ${Object.keys(out.coins).length} coins, ${bad} with data problems, ${fresh} new paper signals, ${hist.records.filter(r => !r.closed).length} open`);
  return {now: out, hist};
}
const DAYMS = 864e5;
main().catch(e => { console.error(e); process.exit(1); });
