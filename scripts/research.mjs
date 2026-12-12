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
  const targets = (s) => Object.assign(s, {tp1: s.entry + s.dir * C.partial * s.R, tp2: s.entry + s.dir * C.rr * s.R});

  /* final target at the nearest older swing level that the trade has to get through (where opposite orders
     usually wait), instead of a fixed 3R. Levels closer than 1.2R are ignored (TP1 handles those); the target sits
     0.1R before the level. No level within 300 candles (price at new highs/lows) = 5R. Below 2R of room: no trade. */
  const liquidityTarget = (d, i, s) => {
    const piv = s.dir > 0 ? d.ph : d.pl, cnt = s.dir > 0 ? d.phc[i] : d.plc[i], arr = s.dir > 0 ? d.h : d.l;
    let best = null;
    for (let k = cnt - 1; k >= 0; k--) { const j = piv[k]; if (j < i - 300) break; const r = (arr[j] - s.entry) * s.dir / s.R; if (r >= 1.2 && (best == null || r < best)) best = r; }
    return best == null ? 5 : Math.min(5, best - 0.1);
  };
  const v3 = (d, i, ctx) => { const s = E.sig(d, i, ctx); return s && !s.blocked ? s : null; };
  const ALL_TF = ['1h', '4h', '1d', '1w'];

  return [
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
      id: 'v3-liq-target', tfs: ['4h', '1d'],
      name: 'V3 + target at the next swing level',
      rule: 'The live V3 entry and stop, but the final target is the nearest older swing high (low) beyond 1.2R, 0.1R before it, capped at 5R; 5R if price is past every swing of the last 300 candles. Skipped when that leaves less than 2R. Half still closes at 1R.',
      sig: (d, i, ctx) => { const s = v3(d, i, ctx); if (!s) return null; const tpR = liquidityTarget(d, i, s); return tpR < 2 ? null : Object.assign({}, s, {tpR, tp2: s.entry + s.dir * tpR * s.R}); }
    },
    {
      id: 'v3-2r', tfs: ['4h', '1d'],
      name: 'V3 with a 2R final target',
      rule: 'The live V3 rule with the final target at 2R instead of 3R. More trades reach the target; each winner pays less.',
      sig: (d, i, ctx) => { const s = v3(d, i, ctx); return s ? Object.assign({}, s, {tpR: 2, tp2: s.entry + s.dir * 2 * s.R}) : null; }
    },
    {
      id: 'v3-multi-listed', tfs: ['4h', '1d'], coin: 'multiListed',
      name: 'V3 on coins listed on most exchanges',
      rule: 'The live V3 rule, only on coins that today are listed on at least 3 of every 4 exchanges that answered (Bitget, Binance, OKX, Gate, MEXC, plus Bybit / KuCoin when reachable).',
      sig: v3
    },
    {
      id: 'v3-liq-multi', tfs: ['4h', '1d'], coin: 'multiListed',
      name: 'V3 + next-swing target, multi-exchange coins',
      rule: 'Both ideas together: the next-swing-level target (2R to 5R, skipped below 2R) and only coins listed on most exchanges.',
      sig: (d, i, ctx) => { const s = v3(d, i, ctx); if (!s) return null; const tpR = liquidityTarget(d, i, s); return tpR < 2 ? null : Object.assign({}, s, {tpR, tp2: s.entry + s.dir * tpR * s.R}); }
    },
    {
      id: 'v3-structure', tfs: ['4h', '1d'],
      name: 'V3 breakout + structure agrees',
      rule: 'The live V3 breakout signal, taken only when the last two confirmed swings agree with it (higher highs and higher lows for longs, lower highs and lower lows for shorts).',
      sig: (d, i, ctx) => { const s = E.sig(d, i, ctx); return s && !s.blocked && s.conf.st === s.dir ? s : null; }
    },
    {
      id: 'v3-room', tfs: ['4h', '1d'],
      name: 'V3 breakout + room to target',
      rule: 'The live V3 breakout signal, skipped when an older swing high (low) sits less than 2R before the 3R target. Live V3 only shows this as a warning.',
      sig: (d, i, ctx) => {
        const s = E.sig(d, i, ctx); if (!s || s.blocked) return null;
        return s.wall != null && (s.wall - s.entry) * s.dir / s.R < C.wallMinR ? null : s;
      }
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
