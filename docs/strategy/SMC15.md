# Active strategy: SMC 15M, live rules (version 2, 30 Dec 2026)

Status: **no profit shown in testing, paper signals only**. `signal_approved = false`, `execution_enabled = false`, no order code exists.
Code: `assets/smc.js`, settings `LIVE_SET` (read with `M.live()`). Coins: `smc.coins` in `scripts/config.json` (57).
Version 1 (hybrid, score 75, net R:R 2.0) is `M.CONF`; the 4H / 1D breakout settings are in `backup-v3-breakout/`.

## Sequence (long; short is the mirror image)
1. Bitcoin's 4H direction is up: close > EMA50 > EMA200 and structure bullish. Neutral: no signals at all.
2. Equal lows on the coin's 15M chart (within 0.10 ATR) are swept by at least 0.05 ATR and the same candle closes back above.
3. Within 6 hours a 15M close above the last swing high by 0.05 ATR, with displacement (body > 1.2 x median, range >= 1 ATR).
4. The move leaves a fair value gap or an order block. Price returns to it within 12 hours.
5. A bullish 15M candle pattern within 6 candles of the first touch.
6. Stop below the sweep and the zone, minus 0.15 ATR. It must be 1% to 4% away.
7. Entry at the next 15M open, cancelled if more than 0.3 ATR away. Half closes at 1R and the stop moves to entry with fees; the rest at 2R. Limit 3 days.

## Risk
0.5% of the account per trade, at most 1%. At most 3 open trades, 2 in one direction, no new ones after -3R in a UTC day (applied to the paper record).
Leverage: the highest whole number up to 5x, isolated, at which liquidation is at least twice as far away as the stop. It never changes the loss at the stop.

## Costs (estimates)
Taker 0.06% + half of a 0.01% spread + 0.03% slippage on entry and stop; targets at maker 0.02%. Real funding for the last 90 days, before that 0.01% per 8 hours.

## Backtest groups
"pick": the first 12 coins before 21 Feb 2026, where the rules were chosen. "check": 18 more coins and the later dates of the first 12, where three
candidates were compared. "test": 27 coins opened once, after the rules were fixed. **All three are used up now.** A changed rule must be judged on candles after 30 Dec 2026.
