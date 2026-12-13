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

  const v3 = (d, i, ctx) => { const s = E.sig(d, i, ctx); return s && !s.blocked ? s : null; };
  const ALL_TF = ['1h', '4h', '1d', '1w'];

  return [
    {
      id: 'v3-fixed3r', tfs: ['4h', '1d'],
      name: 'Earlier V3: fixed 3R target',
      rule: 'The rule that was live until 13 December 2026: fixed 3R final target and no room check. Kept to show what the switch to the next-swing-level target changed.',
      sig: (d, i, ctx) => v3(d, i, Object.assign({}, ctx, {fixedR: true}))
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
