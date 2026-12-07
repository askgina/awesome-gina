# Smoke test checklist

1. `workflow validate btc-5m-pm-hl-maker-scan`
2. `workflow validate btc-5m-pm-hl-maker-place`
3. `workflow validate btc-5m-pm-hl-inventory-sync`
4. `workflow validate btc-5m-pm-hl-attribution`
5. Run scan once and confirm it returns either `plan_only` or a specific `no_trade` reason.
6. Run place once with `--live` omitted and `liveExecution: false` to confirm it writes shared state without sending orders.
7. Run inventory-sync once with `--live` omitted and `liveExecution: false` to confirm it computes `targetHlUsd` and `driftUsd` cleanly.
8. Inspect `/workspace/artifacts/crossover/btc-5m-pm-hl-shared.json` and confirm:
   - `currentSeriesId` is set
   - `anchorPrice` is set
   - `pendingReverseHedge` is present and inspectable
   - `executions` and `hedges` arrays are appending as expected
9. Fund both venues. The shipped micro-size profile assumes about:
   - Polymarket: `$250`
   - Hyperliquid: `$150`
10. Only after those checks, enable the every-minute live inventory-sync schedule and confirm a live run reports a sane `targetHlUsd` and `driftUsd`. With no Polymarket inventory it should send nothing.
11. With inventory-sync running live, run place once with both `--live` and `liveExecution: true` at reduced-capital settings:
    - `pmOrderUsd = 5`
    - `hedgeEta = 0.35`
    - `maxGrossBtcDeltaUsd = 200`
    - `reverseHedgeBandUsd = 60`
    - `reverseConfirmCycles = 2`
    - `flattenBeforeReverse = true`
    - `maxHedgeStepUsd = 100`
12. Confirm placement is passive and that inventory-sync hedges any fill.
13. Only then enable the every-minute live `place` schedule.
14. If you run attribution manually, pass the same `hedgeBandUsd = 30` used by live `inventory-sync` so the hedge-band hit-rate report matches the sleeve.
