// Crypto Academy Telugu · backend scan (runs in GitHub Actions every 5 minutes)
// 1. scans the market with the same engine as the website
// 2. records every new setup (score >= minScoreToRecord) in history.json and resolves old ones: the live track record
// 3. posts new high-score setups, and their results, to Telegram
// Usage: node scripts/scan.mjs --prev <folder with last history.json> --out <output folder>
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const E = require(join(here, '..', 'assets', 'engine.js'));
const CFG = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'));
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const PREV = arg('--prev') || 'prev', OUT = arg('--out') || 'out';
const TG_TOKEN = process.env.TELEGRAM_BOT_TOKEN, TG_CHAT = process.env.TELEGRAM_CHAT_ID;
const SPOT = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com'];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function getJSON(url, ms = 20000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, {signal: ctl.signal, headers: {'user-agent': 'cat-scanner'}}); if (!r.ok) throw new Error(r.status + ' ' + url); return await r.json(); }
  finally { clearTimeout(t); }
}
let host = 0;
async function spot(path) {
  let err;
  for (let k = 0; k < SPOT.length; k++) { const h = (host + k) % SPOT.length; try { const j = await getJSON(SPOT[h] + path); host = h; return j; } catch (e) { err = e; } }
  throw err;
}
const fut = path => getJSON('https://fapi.binance.com' + path);
const readJSON = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { return d; } };
const fp = x => { const a = Math.abs(x); return a >= 1000 ? x.toLocaleString('en-US', {maximumFractionDigits: 2}) : a >= 1 ? x.toFixed(4) : x.toFixed(Math.min(12, Math.ceil(-Math.log10(a)) + 3)); };
const esc = s => String(s).replace(/[&<>]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[c]));

