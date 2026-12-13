/* Crypto Academy Telugu · Market Intelligence · shared site code (needs engine.js and i18n.js first) */
(() => {
'use strict';
/* ================= SITE SETTINGS ================= */
const CFG = {
  brand: 'Crypto Academy Telugu',
  // After the GitHub setup, paste your data link here, e.g. 'https://raw.githubusercontent.com/YOUR-NAME/YOUR-REPO/data/'
  dataUrl: 'https://raw.githubusercontent.com/gopalakrishnagandhalla/CryptoAcademyTelugu-Intelligence/data/',
  // Same files through the GitHub API: always current, but only 60 calls an hour per IP, so used only when the copy above is old
  dataApi: 'https://api.github.com/repos/gopalakrishnagandhalla/CryptoAcademyTelugu-Intelligence/contents/',
  telegramUrl: 'https://t.me/+ebUcQ1CLZ6g1ZWM1',     // your Telegram channel link, e.g. 'https://t.me/yourchannel'
  youtubeUrl: 'https://www.youtube.com/@CryptoAcademy_Telugu',      // your YouTube channel link
  gaId: '',            // Google Analytics ID, e.g. 'G-XXXXXXX' (leave empty for none)
  showMax: 24,         // max setup cards shown
  rescanMin: 5,        // refresh interval (minutes)
  feePct: 0.1          // fee + slippage per side in %: replaced at load by the engine's costPct, so both always match
};
/* ================================================= */
const E = window.CATEngine, TF = E.TF, TFS = E.TFS, BASE = E.BASE;
CFG.feePct = E.CONF.costPct;            // the risk maths uses the same fee + slippage as the engine and backtest
const LIMITS = {pct: 5, lev: 20};       // risk per trade and leverage caps, used by every form on the site
// All market data: Bitget USDT-M perpetual futures (assets/bitget.js)
const BG = window.CATBitget.create(url => getJSON(url, 8000, true));

/* ---------- helpers ---------- */
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
function fp(x) {
  if (x == null || !isFinite(x)) return '–';
  const a = Math.abs(x);
  if (a >= 10000) return x.toLocaleString('en-US', {maximumFractionDigits: 0});
  if (a >= 1000) return x.toLocaleString('en-US', {maximumFractionDigits: 2});
  if (a >= 100) return x.toFixed(2);
  if (a >= 1) return x.toFixed(4);
  if (a === 0) return '0';
  return x.toFixed(Math.min(12, Math.ceil(-Math.log10(a)) + 3));
}
const fpct = (x, d = 2) => x == null || !isFinite(x) ? '–' : (x > 0 ? '+' : '') + x.toFixed(d) + '%';
const fR = x => x == null || !isFinite(x) ? '–' : (x > 0 ? '+' : '') + x.toFixed(2) + 'R';
// TP1 level of a setup in R (1R now, 1.5R on older setups)
const p1R = s => (+(Math.abs(s.tp1 - s.entry) / Math.abs(s.entry - s.sl)).toFixed(1)) + 'R';
// final target in R: the setup's own (next swing level) or, for older setups, what its TP2 works out to
const rrOf = s => s.tpR > 0 ? +s.tpR : +(Math.abs(s.tp2 - s.entry) / Math.abs(s.entry - s.sl)).toFixed(1) || E.CONF.rr;
const cls = x => x > 0 ? 'up' : x < 0 ? 'dn' : 'mut';
const fusd = x => x == null || !isFinite(x) ? '–' : '$' + new Intl.NumberFormat('en-US', {notation: 'compact', maximumFractionDigits: 1}).format(x);
const money = x => x == null || !isFinite(x) ? '–' : (x < 0 ? '-$' : '$') + Math.abs(x).toLocaleString('en-US', {maximumFractionDigits: Math.abs(x) >= 100 ? 0 : 2, minimumFractionDigits: Math.abs(x) >= 100 ? 0 : 2});
const ago = ms => { const h = ms / 36e5; return h < 1 ? Math.round(h * 60) + 'm' : h < 48 ? Math.round(h) + 'h' : Math.round(h / 24) + 'd'; };
const hhmm = t => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
const dmy = t => new Date(t).toLocaleDateString([], {day: 'numeric', month: 'short'}) + ' ' + hhmm(t);
const store = {get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }};

/* ---------- language ---------- */
let LANG = store.get('cat-lang', 'en'); if (!window.CAT_TEXT[LANG]) LANG = 'en';
function t(k, v) { let s = (window.CAT_TEXT[LANG] || {})[k] ?? window.CAT_TEXT.en[k] ?? k; if (v) for (const [a, b] of Object.entries(v)) s = s.split('{' + a + '}').join(b); return s; }
function applyI18n(root = document) { for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n); document.documentElement.lang = LANG === 'te' ? 'te' : 'en'; }

/* ---------- network ---------- */
// loose: return the JSON body even on an HTTP error (Bitget explains rate limits in the body)
/* CoinGecko's free API allows only a few calls a minute per IP and answers 429 without CORS headers, so every
   page shares one cached copy of /global for 5 minutes (localStorage) instead of asking on every load. */
async function cgGlobal() {
  const c = store.get('cat-cg-global', null);
  if (c && Date.now() - c.t < 300000) return c.d;
  try { const d = (await getJSON('https://api.coingecko.com/api/v3/global', 10000)).data; store.set('cat-cg-global', {t: Date.now(), d}); return d; }
  catch (e) { if (c && Date.now() - c.t < 3600000) return c.d; throw e; }   // an hour-old copy beats nothing; its own updated_at is shown
}
async function getJSON(url, ms = 15000, loose = false) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {signal: ctl.signal});
    if (!r.ok && !loose) throw new Error('HTTP ' + r.status);
    try { return await r.json(); } catch (e) { const x = new Error('HTTP ' + r.status); x.status = r.status; throw x; }
  } finally { clearTimeout(tm); }
}
async function bget(path) { return BG.get(path); }
/* data branch file: raw.githubusercontent.com can serve a copy up to ~15 minutes old. When it is older than staleMs,
   ask the GitHub API once; after a refusal (rate limit, shared mobile IPs) leave the API alone for 30 minutes. */
