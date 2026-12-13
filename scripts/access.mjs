// Paid access for live signals, without hiding the track record.
//
// When the paywall is on (scripts/config.json access.paywall, or CAT_PAYWALL=1):
// - Open signals are written to the public data files SEALED: encrypted with AES-256-GCM using SIGNAL_SEAL_KEY
//   (a GitHub secret). Only the scanner can open them again to keep following the trades.
// - Every record gets a SHA-256 commitment of its levels the moment it is published. The commitment is public
//   from the start; when the trade closes, the full record is revealed and anyone can recompute the hash to
//   check that entry, stop and targets were not changed afterwards.
// - The full live state goes to Supabase, where row-level security lets only users with an active subscription
//   read it (see supabase/schema.sql).
import {createCipheriv, createDecipheriv, randomBytes, createHash} from 'node:crypto';

/* the exact text that is hashed; the browser builds the same string to verify (assets/core.js commitString) */
export const commitString = r => [r.id, r.sym, r.tf, r.dir, r.entry, r.sl, r.tp1, r.tp2, r.rec].join('|');
export const commitOf = r => createHash('sha256').update(commitString(r)).digest('hex');
// record ids contain the coin (SYM|tf|time), so sealed rows carry this short hash of the id instead
export const refOf = id => createHash('sha256').update('ref|' + id).digest('hex').slice(0, 16);

const keyOf = b64 => {
  const k = Buffer.from(String(b64 || ''), 'base64');
  if (k.length !== 32) throw new Error('SIGNAL_SEAL_KEY must be 32 random bytes in base64 (see PAYWALL-SETUP.md)');
  return k;
};
export function seal(obj, keyB64) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyOf(keyB64), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join('.');
}
export function unseal(str, keyB64) {
  const [v, iv, tag, ct] = String(str).split('.');
  if (v !== 'v1') throw new Error('unknown seal format');
  const d = createDecipheriv('aes-256-gcm', keyOf(keyB64), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8'));
}

const isOpen = r => r.status === 'open' || r.status === 'tp1';

/* history.json: open records sealed (only time, timeframe, status and commitment stay readable) */
export function publicHistory(hist, keyB64) {
  return Object.assign({}, hist, {sealed: true, records: hist.records.map(r => isOpen(r)
    ? {ref: refOf(r.id), tf: r.tf, rec: r.rec, t: r.t, status: r.status, tp1At: r.tp1At, commit: r.commit, sealed: seal(r, keyB64)}
    : r)});
}
export function privateHistory(hist, keyB64) {
  if (!hist || !Array.isArray(hist.records)) return hist;
  return Object.assign({}, hist, {records: hist.records.map(r => r.sealed ? unseal(r.sealed, keyB64) : r)});
}

/* latest.json: setups reduced to what is needed to say "N setups, subscribers only". Coins that have a setup
   (or were added to the scan because they have one) are also left out of the public coin, price and change
   lists, which would otherwise point at them. */
export function publicLatest(latest, keyB64, access, hideSyms = []) {
  const setups = latest.setups || [], hide = new Set([...hideSyms, ...setups.map(s => s.sym)]);
  const keep = o => o ? Object.fromEntries(Object.entries(o).filter(([k]) => !hide.has(k))) : o;
  return Object.assign({}, latest, {
    paywall: true, access,
    syms: (latest.syms || []).filter(s => !hide.has(s)), chg: keep(latest.chg), prices: keep(latest.prices),
    setups: setups.map(s => ({ref: refOf(s.id), tf: s.tf, status: s.status, age: s.age, t: s.t, valid: s.valid ?? null, locked: true})),
    sealed: seal({setups, syms: latest.syms}, keyB64)
  });
}
export function privateLatest(latest, keyB64) {
  if (!latest || !latest.sealed) return latest;
  const u = unseal(latest.sealed, keyB64);
  return Object.assign({}, latest, {setups: u.setups, syms: u.syms || latest.syms});
}

/* write the full live state where only subscribers can read it */
export async function pushLiveState(state, env = process.env) {
  const url = env.SUPABASE_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return {ok: false, why: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set'};
  const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/live_state?on_conflict=id', {
    method: 'POST',
    headers: {apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal'},
    body: JSON.stringify([{id: 1, t: new Date(state.t).toISOString(), data: state}])
  });
  return r.ok ? {ok: true} : {ok: false, why: 'HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200)};
}
