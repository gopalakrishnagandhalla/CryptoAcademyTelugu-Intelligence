// Tests for paid access: sealing open signals, the public fingerprint, and what the public files still show.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {seal, unseal, commitOf, refOf, commitString, publicHistory, privateHistory, publicLatest, privateLatest, pushLiveState} from '../scripts/access.mjs';

let n = 0; const test = async (name, f) => { await f(); n++; };
const KEY = randomBytes(32).toString('base64'), OTHER = randomBytes(32).toString('base64');
const open = {id: 'a1', sym: 'SOLUSDT', tf: '4h', dir: -1, entry: 100, sl: 104, tp1: 96, tp2: 88, rec: 1797000000000, t: 1796990000000, status: 'open', r: null};
open.commit = commitOf(open);
const closed = {id: 'b2', sym: 'ETHUSDT', tf: '1d', dir: 1, entry: 50, sl: 48, tp1: 52, tp2: 58, rec: 1796000000000, status: 'win', r: 1.9};
closed.commit = commitOf(closed);

await test('seal round-trips, and fails with another key or a changed byte', () => {
  const s = seal({x: 1, y: 'TP'}, KEY);
  assert.deepEqual(unseal(s, KEY), {x: 1, y: 'TP'});
  assert.throws(() => unseal(s, OTHER));
  const parts = s.split('.'), ct = Buffer.from(parts[3], 'base64'); ct[0] ^= 1; parts[3] = ct.toString('base64');
  assert.throws(() => unseal(parts.join('.'), KEY), 'tampered ciphertext must not open');
  assert.notEqual(seal({x: 1}, KEY), seal({x: 1}, KEY), 'random IV: the same signal never seals to the same text');
  assert.throws(() => seal({x: 1}, 'short'), /32 random bytes/);
});
await test('fingerprint is a stable SHA-256 of the levels and changes if any level changes', () => {
  assert.match(open.commit, /^[0-9a-f]{64}$/);
  assert.equal(commitOf({...open}), open.commit);
  for (const k of ['sym', 'dir', 'entry', 'sl', 'tp1', 'tp2', 'rec']) assert.notEqual(commitOf({...open, [k]: k === 'sym' ? 'XRPUSDT' : open[k] + 1}), open.commit, k);
});
await test('the browser hashes exactly the same text as the server', () => {
  const core = readFileSync(new URL('../assets/core.js', import.meta.url), 'utf8');
  assert.ok(core.includes("const commitString = r => [r.id, r.sym, r.tf, r.dir, r.entry, r.sl, r.tp1, r.tp2, r.rec].join('|');"));
  assert.equal(commitString(open), 'a1|SOLUSDT|4h|-1|100|104|96|88|1797000000000');
});
await test('public history hides open trades but keeps their fingerprint; closed trades stay in full', () => {
  const hist = {t: 1, records: [open, closed]}, pub = publicHistory(hist, KEY), txt = JSON.stringify(pub);
  assert.equal(pub.sealed, true);
  for (const leak of ['SOLUSDT', '"entry":100', '"sl":104', '"tp2":88']) assert.ok(!txt.includes(leak), 'leaked ' + leak);
  const o2 = pub.records.find(r => r.ref === refOf('a1'));
  assert.ok(!pub.records.some(r => r.id === 'a1'), 'the id (which contains the coin) is not public');
  assert.equal(o2.commit, open.commit); assert.equal(o2.tf, '4h'); assert.equal(o2.status, 'open'); assert.equal(o2.sym, undefined); assert.equal(o2.dir, undefined);
  assert.deepEqual(pub.records.find(r => r.id === 'b2'), closed);
  assert.deepEqual(privateHistory(pub, KEY).records, hist.records, 'the scanner gets the full records back');
});
await test('public latest shows only the count and timeframe of live setups', () => {
  const latest = {t: 5, syms: ['BTCUSDT', 'ADAUSDT', 'DOGEUSDT'], chg: {BTCUSDT: 1, ADAUSDT: 2, DOGEUSDT: 3}, prices: {BTCUSDT: 9, ADAUSDT: 1, DOGEUSDT: 0.1}, setups: [{id: 'ADAUSDT|4h|4', sym: 'ADAUSDT', dir: 1, tf: '4h', entry: 1, sl: 0.9, tp1: 1.1, tp2: 1.4, status: 'active', age: 0, t: 4, candles: [[1, 2]], why: ['x']}], blocked: []};
  const access = {supabaseUrl: 'https://x.supabase.co', anonKey: 'public-anon'};
  const pub = publicLatest(latest, KEY, access, ['DOGEUSDT']), txt = JSON.stringify(pub);
  assert.equal(pub.paywall, true); assert.deepEqual(pub.access, access);
  assert.ok(!txt.includes('ADAUSDT') && !txt.includes('DOGEUSDT') && !txt.includes('"entry"') && !txt.includes('candles'), 'no coin, levels or chart in public');
  assert.deepEqual(pub.syms, ['BTCUSDT']); assert.deepEqual(pub.chg, {BTCUSDT: 1});
  assert.deepEqual(pub.setups, [{ref: refOf('ADAUSDT|4h|4'), tf: '4h', status: 'active', age: 0, t: 4, valid: null, locked: true}]);
  assert.deepEqual(privateLatest(pub, KEY).setups, latest.setups); assert.deepEqual(privateLatest(pub, KEY).syms, latest.syms);
  assert.equal(privateLatest(latest, KEY), latest, 'unsealed files pass through');
});
await test('without Supabase settings nothing is sent and the reason is reported', async () => {
  const r = await pushLiveState({t: 1, setups: []}, {});
  assert.equal(r.ok, false); assert.match(r.why, /SUPABASE_URL/);
});
await test('the schema keeps writes server-only and reads behind the subscription check', () => {
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter table public\.live_state enable row level security/);
  assert.match(sql, /alter table public\.subscriptions enable row level security/);
  assert.match(sql, /s\.status = 'active' and s\.current_period_end > now\(\)/);
  assert.ok(!/for (insert|update|delete|all)/i.test(sql), 'no write policies for site users');
  assert.match(sql, /revoke all on function public\.grant_subscription\(text, int, text\) from public, anon, authenticated/);
});

console.log(`Access tests passed: ${n}`);
