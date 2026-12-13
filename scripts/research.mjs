// Research strategies for the daily backtest. They are NEVER used for live signals.
// Each rule returns the same shape as engine.sig(), so engine.backtest() runs it through the same next-candle-open
// entry, 2-target exit plan (half at 1R, stop to entry, rest at 3R), fees, slippage and funding as the live rule.
// A research rule is reported as "passed" only under the same walk-forward test the live rules face:
// positive average R in BOTH the older (in-sample) and newer (out-of-sample) part, with enough out-of-sample trades.
// Passing makes it a candidate for a separate, reviewed change to the engine; nothing switches on automatically.

export const RESEARCH_TFS = ['1h', '4h', '1d', '1w'];
export function strategies(E) {
  const C = E.CONF;
  const lowest = (a, i, j) => { let m = Infinity; for (let k = Math.max(0, i); k <= j; k++) m = Math.min(m, a[k]); return m; };
  const highest = (a, i, j) => { let m = -Infinity; for (let k = Math.max(0, i); k <= j; k++) m = Math.max(m, a[k]); return m; };
  const targets = (s) => Object.assign(s, {tp1: s.entry + s.dir * C.partial * s.R, tp2: s.entry + s.dir * (s.tpR || C.rr) * s.R});

  const v3 = (d, i, ctx) => { const s = E.sig(d, i, ctx); return s && !s.blocked ? s : null; };
  const trendOk = (ctx, dir) => !(ctx.hd != null && ctx.htf && ctx.hd !== dir) && !(ctx.reg != null && ctx.reg !== dir);
  // common end of a rule: risk between 0.3 and 3 ATR, target at the next swing level (2R to 5R) like the live rule
  const finish = (d, i, dir, sl, type) => {
    const c = d.c[i], a = d.a[i], R = (c - sl) * dir;
    if (!(R > 0.3 * a) || R > 3 * a) return null;
    const tpR = +E.swingTarget(d, i, dir, c, R).toFixed(2); if (tpR < C.minRoomR) return null;
    if (dir < 0 && c - tpR * R <= 0) return null;
    return targets({i, dir, type, entry: c, sl, R, tpR, score: 50, conf: {st: E.structure(d, i).st}, t: d.ct[i]});
  };
  const ALL_TF = ['1h', '4h', '1d', '1w'];

  return [
    {
      id: 'v3-fixed3r', tfs: ['4h', '1d'],
      name: 'Earlier V3: fixed 3R target',
      rule: 'The rule that was live until 13 December 2026: fixed 3R final target and no room check. Kept to show what the switch to the next-swing-level target changed.',
      sig: (d, i, ctx) => v3(d, i, Object.assign({}, ctx, {fixedR: true}))
    },
    // ---- BTC dependency: does the BTC daily block help, or should BTC only be context? ----
    {
      id: 'v3-no-btc', tfs: ['4h', '1d'],
      name: 'V3 without the BTC daily block',
      rule: 'The live V3 rule with the BTC daily trend filter removed (BTC is ignored completely). Everything else unchanged, including the Fear & Greed filter.',
      sig: (d, i, ctx) => v3(d, i, Object.assign({}, ctx, {reg: null}))
    },
    {
      id: 'v3-rs', tfs: ['4h', '1d'], needsBtc: true,
      name: 'V3 with relative strength instead of the BTC block',
      rule: 'The live V3 rule without the BTC daily block; instead the coin must be stronger than BTC over the last 30 candles for a long (weaker for a short). BTC becomes context, not a veto.',
      sig: (d, i, ctx) => {
        const s = v3(d, i, Object.assign({}, ctx, {reg: null})); if (!s || !ctx.btcD || i < 31) return null;
        const B = ctx.btcD; let j = -1, lo = 0, hi = B.n - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B.ct[m] <= d.ct[i]) { j = m; lo = m + 1; } else hi = m - 1; }
        if (j < 31) return null;
        const coin = d.c[i] / d.c[i - 30] - 1, btc = B.c[j] / B.c[j - 30] - 1;
        return (coin - btc) * s.dir > 0 ? s : null;
      }
    },
    {
      id: 'v3-btc-soft', tfs: ['4h', '1d'], needsBtc: true,
      name: 'V3 with BTC as context: block only a clear opposite BTC trend',
      rule: 'The live V3 rule, but BTC blocks a long only when BTC daily is clearly bearish (close and EMA50 both below EMA200), and a short only when clearly bullish. When BTC is mixed or sideways, coins trade on their own trend.',
      sig: (d, i, ctx) => {
        const s = v3(d, i, Object.assign({}, ctx, {reg: null})); if (!s || !ctx.btc1d) return null;
        const B = ctx.btc1d; let j = -1, lo = 0, hi = B.n - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B.ct[m] <= d.ct[i]) { j = m; lo = m + 1; } else hi = m - 1; }
        if (j < 0 || isNaN(B.es[j])) return s;
        const bear = B.c[j] < B.es[j] && B.em[j] < B.es[j], bull = B.c[j] > B.es[j] && B.em[j] > B.es[j];
        return (s.dir > 0 && bear) || (s.dir < 0 && bull) ? null : s;
      }
    },
    // ---- frequency: ways to get more signals per day, each measured on its own ----
    {
      id: 'v3-fear-shorts', tfs: ['4h', '1d'],
      name: 'V3 with shorts allowed in extreme fear',
      rule: 'The live V3 rule, but shorts are allowed even when Fear & Greed is below 20 (the greed filter on longs stays).',
      sig: (d, i, ctx) => { const old = C.fngShortMin; C.fngShortMin = 0; try { return v3(d, i, ctx); } finally { C.fngShortMin = old; } }
    },
    {
      id: 'v3-1h-strict', tfs: ['1h'],
      name: 'V3 on 1H with 4H and 1D agreeing and ADX 25+',
      rule: 'The V3 breakout on 1H candles, taken only when both the 4H and the 1D trend agree with it and 1H ADX is 25 or more. BTC daily and sentiment filters as live.',
      sig: (d, i, ctx) => { if (ctx.hd2 == null || ctx.hd2 !== ctx.hd || !(d.adx[i] >= 25)) return null; return v3(d, i, ctx); }
    },
    {
      id: 'v3-1h-strict-soft', tfs: ['1h'], needsBtc: true,
      name: 'V3 on 1H, 4H and 1D agreeing, ADX 25+, BTC as soft context',
      rule: 'As the strict 1H rule, but BTC blocks only a clear opposite BTC daily trend.',
      sig: (d, i, ctx) => {
        if (ctx.hd2 == null || ctx.hd2 !== ctx.hd || !(d.adx[i] >= 25)) return null;
        const s = v3(d, i, Object.assign({}, ctx, {reg: null})); if (!s || !ctx.btc1d) return null;
        const B = ctx.btc1d; let j = -1, lo = 0, hi = B.n - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B.ct[m] <= d.ct[i]) { j = m; lo = m + 1; } else hi = m - 1; }
        if (j < 0 || isNaN(B.es[j])) return s;
        const bear = B.c[j] < B.es[j] && B.em[j] < B.es[j], bull = B.c[j] > B.es[j] && B.em[j] > B.es[j];
        return (s.dir > 0 && bear) || (s.dir < 0 && bull) ? null : s;
      }
    },
    {
      id: 'v3-no-btc-fng', tfs: ['4h', '1d'],
      name: 'V3 without BTC block and without the sentiment filter',
      rule: 'The live V3 rule with both the BTC daily block and the Fear & Greed filter removed: the loosest version of the proposal.',
      sig: (d, i, ctx) => v3(d, i, Object.assign({}, ctx, {reg: null, fng: null}))
    },
    {
      id: 'v3-1h', tfs: ['1h'],
      name: 'V3 breakout on 1H',
      rule: 'The live V3 rule, unchanged, on 1H candles (next timeframe up: 4H).',
      sig: v3
    },
    {
      id: 'v3-1w', tfs: ['1w'],
      name: 'V3 breakout on 1W',
      rule: 'The live V3 rule, unchanged, on weekly candles (there is no timeframe above it, so that check is skipped).',
      sig: v3
    },
    {
      id: 'v3-fng-off', tfs: ['4h', '1d'],
      name: 'V3 without the sentiment filter',
      rule: 'The live V3 rule with the Fear & Greed filter switched off (no longs at 55+, no shorts below 20). Shows what that filter is worth.',
      sig: (d, i, ctx) => v3(d, i, Object.assign({}, ctx, {fng: null}))
    },
    {
      id: 'v3-2r', tfs: ['4h', '1d'],
      name: 'V3 with a 2R final target',
      rule: 'The live V3 rule with the final target fixed at 2R instead of the next swing level. More trades reach the target; each winner pays less.',
      sig: (d, i, ctx) => { const s = v3(d, i, ctx); return s ? Object.assign({}, s, {tpR: 2, tp2: s.entry + s.dir * 2 * s.R}) : null; }
    },
    // ---- strategy lab: other rule families, each judged on its own (no blending) ----
    {
      id: 'ema-pullback', tfs: ['4h', '1d'],
      name: 'B · EMA pullback',
      rule: 'EMA20 > EMA50 > EMA200 (mirror for shorts), price touched EMA20 in the last 3 candles and closed back beyond it with a candle in the trend direction, RSI 40–65 (35–60), ADX 20+. Next timeframe and BTC daily agree. Stop 0.2 ATR beyond the last 5 candles, target at the next swing level (2R–5R).',
      sig: (d, i, ctx) => {
        if (i < d.start) return null;
        const c = d.c[i], a = d.a[i]; if (!(a > 0) || isNaN(d.es[i])) return null;
        let dir = 0;
        if (d.ef[i] > d.em[i] && d.em[i] > d.es[i] && lowest(d.l, i - 2, i) <= d.ef[i] && c > d.ef[i] && c > d.o[i] && d.r[i] >= 40 && d.r[i] <= 65) dir = 1;
        else if (d.ef[i] < d.em[i] && d.em[i] < d.es[i] && highest(d.h, i - 2, i) >= d.ef[i] && c < d.ef[i] && c < d.o[i] && d.r[i] >= 35 && d.r[i] <= 60) dir = -1;
        if (!dir || !(d.adx[i] >= 20) || !trendOk(ctx, dir)) return null;
        return finish(d, i, dir, dir > 0 ? lowest(d.l, i - 4, i) - 0.2 * a : highest(d.h, i - 4, i) + 0.2 * a, dir > 0 ? 'EMA pullback long' : 'EMA pullback short');
      }
    },
    {
      id: 'breakout-retest', tfs: ['4h', '1d'],
      name: 'C · Breakout and retest',
      rule: 'A close beyond the 20-candle high (low) on 1.5× volume 2–10 candles ago that held, then a candle that tests the broken level and closes back beyond it, on the trend side of EMA200. Next timeframe and BTC daily agree. Stop 0.3 ATR beyond the level or the last 3 candles, target at the next swing level.',
      sig: (d, i, ctx) => {
        if (i < d.start || !(d.a[i] > 0) || isNaN(d.es[i])) return null;
        const dir = d.c[i] > d.es[i] ? 1 : -1, L = E.retest(d, i, dir); if (L == null || !trendOk(ctx, dir)) return null;
        const a = d.a[i];
        return finish(d, i, dir, dir > 0 ? Math.min(L, lowest(d.l, i - 2, i)) - 0.3 * a : Math.max(L, highest(d.h, i - 2, i)) + 0.3 * a, dir > 0 ? 'Retest long' : 'Retest short');
      }
    },
    {
      id: 'range', tfs: ['4h', '1d'],
      name: 'F · Range trading',
      rule: 'ADX under 18 and a 40-candle range at least 4 ATR wide: buy a rejection candle within 0.3 ATR of the range low (sell near the high). No trend filters (this is for sideways markets). Stop 0.3 ATR beyond the candle, target 0.1R before the other side of the range, at least 2R.',
      sig: (d, i, ctx) => {
        if (i < d.start || !(d.a[i] > 0) || !(d.adx[i] < 18)) return null;
        const a = d.a[i], hi = highest(d.h, i - 40, i - 1), lo = lowest(d.l, i - 40, i - 1), c = d.c[i]; if (hi - lo < 4 * a) return null;
        let dir = 0, sl = 0;
        if (d.l[i] <= lo + 0.3 * a && c > lo && c > d.o[i]) { dir = 1; sl = Math.min(d.l[i], d.l[i - 1]) - 0.3 * a; }
        else if (d.h[i] >= hi - 0.3 * a && c < hi && c < d.o[i]) { dir = -1; sl = Math.max(d.h[i], d.h[i - 1]) + 0.3 * a; }
        if (!dir) return null;
        const R = (c - sl) * dir; if (!(R > 0) || R > 3 * a) return null;
        const tpR = Math.min(C.maxTargetR, ((dir > 0 ? hi : lo) - c) * dir / R - 0.1); if (tpR < C.minRoomR) return null;
        return targets({i, dir, type: dir > 0 ? 'Range long' : 'Range short', entry: c, sl, R, tpR, score: 50, conf: {}, t: d.ct[i]});
      }
    },
    {
      id: 'momentum', tfs: ['4h', '1d'],
      name: 'G · Momentum continuation',
      rule: 'Full EMA stack, ADX 25+ and rising, a tight 4-candle pause (range under 1.5 ATR), then a close beyond the pause on 1.2× volume. Next timeframe and BTC daily agree. Stop 0.2 ATR beyond the pause, target at the next swing level.',
      sig: (d, i, ctx) => {
        if (i < d.start || !(d.a[i] > 0) || isNaN(d.es[i])) return null;
        const a = d.a[i], c = d.c[i], ph = highest(d.h, i - 4, i - 1), pl = lowest(d.l, i - 4, i - 1), vr = d.vs[i - 1] > 0 ? d.v[i] / d.vs[i - 1] : 1;
        if (!(d.adx[i] >= 25 && d.adx[i] > d.adx[i - 3]) || ph - pl > 1.5 * a || vr < 1.2) return null;
        let dir = 0;
        if (c > d.ef[i] && d.ef[i] > d.em[i] && d.em[i] > d.es[i] && c > ph) dir = 1;
        else if (c < d.ef[i] && d.ef[i] < d.em[i] && d.em[i] < d.es[i] && c < pl) dir = -1;
        if (!dir || !trendOk(ctx, dir)) return null;
        return finish(d, i, dir, dir > 0 ? pl - 0.2 * a : ph + 0.2 * a, dir > 0 ? 'Momentum long' : 'Momentum short');
      }
    },
    {
      id: 'vol-expansion', tfs: ['4h', '1d'],
      name: 'H · Volatility expansion',
      rule: 'ATR as a % of price in its lowest 20% of the last 120 candles (a squeeze), then a close beyond the 20-candle high (low) on the trend side of EMA200. Next timeframe and BTC daily agree. Stop at the other side of the squeeze or 2 ATR, whichever is closer; target at the next swing level.',
      sig: (d, i, ctx) => {
        if (i < Math.max(d.start, 130) || !(d.a[i] > 0) || isNaN(d.es[i])) return null;
        const pctNow = d.a[i - 1] / d.c[i - 1]; let below = 0;
        for (let k = i - 120; k < i - 1; k++) if (d.a[k] / d.c[k] < pctNow) below++;
        if (below / 119 > 0.2) return null;
        const c = d.c[i], a = d.a[i], hh = highest(d.h, i - 20, i - 1), ll = lowest(d.l, i - 20, i - 1);
        const dir = c > hh && c > d.es[i] ? 1 : c < ll && c < d.es[i] ? -1 : 0; if (!dir || !trendOk(ctx, dir)) return null;
        const sl = dir > 0 ? Math.max(ll, c - 2 * a) : Math.min(hh, c + 2 * a);
        return finish(d, i, dir, sl, dir > 0 ? 'Squeeze breakout' : 'Squeeze breakdown');
      }
    },
    // ---- parameter sensitivity: the live rule with one setting moved; a robust rule should not fall apart ----
    ...[['brk20', 'brkLen', 20, '20-candle breakout'], ['brk40', 'brkLen', 40, '40-candle breakout'], ['stop15', 'stopAtr', 1.5, 'stop 1.5× ATR'], ['stop25', 'stopAtr', 2.5, 'stop 2.5× ATR']].map(([id, key, v, label]) => ({
      id: 'sens-' + id, tfs: ['4h', '1d'],
      name: 'Sensitivity · V3 with ' + label,
      rule: `The live rule with only one change: ${label} (live: ${key === 'brkLen' ? C.brkLen + '-candle breakout' : C.stopAtr + '× ATR stop'}). Large swings in results from a small change would mean the live setting is fragile.`,
      sig: (d, i, ctx) => { const old = C[key]; C[key] = v; try { return v3(d, i, ctx); } finally { C[key] = old; } }
    })),
    {
      id: 'v3-structure', tfs: ['4h', '1d'],
      name: 'V3 breakout + structure agrees',
      rule: 'The live V3 breakout signal, taken only when the last two confirmed swings agree with it (higher highs and higher lows for longs, lower highs and lower lows for shorts).',
      sig: (d, i, ctx) => { const s = E.sig(d, i, ctx); return s && !s.blocked && s.conf.st === s.dir ? s : null; }
    },
    {
      id: 'sweep-reversal', tfs: ALL_TF,
      name: 'With-trend liquidity sweep',
      rule: 'Price wicks below an older confirmed swing low and the candle closes back above it (mirror for shorts), on the trend side of EMA200, with the next timeframe up and the BTC daily trend agreeing. Stop 0.2 ATR beyond the lowest low (highest high) of the last 5 candles; at most 3 ATR. First candle that closes back only.',
      sig: (d, i, ctx) => {
        if (i < d.start || i < 12) return null;
        const c = d.c[i], a = d.a[i], es = d.es[i];
        if (!(a > 0) || isNaN(es)) return null;
        let dir = 0;
        if (E.sweep(d, i, 1) && !E.sweep(d, i - 1, 1) && c > es && c > d.o[i]) dir = 1;
        else if (E.sweep(d, i, -1) && !E.sweep(d, i - 1, -1) && c < es && c < d.o[i]) dir = -1;
        if (!dir) return null;
        if (ctx.hd != null && ctx.htf && ctx.hd !== dir) return null;
        if (ctx.reg != null && ctx.reg !== dir) return null;
        const sl = dir > 0 ? lowest(d.l, i - 4, i) - 0.2 * a : highest(d.h, i - 4, i) + 0.2 * a, R = (c - sl) * dir;
        if (!(R > 0) || R > 3 * a) return null;
        if (dir < 0 && c - C.rr * R <= 0) return null;
        return targets({i, dir, type: dir > 0 ? 'Sweep long' : 'Sweep short', entry: c, sl, R, score: 50, conf: {st: E.structure(d, i).st}, t: d.ct[i]});
      }
    }
  ];
}