async function dataJSON(file, staleMs) {
  let j = null; try { j = await getJSON(CFG.dataUrl + file + '?m=' + Math.floor(Date.now() / 60000)); } catch (e) {}
  if (CFG.dataApi && staleMs && !(j && Date.now() - j.t < staleMs) && Date.now() > store.get('cat-api-off', 0)) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await fetch(CFG.dataApi + file + '?ref=data', {headers: {Accept: 'application/vnd.github.raw'}, signal: ctl.signal});
      if (r.ok) { const a = await r.json(); if (a && (!j || a.t > j.t)) j = a; }
      else if (r.status === 403 || r.status === 429) store.set('cat-api-off', Date.now() + 30 * 60000);
    } catch (e) {} finally { clearTimeout(tm); }
  }
  if (!j) throw new Error('data unavailable');
  return j;
}
function cacheGet(k, ttl) { try { const v = JSON.parse(sessionStorage.getItem(k)); if (v && Date.now() - v.t < ttl) return v.d; } catch (e) {} return null; }
function cacheSet(k, d) { try { sessionStorage.setItem(k, JSON.stringify({t: Date.now(), d})); } catch (e) {} }

/* ---------- scan data: server first, browser scan as fallback ---------- */
const S = {price: {}, chg: {}, priceAt: {spot: {}, futures: {}}, scan: null, bt: undefined, market: E.CONF.market || 'futures', marketPrices: {spot: {}, futures: {}}};
const activeMarket = () => 'futures';   // Bitget USDT-M futures only
const marketPath = (kind, market = activeMarket()) => {
  const p = E.PATHS[market] || E.PATHS.futures;
  return kind === 'klines' ? p.kl : kind === 'ticker24' ? p.tick : (market === 'futures' ? '/fapi/v1/ticker/price' : '/api/v3/ticker/price');
};
let lastServer = null;
// Only Bitget USDT-M futures are used, so the market is always 'futures'.
let reach = 'futures';
const probeMarket = () => Promise.resolve(reach);
const feedMarket = () => 'futures';
async function serverLatest() {
  if (!CFG.dataUrl) return null;
  try { const j = await dataJSON('latest.json', 7 * 60000); if (j && j.setups) { lastServer = j; if (Date.now() - j.t < 25 * 60000) { j.source = 'server'; S.market = j.market || S.market; return j; } } } catch (e) {}
  return null;
}
/* ---------- accounts and paid access (Supabase Auth + row-level security, see supabase/schema.sql) ----------
   The site only holds the public "anon" key, which is meant to be public; the database decides what each visitor
   may read. With the paywall on, live setups come only from the subscribers-only table; the public files carry
   them sealed. Sign-in is by e-mail link, so no password is ever handled here. */
