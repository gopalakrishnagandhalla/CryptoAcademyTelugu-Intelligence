# APEX QUANT
**Institutional-style Crypto Futures Intelligence Platform**

APEX QUANT is a fresh, isolated project scaffold on the `apex-quant` branch. It does not modify the existing Crypto Academy Telugu Intelligence application on `main`.

## Safety status
- Research, analysis and paper-trading project only.
- No exchange order placement or real-money execution is implemented.
- No live market feed is claimed until exchange adapters are connected and validated.
- Never commit API keys, secrets, or account credentials.

## Project layout
- `index.html` — dashboard shell
- `css/styles.css` — responsive dark terminal UI
- `js/app.js` — dashboard interactions and explicit data-status handling
- `config/risk-defaults.json` — conservative, configurable paper-risk defaults
- `docs/ARCHITECTURE.md` — system design and validation plan

## Build sequence
1. UI shell and project boundaries
2. Exchange market-data adapters with freshness and schema checks
3. Regime and multi-timeframe analytics
4. Setup detection and explainable signal scoring
5. Position sizing, fee/slippage-aware risk engine
6. Historical backtesting with out-of-sample and walk-forward validation
7. Paper execution, trade journal and performance analytics
8. Optional exchange execution only after separate safety review and explicit authorization

## Important
A score is a ranking, not a probability of profit. Backtest results are not guarantees. Futures trading involves substantial risk, including loss of all allocated capital.