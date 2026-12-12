// Research strategies for the daily backtest. They are NEVER used for live signals.
// Each rule returns the same shape as engine.sig(), so engine.backtest() runs it through the same next-candle-open
// entry, 2-target exit plan (half at 1R, stop to entry, rest at 3R), fees, slippage and funding as the live rule.
// A research rule is reported as "passed" only under the same walk-forward test the live rules face:
// positive average R in BOTH the older (in-sample) and newer (out-of-sample) part, with enough out-of-sample trades.
// Passing makes it a candidate for a separate, reviewed change to the engine; nothing switches on automatically.

export function strategies(E) {
  const C = E.CONF;
  const lowest = (a, i, j) => { let m = Infinity; for (let k = Math.max(0, i); k <= j; k++) m = Math.min(m, a[k]); return m; };
  const highest = (a, i, j) => { let m = -Infinity; for (let k = Math.max(0, i); k <= j; k++) m = Math.max(m, a[k]); return m; };
  const targets = (s) => Object.assign(s, {tp1: s.entry + s.dir * C.partial * s.R, tp2: s.entry + s.dir * C.rr * s.R});

  return [
    {
      id: 'v3-structure',
      name: 'V3 breakout + structure agrees',
      rule: 'The live V3 breakout signal, taken only when the last two confirmed swings agree with it (higher highs and higher lows for longs, lower highs and lower lows for shorts).',
      sig: (d, i, ctx) => { const s = E.sig(d, i, ctx); return s && !s.blocked && s.conf.st === s.dir ? s : null; }
    },
    {
      id: 'v3-room',
      name: 'V3 breakout + room to target',
      rule: 'The live V3 breakout signal, skipped when an older swing high (low) sits less than 2R before the 3R target. Live V3 only shows this as a warning.',
      sig: (d, i, ctx) => {
        const s = E.sig(d, i, ctx); if (!s || s.blocked) return null;
        return s.wall != null && (s.wall - s.entry) * s.dir / s.R < C.wallMinR ? null : s;
      }
    },
    {
      id: 'sweep-reversal',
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