const AUTH = 'cat-auth';
const accessCfg = () => { const a = (lastServer && lastServer.access) || store.get('cat-access', null); if (lastServer && lastServer.access) store.set('cat-access', lastServer.access); return a && a.supabaseUrl && a.anonKey ? a : null; };
async function supa(path, opt = {}, token) {
  const a = accessCfg(); if (!a) throw new Error('not configured');
  const r = await fetch(a.supabaseUrl.replace(/\/$/, '') + path, Object.assign({}, opt, {headers: Object.assign({apikey: a.anonKey, Authorization: 'Bearer ' + (token || a.anonKey), 'Content-Type': 'application/json'}, opt.headers || {})}));
  if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; try { e.body = await r.json(); } catch (x) {} throw e; }
  return r.status === 204 ? null : r.json();
}
function saveSession(j) { const sess = {access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (+j.expires_in || 3600) * 1000, email: j.user?.email || store.get(AUTH, {})?.email || null}; store.set(AUTH, sess); return sess; }
async function session() {
  const s0 = store.get(AUTH, null); if (!s0 || !s0.refresh_token) return null;
  if (Date.now() < s0.expires_at - 60000) return s0;
  try { return saveSession(await supa('/auth/v1/token?grant_type=refresh_token', {method: 'POST', body: JSON.stringify({refresh_token: s0.refresh_token})})); }
  catch (e) { if (e.status === 400 || e.status === 401) store.set(AUTH, null); return null; }
}
const auth = {
  configured: () => !!accessCfg(),
  // e-mail sign-in link; it brings the visitor back to the Account page signed in
  async signIn(email) { await supa('/auth/v1/otp?redirect_to=' + encodeURIComponent(location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, 'account.html')), {method: 'POST', body: JSON.stringify({email, create_user: true})}); },
  // the link returns with the session in the URL fragment: keep it and remove it from the address bar
  async fromRedirect() {
    const h = new URLSearchParams(location.hash.slice(1)); if (!h.get('access_token') && !h.get('error')) return null;
    history.replaceState(null, '', location.pathname + location.search);
    if (h.get('error')) throw new Error(h.get('error_description') || h.get('error'));
    const sess = saveSession({access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_in: h.get('expires_in')});
    try { const u = await supa('/auth/v1/user', {}, sess.access_token); sess.email = u.email; store.set(AUTH, sess); } catch (e) {}
    return sess;
  },
  session,
  async signOut() { const s0 = await session(); if (s0) { try { await supa('/auth/v1/logout', {method: 'POST'}, s0.access_token); } catch (e) {} } store.set(AUTH, null); liveCache = null; },
  async subscription() { const s0 = await session(); if (!s0) return null; const rows = await supa('/rest/v1/subscriptions?select=plan,status,current_period_end', {}, s0.access_token); return rows[0] || null; }
};
// the Supabase address and public key come with the server scan file
const accessReady = async () => { if (!accessCfg()) await serverLatest(); return !!accessCfg(); };
let liveCache = null;
// the subscribers-only copy of the live setups; null when signed out or not subscribed (the policy returns no row)
async function liveState() {
  if (liveCache && Date.now() - liveCache.at < 60000) return liveCache.v;
  let v = null;
  try { const s0 = await session(); if (s0) { const rows = await supa('/rest/v1/live_state?select=t,data&id=eq.1', {}, s0.access_token); v = rows[0] ? Object.assign({t: Date.parse(rows[0].t)}, rows[0].data) : null; } } catch (e) {}
  liveCache = {at: Date.now(), v}; return v;
}
// public scan with the paywall on: swap in the subscriber copy, or keep only the count of locked setups
async function unlock(sc) {
  if (!sc || !sc.paywall) return sc;
  const live = await liveState();
  if (live && Array.isArray(live.setups)) return Object.assign({}, sc, {setups: live.setups, unlocked: true, openTrades: live.open || []});
  return Object.assign({}, sc, {setups: [], unlocked: false, locked: (sc.setups || []).filter(s => s.status === 'active' || s.status === 'tp1')});
}
/* the same text the scanner hashes (scripts/access.mjs commitString); used to check revealed records */
const commitString = r => [r.id, r.sym, r.tf, r.dir, r.entry, r.sl, r.tp1, r.tp2, r.rec].join('|');
async function verifyCommit(r) {
  if (!r.commit || !crypto.subtle) return null;
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(commitString(r)));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('') === r.commit;
}
let btLoad = null;   // one shared request: callers that ask at the same time all get the same answer
async function getBacktest() {
  if (S.bt !== undefined) return S.bt;
  if (!btLoad) btLoad = (async () => { let b = null; if (CFG.dataUrl) { try { b = await getJSON(CFG.dataUrl + 'backtest.json?h=' + Math.floor(Date.now() / 36e5)); } catch (e) {} } S.bt = b; return b; })();
  return btLoad;
}
/* news for the browser scan: the server's list (even if its scan is old), the site's own events file, then the public calendar */
async function newsEvents() {
  const now = Date.now();
  const serverFresh = lastServer && now - lastServer.t < 25 * 60000;
  let ev = serverFresh && Array.isArray(lastServer.events) ? [...lastServer.events] : [];
  try { for (const e of await getJSON('data/events.json')) { const t = Date.parse(e.time); if (isFinite(t)) ev.push({title: e.title, time: t}); } } catch (e) {}
  // Do not let an old server snapshot suppress the public calendar fallback.
  if (!serverFresh || !ev.length) { try { ev = ev.concat(E.parseFF(await getJSON('https://nfs.faireconomy.media/ff_calendar_thisweek.json', 8000))); } catch (e) {} }
  const seen = new Set();
  return ev.filter(e => e && isFinite(+e.time) && e.time > now - 864e5 && e.time < now + 7 * 864e5)
    .filter(e => { const k = `${e.title}|${e.time}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.time - b.time);
}
const STALE_MAX = 12 * 36e5; // an older server scan is still shown first, for up to 12 hours
function adoptPrices(sc) {
  const m = sc.market || S.market;
  for (const [k, v] of Object.entries(sc.prices || {})) { S.marketPrices[m][k] = v; if (!S.price[k] || activeMarket() === m) S.price[k] = v; }
  for (const [k, v] of Object.entries(sc.chg || {})) if (S.chg[k] == null) S.chg[k] = v;
}
// onStale(sc): called with the last server scan when it is too old to trust, so the page can show it
// at once (marked as old) while the browser runs a fresh scan.
async function getScan(onProg, force, onStale) {
  if (!force) {
    const c = cacheGet('cat-scan-v6', CFG.rescanMin * 60000 - 20000);
    if (c) { const u = await unlock(c); S.scan = u; S.market = c.market || S.market; startWS(); return u; }
  }
  let sc = await serverLatest();
  // with the paywall on, the page never computes setups itself: it shows the last server scan, even if late
  if (!sc && lastServer && lastServer.paywall) sc = Object.assign({}, lastServer, {source: 'stale'});
  if (!sc) {
    if (onStale && !S.scan && lastServer && Date.now() - lastServer.t < STALE_MAX) {
      const old = Object.assign({}, lastServer, {source: 'stale'});
      S.scan = old; adoptPrices(old); startWS();
      try { onStale(old); } catch (e) {}
    }
    const bt = await getBacktest();
    const market = await probeMarket();
    S.market = market;
    let fng = null; try { fng = E.parseFng(await getJSON(E.FNG_URL, 8000)); } catch (e) {}
    sc = await E.scanMarket(bget, {market, onProg, fng, filters: bt?.filters?.enabled, validation: bt});
    delete sc.data; sc.source = 'local';
    if (market === 'futures') { try { await E.applyDerivs(sc, bget); } catch (e) { sc.derivs = false; } }
    else sc.derivs = false;
    E.applyNews(sc, await newsEvents(), Date.now());
  }
  S.market = sc.market || S.market;
  adoptPrices(sc);
  cacheSet('cat-scan-v6', sc); sc = await unlock(sc); S.scan = sc; startWS(); return sc;
}
async function getHistory() { if (!CFG.dataUrl) return null; try { return await dataJSON('history.json', 10 * 60000); } catch (e) { return null; } }
const btOf = (stats, tf, type) => { const b = stats[tf + '|' + type]; return b && b.w + b.l ? {wr: b.w / (b.w + b.l), n: b.w + b.l, avg: b.n ? b.net / b.n : 0, b} : null; };

/* ---------- risk ---------- */
const RISK = Object.assign({acct: 1000, pct: 1, lev: 5, maxOpenTrades: 3, maxPortfolioRiskPct: 3, maxDailyLossPct: 3}, store.get('cat-risk', {}));
RISK.pct = Math.min(+RISK.pct || 1, LIMITS.pct); RISK.lev = Math.min(Math.round(+RISK.lev || 5), LIMITS.lev);
const saveRisk = () => store.set('cat-risk', RISK);
/* size so that the loss at the stop, fees and slippage included, equals the planned risk */
const riskCalc = (entry, sl, r = RISK, feePct = CFG.feePct, rr = E.CONF.rr) => E.sizePosition(r, entry, sl, feePct, rr);   // one formula, tested in tests/analysis.mjs

/* ---------- watchlist + paper trades (this browser only) ---------- */
const watch = new Set(store.get('cat-watch', []));
const toggleWatch = sym => { watch.has(sym) ? watch.delete(sym) : watch.add(sym); store.set('cat-watch', [...watch]); return watch.has(sym); };
function paperBook() { return Object.assign({start: 10000, trades: []}, store.get('cat-paper', {})); }
function paperOpen(s) {
  if (!s || s.status !== 'active' || s.tradeable === false || s.paused || (s.age ?? 99) > 1) return false;
  const b = paperBook(), market = activeMarket();
  if (b.trades.some(x => x.id === s.id)) return false;
  const p = S.marketPrices[market]?.[s.sym];
  const quoteAge = Date.now() - (S.priceAt[market]?.[s.sym] || 0);
  if (!(Number.isFinite(p) && p > 0 && quoteAge >= 0 && quoteAge <= 60000)) return false;
  const R = (p - s.sl) * s.dir;
  if (!(R > 0) || !(s.R > 0) || (p - s.entry) * s.dir > E.CONF.entryTolR * s.R) return false;
  const bal = b.start + b.trades.filter(x => x.status !== 'open').reduce((a, x) => a + (x.pnl || 0), 0);
  const open = b.trades.filter(x => x.status === 'open');
  if (open.length >= RISK.maxOpenTrades) return false;
  if (open.some(x => x.sym === s.sym)) return false;
  const now = Date.now(), dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const dailyNet = b.trades.filter(x => x.status !== 'open' && (+x.closedAt || 0) >= dayStart.getTime())
    .reduce((a, x) => a + (+x.pnl || 0), 0);
  if (dailyNet <= -(bal * RISK.maxDailyLossPct / 100)) return false;
  const rr = rrOf(s), k = riskCalc(p, s.sl, {acct: bal, pct: RISK.pct, lev: RISK.lev}, undefined, rr);
  if (dailyNet - k.risk <= -(bal * RISK.maxDailyLossPct / 100)) return false;
  const openRisk = open.reduce((a, x) => a + (+x.risk || +x.grossRiskUsd || 0), 0);
  if (openRisk + k.risk > bal * RISK.maxPortfolioRiskPct / 100) return false;
  const qty = k.size / p, grossRiskUsd = qty * R;
  if (!(qty > 0) || !(grossRiskUsd > 0)) return false;
  b.trades.unshift({
    id:s.id,sym:s.sym,tf:s.tf,dir:s.dir,type:s.type,market,
    signalEntry:s.entry,entry:p,sl:s.sl,R,
    tp1:p+s.dir*E.CONF.partial*R,tp2:p+s.dir*rr*R,tpR:rr,
    opened:now,rec:now,t:s.t,size:k.size,qty,grossRiskUsd,
    risk:k.risk,estimatedFees:k.fees,status:'open',tp1Hit:false,
    monitorState:null,lastMonitoredAt:0
  });
  store.set('cat-paper', b); return true;
}

/* ---------- live prices: Bitget public WebSocket, REST polling while it is down ---------- */
let feed = null, feedKey = '', pollT; const tickFns = [];
function setLive(on, k) { const d = $('#liveDot'), x = $('#liveTxt'); if (d) d.className = 'live' + (on ? ' on' : ''); if (x) x.textContent = t(k); }
function startWS() {
  const syms = [...new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', ...((S.scan && S.scan.syms) || [])])].sort(), key = syms.join(',');
  if (feed && feedKey === key) return;
  if (feed) feed.close();
  feedKey = key;
  try {
    feed = window.CATBitget.stream(WebSocket, syms, x => {
      S.marketPrices.futures[x.symbol] = x.price; S.priceAt.futures[x.symbol] = Date.now(); S.price[x.symbol] = x.price;
      if (x.chg != null && isFinite(x.chg)) S.chg[x.symbol] = x.chg;
    }, on => { if (on) { clearInterval(pollT); pollT = null; setLive(true, 'strip.live'); } else poll(); });
  } catch (e) { poll(); }
}
function poll() {
  if (pollT) return;
  const go = async () => { try {
    const syms = new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', ...((S.scan && S.scan.syms) || [])]);
    const market = feedMarket(), path = marketPath('tickerPrice', market);
    const url = market === 'futures' ? path : path + '?symbols=' + encodeURIComponent(JSON.stringify([...syms]));
    const r = await bget(url);
    const rows = Array.isArray(r) ? r : [r];
    for (const x of rows) if (syms.has(x.symbol) && Number.isFinite(+x.price)) { S.marketPrices[market][x.symbol] = +x.price; S.priceAt[market][x.symbol] = Date.now(); if (feedMarket() === market) S.price[x.symbol] = +x.price; }
    setLive(true, 'strip.live');
  } catch (e) { setLive(false, 'strip.reconnect'); } };
  go(); pollT = setInterval(go, 20000);
}
function paintStrip() {
  for (const el of $$('[data-p]')) { const p = S.price[el.dataset.p]; if (p) el.textContent = fp(p); }
  for (const el of $$('[data-c]')) { const c = S.chg[el.dataset.c]; if (c != null) { el.textContent = fpct(c); el.className = 'num ' + cls(c); } }
}
async function seedPrices() { try {
  const watch = new Set(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT']);
  const market = feedMarket(), path = marketPath('ticker24', market);
  const url = market === 'futures' ? path : path + '?symbols=' + encodeURIComponent(JSON.stringify([...watch]));
  const r = await bget(url);
  for (const x of (Array.isArray(r) ? r : [r])) if (watch.has(x.symbol)) {
    S.marketPrices[market][x.symbol] = +(x.lastPrice ?? x.price);
    S.priceAt[market][x.symbol] = Date.now();
    if (feedMarket() === market) S.price[x.symbol] = S.marketPrices[market][x.symbol];
    if (x.priceChangePercent != null) S.chg[x.symbol] = +x.priceChangePercent;
  }
  paintStrip();
  // prices arrived over REST: they are live even while the socket is still connecting
  if ($('#liveTxt') && $('#liveTxt').textContent === t('strip.connecting')) setLive(true, 'strip.live');
} catch (e) {} }
async function market() {
  try { const f = await getJSON('https://api.alternative.me/fng/?limit=1'); const v = f.data[0]; const el = $('#fng'); el.textContent = v.value + ' · ' + v.value_classification; el.className = 'num ' + (+v.value >= 55 ? 'up' : +v.value <= 45 ? 'dn' : ''); } catch (e) {}
  try { const g = await cgGlobal(); $('#dom').textContent = g.market_cap_percentage.btc.toFixed(1) + '%'; const m = g.market_cap_change_percentage_24h_usd; $('#mcap').textContent = fusd(g.total_market_cap.usd) + ' ' + fpct(m); $('#mcap').className = 'num ' + cls(m); } catch (e) {}
}

/* ---------- modal ---------- */
function modal(title, html) {
  closeModal();
  const m = document.createElement('div'); m.className = 'modal'; m.id = 'modal';
  m.innerHTML = `<div class="mbox" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="mhd"><b>${esc(title)}</b><button type="button" class="mx" aria-label="${esc(t('close'))}">✕</button></div><div class="mbody">${html}</div></div>`;
  m.addEventListener('click', e => { if (e.target === m || e.target.closest('.mx')) closeModal(); });
  document.body.appendChild(m); document.body.style.overflow = 'hidden'; m.querySelector('.mx').focus();
  return m.querySelector('.mbody');
}
function closeModal() { const m = $('#modal'); if (m) { m.remove(); document.body.style.overflow = ''; } }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

/* ---------- interactive chart (TradingView lightweight-charts, loaded on first use) ---------- */
let lwcP;
function loadLWC() { if (window.LightweightCharts) return Promise.resolve(); return lwcP || (lwcP = new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/lightweight-charts@4.1.3/dist/lightweight-charts.standalone.production.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); })); }
async function openChart(s) {
  const body = modal(`${s.sym.replace(/USDT$/, '')}/USDT · ${TF[s.tf].label} · ${s.type}`, '<div id="lwc" style="height:min(62vh,520px)"></div><p class="mut" style="font-size:14px;margin:10px 0 0">Entry (cyan), stop (red), partial and final target (green), swing level (amber).</p>');
  try {
    await loadLWC();
    let raw = null; try { raw = await bget(`${marketPath('klines', activeMarket())}?symbol=${s.sym}&interval=${s.tf}&limit=300`); } catch (e) {}
    const data = raw ? raw.map(k => ({time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4]})) : s.candles.map(k => ({time: Math.floor(k[0] / 1000), open: k[1], high: k[2], low: k[3], close: k[4]}));
    const el = body.querySelector('#lwc'), L = window.LightweightCharts;
    const ch = L.createChart(el, {autoSize: true, layout: {background: {color: '#121b1f'}, textColor: '#8b9ca4'}, grid: {vertLines: {color: '#1b272d'}, horzLines: {color: '#1b272d'}}, timeScale: {timeVisible: true, borderColor: '#223139'}, rightPriceScale: {borderColor: '#223139'}});
    const se = ch.addCandlestickSeries({upColor: '#22c47e', downColor: '#ff5d61', wickUpColor: '#22c47e', wickDownColor: '#ff5d61', borderVisible: false, priceFormat: {type: 'price', precision: Math.max(2, Math.min(10, -Math.floor(Math.log10(s.entry)) + 4)), minMove: Math.pow(10, -Math.max(2, Math.min(10, -Math.floor(Math.log10(s.entry)) + 4)))}});
    const lo = Math.min(s.sl, s.tp2), hi = Math.max(s.sl, s.tp2);
    se.applyOptions({autoscaleInfoProvider: orig => { const r = orig(); if (r && r.priceRange) { r.priceRange.minValue = Math.min(r.priceRange.minValue, lo); r.priceRange.maxValue = Math.max(r.priceRange.maxValue, hi); } return r; }});
    se.setData(data);
    const line = (price, color, title, style) => se.createPriceLine({price, color, lineWidth: 2, lineStyle: style || 0, axisLabelVisible: true, title});
    line(s.entry, '#3fc6ec', 'Entry', 2); line(s.sl, '#ff5d61', 'Stop'); line(s.tp1, '#22c47e', p1R(s), 2); line(s.tp2, '#22c47e', rrOf(s) + 'R');
    if (s.wall) line(s.wall, '#f2b84b', 'Level', 1);
    ch.timeScale().fitContent();
  } catch (e) { body.querySelector('#lwc').innerHTML = '<p class="mut">The chart library could not load. <a href="https://www.tradingview.com/chart/?symbol=BITGET:' + esc(s.sym) + '.P" target="_blank" rel="noopener">Open on TradingView</a></p>'; }
}

/* ---------- share image for YouTube / Shorts / Telegram ---------- */
const FMT = {thumb: [1280, 720], post: [1080, 1080], short: [1080, 1920]};
function drawImage(cv, s, fmt) {
  const [W, H] = FMT[fmt]; cv.width = W; cv.height = H;
  const x = cv.getContext('2d'), U = Math.min(W, H) / 100, P = 5 * U, long = s.dir > 0, col = long ? '#22c47e' : '#ff5d61';
  const sans = '"IBM Plex Sans", system-ui, sans-serif', mono = '"IBM Plex Mono", ui-monospace, monospace';
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0c1215'); g.addColorStop(1, '#101b20'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = col; x.globalAlpha = 0.08; x.beginPath(); x.arc(W * 0.85, H * 0.15, Math.max(W, H) * 0.35, 0, 7); x.fill(); x.globalAlpha = 1;
  /* brand */
  const bs = 7 * U; x.fillStyle = '#18242a'; rr(x, P, P, bs, bs, 1.6 * U); x.fill();
  [[0.19, 0.38, 0.26, '#ff5d61'], [0.43, 0.26, 0.35, '#22c47e'], [0.66, 0.35, 0.24, '#22c47e']].forEach(([cx, cy, ch, c]) => { x.fillStyle = c; rr(x, P + cx * bs, P + cy * bs, 0.15 * bs, ch * bs, 2); x.fill(); });
  x.fillStyle = '#e7eef1'; x.font = `700 ${3.4 * U}px ${sans}`; x.textBaseline = 'middle'; x.fillText(CFG.brand, P + bs + 2 * U, P + bs * 0.36);
  x.fillStyle = '#8b9ca4'; x.font = `500 ${2.4 * U}px ${sans}`; x.fillText('Market Intelligence · ' + new Date().toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric'}), P + bs + 2 * U, P + bs * 0.78);
  /* layout */
  const land = W > H, top = P + bs + 5 * U;
  const tx = P, tw = land ? W * 0.4 - P : W - 2 * P;
  const chart = land ? {x: W * 0.43, y: top, w: W * 0.57 - P, h: H - top - P - 6 * U} : {x: P, y: top + 24 * U + (fmt === 'short' ? 6 * U : 0), w: W - 2 * P, h: fmt === 'short' ? H * 0.38 : H * 0.36};
  /* title */
  x.textBaseline = 'alphabetic'; x.fillStyle = '#e7eef1'; x.font = `700 ${11 * U}px ${sans}`;
  const base = s.sym.replace(/USDT$/, ''); x.fillText(base, tx, top + 10 * U);
  const bw = x.measureText(base).width; x.fillStyle = '#8b9ca4'; x.font = `500 ${4 * U}px ${sans}`; x.fillText('/USDT', tx + bw + U, top + 10 * U);
  const pill = long ? 'LONG' : 'SHORT'; x.font = `700 ${3.4 * U}px ${sans}`; const pw = x.measureText(pill).width + 4 * U, py = top + 14 * U;
  x.fillStyle = col; x.globalAlpha = 0.18; rr(x, tx, py, pw, 6 * U, 3 * U); x.fill(); x.globalAlpha = 1; x.fillStyle = col; x.fillText(pill, tx + 2 * U, py + 4.4 * U);
  x.fillStyle = '#8b9ca4'; x.font = `500 ${3.2 * U}px ${sans}`; x.fillText(`${s.type} · ${TF[s.tf].label}`, tx + pw + 2 * U, py + 4.4 * U);
  /* levels */
  const rows = [['TP2 ' + rrOf(s) + 'R', s.tp2, '#22c47e'], ['TP1 ' + p1R(s) + ' (half)', s.tp1, '#22c47e'], ['Entry', s.entry, '#3fc6ec'], ['Stop loss', s.sl, '#ff5d61']];
  const ly = land ? py + 13 * U : chart.y + chart.h + 6 * U, rh = (land ? 9.5 : 8.5) * U;
  rows.forEach(([lab, v, c], k) => {
    const yy = ly + k * rh; x.fillStyle = '#18242a'; rr(x, tx, yy, tw, rh - 1.4 * U, 1.4 * U); x.fill();
    x.fillStyle = '#8b9ca4'; x.font = `500 ${3 * U}px ${sans}`; x.fillText(lab, tx + 2.4 * U, yy + rh * 0.58);
    x.fillStyle = c; x.font = `600 ${4.2 * U}px ${mono}`; x.textAlign = 'right'; x.fillText(fp(v), tx + tw - 2.4 * U, yy + rh * 0.6); x.textAlign = 'left';
  });
  const ry = ly + 4 * rh + 2 * U;
  x.fillStyle = '#e7eef1'; x.font = `600 ${3.6 * U}px ${sans}`; x.fillText('Risk : Reward  1 : ' + rrOf(s), tx, ry + 3 * U);
  x.fillStyle = '#8b9ca4'; x.font = `500 ${3 * U}px ${sans}`; x.fillText(`Score ${s.score}/100 · Stop ${(Math.abs(s.entry - s.sl) / s.entry * 100).toFixed(2)}% away`, tx, ry + 8 * U);
  /* chart */
  const cs = s.candles.slice(-60), lv = [s.sl, s.tp2]; for (const k of cs) lv.push(k[2], k[3]);
  const lo = Math.min(...lv), hi = Math.max(...lv), pad = (hi - lo) * 0.05, Y = v => chart.y + chart.h - (v - lo + pad) / (hi - lo + 2 * pad) * chart.h;
  x.fillStyle = '#121b1f'; rr(x, chart.x, chart.y, chart.w, chart.h, 2 * U); x.fill();
  const zone = (a, b, c) => { x.fillStyle = c; x.globalAlpha = 0.1; x.fillRect(chart.x, Math.min(Y(a), Y(b)), chart.w, Math.abs(Y(a) - Y(b))); x.globalAlpha = 1; };
  zone(s.entry, s.tp2, '#22c47e'); zone(s.entry, s.sl, '#ff5d61');
  const cw = (chart.w - 14 * U) / cs.length;
  cs.forEach((k, i) => { const up = k[4] >= k[1], cx = chart.x + 1.5 * U + i * cw + cw / 2; x.strokeStyle = x.fillStyle = up ? '#22c47e' : '#ff5d61'; x.lineWidth = Math.max(1, cw * 0.12); x.beginPath(); x.moveTo(cx, Y(k[2])); x.lineTo(cx, Y(k[3])); x.stroke(); const y1 = Y(Math.max(k[1], k[4])), y2 = Y(Math.min(k[1], k[4])); x.fillRect(cx - cw * 0.32, y1, cw * 0.64, Math.max(1, y2 - y1)); });
  const hline = (v, c, lab, dash) => { const yy = Y(v); x.strokeStyle = c; x.lineWidth = Math.max(2, 0.3 * U); x.setLineDash(dash ? [U, U] : []); x.beginPath(); x.moveTo(chart.x, yy); x.lineTo(chart.x + chart.w - 12 * U, yy); x.stroke(); x.setLineDash([]); x.fillStyle = c; x.font = `600 ${2.4 * U}px ${sans}`; x.fillText(lab, chart.x + chart.w - 11 * U, yy + U); };
  hline(s.tp2, '#22c47e', rrOf(s) + 'R'); hline(s.tp1, '#22c47e', p1R(s), 1); hline(s.entry, '#3fc6ec', 'Entry', 1); hline(s.sl, '#ff5d61', 'Stop');
  /* footer */
  x.fillStyle = '#8b9ca4'; x.font = `500 ${2.3 * U}px ${sans}`; x.fillText('Educational only. Not financial advice. Risk max 1% per trade.', P, H - P + U);
  function rr(c, a, b, w, h, r) { c.beginPath(); c.moveTo(a + r, b); c.arcTo(a + w, b, a + w, b + h, r); c.arcTo(a + w, b + h, a, b + h, r); c.arcTo(a, b + h, a, b, r); c.arcTo(a, b, a + w, b, r); c.closePath(); }
}
async function openImage(s) {
  const body = modal(t('img.title'), `<div class="seg" role="group" style="margin-bottom:12px"><button type="button" data-f="thumb" aria-pressed="true">${t('img.thumb')}</button><button type="button" data-f="post" aria-pressed="false">${t('img.post')}</button><button type="button" data-f="short" aria-pressed="false">${t('img.short')}</button></div>
   <canvas id="shareCv" style="width:100%;max-height:60vh;object-fit:contain;display:block;background:#0c1215;border-radius:10px"></canvas>
   <div style="display:flex;gap:8px;margin-top:12px"><a class="btn" id="dl" download>${t('img.download')}</a></div>`);
  try { await document.fonts.ready; } catch (e) {}
  let f = 'thumb'; const cv = body.querySelector('#shareCv'), dl = body.querySelector('#dl');
  const draw = () => { drawImage(cv, s, f); dl.href = cv.toDataURL('image/png'); dl.download = `${s.sym}-${s.tf}-${f}.png`; };
  for (const b of body.querySelectorAll('[data-f]')) b.onclick = () => { f = b.dataset.f; for (const y of body.querySelectorAll('[data-f]')) y.setAttribute('aria-pressed', String(y === b)); draw(); };
  draw();
}

/* ---------- page shell ---------- */
const PAGES = [['index.html', 'nav.setups', 'setups'], ['market.html', 'nav.market', 'market'], ['record.html', 'nav.record', 'record'], ['lab.html', 'nav.lab', 'lab'], ['gems.html', 'nav.gems', 'gems'], ['earn.html', 'nav.earn', 'earn'], ['journal.html', 'nav.journal', 'journal'], ['risk.html', 'nav.risk', 'risk'], ['account.html', 'nav.account', 'account']];
function shell(active) {
  const top = $('#top');
  const ICO = {
    tg: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.9 4.3 18.7 19.4c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.3 13 1.5 11.5c-1-.3-1-1 .2-1.5L20.6 2.8c.9-.3 1.6.2 1.3 1.5z"/></svg>',
    yt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M23 7.2a3 3 0 0 0-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 0 0 1 7.2 31 31 0 0 0 .5 12 31 31 0 0 0 1 16.8a3 3 0 0 0 2.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 0 0 2.1-2.1 31 31 0 0 0 .5-4.8 31 31 0 0 0-.5-4.8zM9.7 15.1V8.9l5.8 3.1-5.8 3.1z"/></svg>'
  };
  const logo = (n = 36) => `<svg width="${n}" height="${n}" viewBox="0 0 36 36" aria-hidden="true"><defs><linearGradient id="lg${n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#38d0f5"/><stop offset="1" stop-color="#16c784"/></linearGradient></defs><rect width="36" height="36" rx="10" fill="#0e151d"/><rect x=".5" y=".5" width="35" height="35" rx="9.5" fill="none" stroke="url(#lg${n})" stroke-opacity=".55"/><path d="M10 9v18M18 7v22M26 11v14" stroke="#41505f" stroke-width="1.5" stroke-linecap="round"/><rect x="7.5" y="15" width="5" height="9" rx="1.2" fill="#f6465d"/><rect x="15.5" y="10" width="5" height="13" rx="1.2" fill="url(#lg${n})"/><rect x="23.5" y="13" width="5" height="8" rx="1.2" fill="#16c784"/></svg>`;
  if (top) top.innerHTML = `<div class="wrap bar">
  <a class="brand" href="index.html">${logo(36)}<span><b>${esc(CFG.brand)}</b><small>${t('brand.sub')}</small></span></a>
  <nav class="nav" aria-label="Main">${PAGES.map(p => `<a href="${p[0]}"${p[2] === active ? ' aria-current="page"' : ''}>${t(p[1])}</a>`).join('')}</nav>
  <button type="button" class="lang" id="langBtn">${t('lang.switch')}</button>
  ${CFG.telegramUrl ? `<a class="cta" href="${esc(CFG.telegramUrl)}" target="_blank" rel="noopener">${ICO.tg}<span>${t('nav.join')}</span></a>` : ''}</div>
  <div class="strip"><div class="wrap">
  <div><i class="live" id="liveDot"></i><span id="liveTxt">${t('strip.connecting')}</span></div>
  ${['BTC', 'ETH', 'SOL', 'BNB'].map(c => `<div><span>${c}</span><b class="num" data-p="${c}USDT">–</b> <span class="num" data-c="${c}USDT"></span></div>`).join('')}
  <div><span>${t('strip.fng')}</span><b class="num" id="fng">–</b></div><div><span>${t('strip.dom')}</span><b class="num" id="dom">–</b></div><div><span>${t('strip.mcap')}</span><b class="num" id="mcap">–</b></div></div></div>`;
  $('#langBtn')?.addEventListener('click', () => { store.set('cat-lang', LANG === 'en' ? 'te' : 'en'); location.reload(); });
  const ft = $('#foot');
  const soc = [CFG.youtubeUrl && `<a href="${esc(CFG.youtubeUrl)}" target="_blank" rel="noopener">${ICO.yt}YouTube</a>`, CFG.telegramUrl && `<a href="${esc(CFG.telegramUrl)}" target="_blank" rel="noopener">${ICO.tg}Telegram</a>`].filter(Boolean).join('');
  if (ft) ft.innerHTML = `<div class="wrap">
  <div class="fgrid">
   <div class="fabout"><a class="brand" href="index.html">${logo(32)}<span><b>${esc(CFG.brand)}</b><small>${t('brand.sub')}</small></span></a><p>${t('foot.about')}</p>${soc ? `<div class="fsoc">${soc}</div>` : ''}</div>
   <div><h4>${t('foot.tools')}</h4><ul>${PAGES.slice(0, 3).map(p => `<li><a href="${p[0]}">${t(p[1])}</a></li>`).join('')}</ul></div>
   <div><h4>${t('foot.learn')}</h4><ul>${PAGES.slice(3).map(p => `<li><a href="${p[0]}">${t(p[1])}</a></li>`).join('')}</ul></div>
  </div>
  <div class="flegal"><p><b>${t('foot.edu')}</b> ${t('foot.risk')}</p><p>${t('foot.tax')}</p>
  <div class="fbot"><span>© ${new Date().getFullYear()} ${esc(CFG.brand)}</span><span>${t('foot.data')}</span></div></div></div>`;
}
function boot(active) {
  shell(active); applyI18n();
  // Journal and record pages also need the server-selected market, not just the engine default.
  serverLatest().then(sc => { if (sc) { S.market = sc.market || S.market; S.scan = sc; startWS(); seedPrices(); } });
  probeMarket().then(() => { startWS(); seedPrices(); });
  market();
  setInterval(() => { paintStrip(); for (const f of tickFns) try { f(); } catch (e) {} }, 2000);
  // never show old prices as live: if no price has arrived for 90 s, the strip says so
  setInterval(() => { const ts = Object.values(S.priceAt.futures || {}), newest = ts.length ? Math.max(...ts) : 0; if (newest && Date.now() - newest > 90000) setLive(false, 'strip.stale'); else if (newest && $('#liveTxt') && $('#liveTxt').textContent === t('strip.stale')) setLive(true, 'strip.live'); }, 15000);
  setInterval(() => { if (!document.hidden) market(); }, 5 * 60000);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  if (CFG.gaId && location.protocol === 'https:') { const s = document.createElement('script'); s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(CFG.gaId); document.head.appendChild(s); window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); }; gtag('js', new Date()); gtag('config', CFG.gaId); }
}

new MutationObserver(() => { for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; } }).observe(document, {childList: true, subtree: true});

window.CAT = {auth, accessReady, liveState, verifyCommit, CFG, LIMITS, E, TF, TFS, BASE, S, RISK, $, $$, esc, fp, fpct, fR, cls, fusd, money, ago, hhmm, dmy, store, t, LANG, applyI18n, getJSON, cgGlobal, bget, getScan, getHistory, getBacktest, btOf, riskCalc, saveRisk, activeMarket, marketPath, watch, toggleWatch, paperBook, paperOpen, modal, closeModal, openChart, openImage, boot, onTick: f => tickFns.push(f)};
})();