async function tg(method, body) {
  if (!TG_TOKEN || !TG_CHAT) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/${method}`, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({chat_id: TG_CHAT, ...body})});
    const j = await r.json(); if (!j.ok) log('telegram error', j.description); return j.ok ? j.result : null;
  } catch (e) { log('telegram failed', e.message); return null; }
}
function setupText(s, bt) {
  const base = s.sym.replace(/USDT$/, ''), stopPct = (Math.abs(s.entry - s.sl) / s.entry * 100).toFixed(2), tf = E.TF[s.tf].label;
  const warn = (s.warn || []).map(w => w.k === 'wall' ? `Level at ${fp(w.v)} before the target` : w.k === 'crowd' ? 'Funding shows a crowded trade' : w.k === 'oi' ? 'Open interest jumped' : w.k === 'news' ? 'High-impact news soon: ' + w.v : '').filter(Boolean);
  return `${s.dir > 0 ? '🟢' : '🔴'} <b>${esc(base)}/USDT ${s.dir > 0 ? 'LONG' : 'SHORT'}</b> · ${esc(s.type)} · ${tf}\n\n` +
    `Entry: <code>${fp(s.entry)}</code>\nStop loss: <code>${fp(s.sl)}</code> (${stopPct}%)\nPartial (1.5R): <code>${fp(s.tp1)}</code>\nTarget (3R): <code>${fp(s.tp2)}</code>\n\n` +
    `Risk : Reward 1 : 3 · Score ${s.score}/100` + (bt ? `\nRule backtest: ${Math.round(bt.w / (bt.w + bt.l) * 100)}% hit 3R, ${(bt.net / bt.n >= 0 ? '+' : '') + (bt.net / bt.n).toFixed(2)}R per trade after fees` : '') +
    (warn.length ? '\n⚠️ ' + warn.map(esc).join('\n⚠️ ') : '') +
    `\n\nRisk max 1% of capital per trade. Educational only, not financial advice.` + (CFG.siteUrl ? `\n<a href="${esc(CFG.siteUrl)}">${esc(CFG.brand)}</a>` : `\n${esc(CFG.brand)}`);
}

async function main() {
  mkdirSync(OUT, {recursive: true});
  const now = Date.now();
  log('scanning…');
  const scan = await E.scanMarket(spot, {keepData: true, concurrency: 8, onProg: (d, n) => { if (d % 10 === 0) log(`coins ${d}/${n}`); }});
  log(`scanned ${scan.coins} coins, ${scan.setups.length} setups`);
  try { await E.applyDerivs(scan, fut); log('funding / OI applied'); } catch (e) { log('futures data unavailable:', e.message); scan.derivs = false; }
  let events = [];
  try { events = E.parseFF(await getJSON('https://nfs.faireconomy.media/ff_calendar_thisweek.json')); } catch (e) { log('calendar unavailable:', e.message); }
  for (const e of readJSON(join(here, '..', 'data', 'events.json'), [])) { const t = Date.parse(e.time); if (isFinite(t)) events.push({title: e.title, time: t, impact: 'High'}); }
  events = events.filter(e => e.time > now - 864e5 && e.time < now + 7 * 864e5).sort((a, b) => a.time - b.time);
  E.applyNews(scan, events, now);

  /* ---- live track record ---- */
  const hist = readJSON(join(PREV, 'history.json'), {records: []});
  const known = new Set(hist.records.map(r => r.id));
  const fresh = scan.setups.filter(s => s.status === 'active' && s.age <= 1 && !s.paused && s.score >= CFG.minScoreToRecord && !known.has(s.id));
  for (const s of fresh) hist.records.push({id: s.id, sym: s.sym, tf: s.tf, dir: s.dir, type: s.type, entry: s.entry, sl: s.sl, R: s.R, tp1: s.tp1, tp2: s.tp2, score: s.score, t: s.t, rec: now, status: 'open'});
  const open = hist.records.filter(r => r.status === 'open');
  const extra = {};
  for (const r of open) {
    let d = scan.data[r.sym] && scan.data[r.sym][r.tf];
    if (!d) {
      const key = r.sym + r.tf;
      if (!extra[key]) { try { extra[key] = E.prep(await spot(`/api/v3/klines?symbol=${r.sym}&interval=${r.tf}&limit=${E.TF[r.tf].hold + 10}&startTime=${r.t}`), {...E.TF[r.tf], s: 1, m: 1, f: 1}); } catch (e) { extra[key] = null; } }
      d = extra[key];
    }
    if (!d) continue;
    const res = E.resolveRecord(r, d, now);
    if (res) Object.assign(r, res);
  }
  const cutoff = now - CFG.historyDays * 864e5;
  hist.records = hist.records.filter(r => r.rec >= cutoff || r.status === 'open');
  log(`record: ${fresh.length} new, ${open.length} were open`);

  /* ---- Telegram ---- */
  if (TG_TOKEN && TG_CHAT) {
    const t = CFG.telegram; let posted = 0;
    for (const s of fresh.filter(s => s.score >= t.minScore && t.timeframes.includes(s.tf)).sort((a, b) => b.score - a.score)) {
      if (posted >= t.maxPostsPerRun) break;
      const m = await tg('sendMessage', {text: setupText(s, scan.stats[s.tf + '|' + s.type]), parse_mode: 'HTML', disable_web_page_preview: true});
      const r = hist.records.find(x => x.id === s.id); if (m && r) r.msg = m.message_id; posted++;
    }
    if (t.postResults) for (const r of hist.records.filter(r => r.msg && r.status !== 'open' && !r.told)) {
      const txt = r.status === 'win' ? `✅ Target hit: ${r.r > 0 ? '+' : ''}${r.r}R after fees` : r.status === 'loss' ? `❌ Stopped out: ${r.r}R after fees` : `⏱ Expired without stop or target: ${r.r > 0 ? '+' : ''}${r.r}R`;
      const m = await tg('sendMessage', {text: txt, reply_to_message_id: r.msg}); if (m) r.told = true;
    }
    log(`telegram: ${posted} posted`);
  }

  /* ---- write ---- */
  const latest = {t: now, coins: scan.coins, syms: scan.syms, setups: scan.setups, stats: scan.stats, btc: scan.btc, derivs: scan.derivs, events, chg: Object.fromEntries(scan.syms.map(s => [s, scan.chg[s]])), prices: Object.fromEntries(scan.syms.map(s => [s, scan.prices[s]]))};
  writeFileSync(join(OUT, 'latest.json'), JSON.stringify(latest));
  hist.t = now; writeFileSync(join(OUT, 'history.json'), JSON.stringify(hist));
  log('done');
}
main().catch(e => { console.error(e); process.exit(1); });
