---
id: btc-5m-pm-hl-runtime-pack
slug: btc-5m-pm-hl-runtime-pack
name: BTC 5m Polymarket x Hyperliquid Runtime Pack
type: workflow
summary: Four-workflow pack that prices BTC 5-minute Polymarket markets off Hyperliquid, places passive Polymarket orders, hedges filled inventory with the Hyperliquid BTC perp, and reviews results daily.
category: workflows/trading
status: experimental
owner: askgina
repo: https://github.com/askgina/awesome-gina
license: NOASSERTION
version: 0.1.0
visibility: unlisted
publicUrl: null
verification:
  tier: unverified
  lastVerifiedAt: null
security:
  permissions:
    - read-market-data
    - read-orderbook
    - read-polymarket-positions
    - read-polymarket-order-history
    - read-hyperliquid-positions
    - read-hyperliquid-open-orders
    - read-hyperliquid-trades
    - manage-prediction-orders
    - place-hyperliquid-orders
    - cancel-hyperliquid-orders
    - adjust-hyperliquid-leverage
    - write-run-artifacts
evidence:
  setup: workflows/btc-5m-pm-hl-runtime-pack/README.md#setup
  example: workflows/btc-5m-pm-hl-runtime-pack/README.md#evidence
tags: [workflows, polymarket, hyperliquid, btc, market-making, hedging, experimental]
relationships:
  strategyIds: []
---

# BTC 5m Polymarket x Hyperliquid Runtime Pack

Workflow pack submission with four artifacts under `workflows/btc-5m-pm-hl-runtime-pack/references/`.

> **Experimental.** This pack is a worked example of a cross-venue trading runtime: a prediction-market position hedged with a perp, shared state, double-armed live execution, strategy-scoped order cleanup, and attribution. The shipped schedule files for place and inventory-sync are armed for live orders on both venues at micro size (`$5` Polymarket orders, Hyperliquid hedge steps capped at `$100`); see [Security and permissions](#security-and-permissions) before creating them.

## What it does

The pack splits one sleeve into four workflows ("lanes") that share a single state file:

| Lane | Artifact | Role | Sends orders |
| --- | --- | --- | --- |
| scan | `btc-5m-pm-hl-maker-scan@latest.ts` | Read-only. Computes fair value from Hyperliquid price and realized volatility, applies the adaptive edge gate, picks a side, and prints the entry and hedge plan. | No |
| place | `btc-5m-pm-hl-maker-place@latest.ts` | Places one passive, post-only Polymarket order on the chosen side. If that order fills immediately, it sends the first Hyperliquid hedge in the same run. Cancels only Polymarket order IDs that earlier runs of this pack recorded in shared state. | Polymarket and Hyperliquid, when armed |
| inventory-sync | `btc-5m-pm-hl-inventory-sync@latest.ts` | The risk engine. Reconciles actual Polymarket inventory against the Hyperliquid BTC perp position and trades the perp toward the hedge target. Cancels stale pack-owned Polymarket orders and, near expiry, open Hyperliquid BTC orders. | Hyperliquid, when armed |
| attribution | `btc-5m-pm-hl-attribution@latest.ts` | Daily review. Summarizes fill quality, hedge-band hits, Hyperliquid trades in the lookback window, and recently resolved losing positions matched to this pack. Never trades. | No |

### How the Hyperliquid hedge works

1. Each Up or Down share is given a BTC delta in dollars from the fair-value model (`perShareDeltaUsd`, capped by `maxGrossBtcDeltaUsd`).
2. Net Polymarket delta is `(upShares - downShares) * perShareDeltaUsd`, read from actual positions, not from intended orders.
3. The hedge target is the opposite sign, scaled down: `targetHlUsd = -hedgeEta * netPmDeltaUsd`, clamped to `±maxGrossBtcDeltaUsd`. With `hedgeEta = 0.35` the hedge is deliberately partial. The effective eta is scaled internally by fill size and time to expiry.
4. `driftUsd = targetHlUsd - currentHlUsd`. Nothing is sent while drift is inside `hedgeBandUsd`.
5. Outside the band, the lane sends one Hyperliquid market order for `min(|driftUsd|, maxHedgeStepUsd)` at cross leverage `maxHlLeverage`, marked reduce-only when it only shrinks the existing position. Orders below `minHlOrderCoin` are skipped.
6. A hedge that would flip the perp from long to short (or back) is held back: it needs evidence above `reverseHedgeBandUsd` for `reverseConfirmCycles` consecutive runs, and with `flattenBeforeReverse` the lane first flattens, then opens the new side on a later run.

Signal behavior shared by scan and place:

- A dual-timeframe realized-volatility estimator with audit fields for detected interval, long and short vol, blend weight, estimator, and fallback status.
- A probability-aware adaptive edge gate. If both sides clear the gate, the side with the stronger Kelly score wins. If exactly one side clears, that side is taken.
- An explicit `entryPrice` / `entryMaxPrice` contract. Place treats `entryMaxPrice` as a hard placement cap.

## Capability contract

- Trigger: recurring schedule `* * * * *` in `UTC` for scan, place, and inventory-sync; recurring schedule `15 0 * * *` in `UTC` for attribution.
- Inputs (full list and defaults are in each artifact's `inputs` block):
  - market selection: `asset`, `timeframe`, `selection`
  - sizing and entry: `pmOrderUsd`, `pmMaxOpenOrders`, `entryPrice`, `entryMaxPrice`, `entryAfterStartSec`, `stopNewOrdersBeforeExpirySec`, `maxPmOrderAgeSec`
  - signal: `minEdgePct`, the `adaptiveEdge*` and `adaptive*PressureWeight` inputs, `maxAnnualizedVol`, `maxHlTopSpreadBps`, `realizedVolLookbackMinutes`, `realizedVolEwmaLambda`, `regimeShortVolReturnCount`, `probabilityAdaptiveEdgeSlopePct`, `allowProxyAnchorLive`
  - hedge: `hedgeEta`, `hedgeBandUsd`, `maxGrossBtcDeltaUsd`, `maxHedgeStepUsd`, `reverseHedgeBandUsd`, `reverseConfirmCycles`, `flattenBeforeReverse`, `immediateHedgeOnFill`, `maxHlLeverage`, `hlMarketSlippage`, `minHlOrderCoin`, `cancelPmOrdersBeforeExpirySec`
  - arming: `liveExecution` (default `false`)
  - attribution: `lookbackDays`, `tradeLimit`, `hedgeBandUsd`, `fillRateFloor`, `avgEdgeFloor`, `maxHedgeBandHitRate`
- Outputs:
  - scan: `plan_only` with fair value, chosen side, entry price, and hedge plan, or `no_trade` with a specific reason
  - place: the Polymarket order record and, on an immediate fill, the hedge decision and Hyperliquid trade; or `no_trade` with a reason
  - inventory-sync: `targetHlUsd`, `currentHlUsd`, `driftUsd`, the hedge decision (`normal_hedge`, `flatten_only`, `open_confirmed_reverse`, `wait_reverse_confirmation`, or a `skip_*` reason), and cancelled orders
  - attribution: fill rate, average chosen edge, hedge-band hit rate, Hyperliquid trade summary, and the strategy-matched resolved-loser view, written to `/workspace/artifacts/crossover/btc-5m-pm-hl-attribution.json`
- Side effects:
  - reads Polymarket series markets, order books, positions, and order history
  - reads Hyperliquid price, candles, order book, positions, open orders, and trade history
  - creates and cancels Polymarket orders through `managePredictionOrders`, only when the run is double-armed
  - sets Hyperliquid BTC cross leverage and places Hyperliquid BTC perp market orders, only when the run is double-armed
  - cancels open Hyperliquid BTC orders in the last `cancelPmOrdersBeforeExpirySec` seconds of the window, only when the run is double-armed
  - reads and writes the shared state file `/workspace/artifacts/crossover/btc-5m-pm-hl-shared.json`
- Failure modes:
  - no current series market, or missing outcome token IDs (`series_resolution_failed`)
  - Hyperliquid mid price missing (`hl_mid_missing`)
  - volatility above `maxAnnualizedVol`, a wide Hyperliquid spread, or low anchor confidence returns `no_trade`
  - neither side clears the adaptive edge gate, or the entry price is above `entryMaxPrice`
  - fewer than `stopNewOrdersBeforeExpirySec` (45) seconds left in the window: no new orders
  - hedge smaller than `minHlOrderCoin`: skipped for that run, so a small fill can stay unhedged
  - `maxGrossBtcDeltaUsd` set too small: every hedge falls below the minimum order and the run looks live while no hedge is sent
  - upstream provider timeout or malformed response

## Workflow steps

1. scan reads the current series market, Hyperliquid price, candles, and order book, and both outcome order books, then emits a plan or a `no_trade` reason.
2. place recomputes the same signal, checks the arming flags, cancels its own stale orders, and places one passive order. On an immediate fill it computes the hedge for the filled shares and sends it to Hyperliquid.
3. inventory-sync reads actual Polymarket positions and the Hyperliquid BTC position, computes target and drift, and trades the perp when drift is outside the band, within the step cap and the reversal rules.
4. place and inventory-sync persist compact state: the newest 200 `executions` and 200 `hedges`, as minified JSON, plus the per-series `pendingReverseHedge` record.
5. attribution reads shared state plus venue history once a day and writes the review artifact.

## Execution diagram

```mermaid
flowchart TD
  S[scan every minute] -->|plan or no_trade| V[Operator visibility]
  P[place every minute] --> G{liveExecution and --live}
  G -->|no| D[Dry run: write state only]
  G -->|yes| L[Passive Polymarket order]
  L -->|filled now| H1[Immediate Hyperliquid hedge]
  L --> ST[(Shared state file)]
  H1 --> ST
  D --> ST
  I[inventory-sync every minute] --> ST
  I --> B{Drift outside hedge band}
  B -->|no| N[No action]
  B -->|yes, same side| O[Hyperliquid perp order, capped per step]
  B -->|yes, opposite side| RV{Reversal confirmed}
  RV -->|no| W[Wait for confirmation]
  RV -->|yes| F[Flatten, then open new side]
  O --> ST
  F --> ST
  A[attribution daily 00:15 UTC] --> ST
  A --> R[Review artifact]
```

## Setup

1. Keep the artifacts at `workflows/btc-5m-pm-hl-runtime-pack/references/`.
2. Install each one as `/workspace/.harness/workflows/<workflow-id>@latest.ts`.
3. Validate each workflow: `workflow validate <workflow-id>`.
4. Run scan manually and confirm it returns `plan_only` or a specific `no_trade` reason.
5. Run place dry (no `--live`, `liveExecution: false`) and confirm it writes shared state without sending orders.
6. Run inventory-sync dry and confirm it computes a sane `targetHlUsd` and `driftUsd`.
7. Fund both venues (see [Shipped posture](#shipped-posture)).
8. Arm the inventory-sync minute schedule and confirm a live run reports a sane `targetHlUsd` and `driftUsd`. With no Polymarket inventory it should send nothing.
9. Run one small live place with both `--live` and `"liveExecution": true`, and confirm inventory-sync hedges the fill.
10. Arm the place minute schedule once that first live run looks right.
11. Enable attribution once there are enough fills to review.

Never run live place without live inventory-sync: inventory-sync is the lane that manages risk.

Supporting files:

- [`schedules/COMMAND_EQUIVALENTS.md`](./schedules/COMMAND_EQUIVALENTS.md): exact `workflow run` commands for each lane.
- [`schedules/*.jsonc`](./schedules/): schedule payload drafts, one per lane.
- [`SMOKE_TEST_CHECKLIST.md`](./SMOKE_TEST_CHECKLIST.md): the ordered pre-live checklist.

### Shipped posture

The schedules and command examples ship a micro-size profile, sized for about `$250` on Polymarket and `$150` on Hyperliquid (recorded as `capitalProfile` metadata in the schedule drafts). A first live run can still return `no_trade` if the volatility or anchor-confidence guards trip.

| Input | Value | Lanes |
| --- | --- | --- |
| `pmOrderUsd` | `5` | scan, place |
| `pmMaxOpenOrders` | `1` | place |
| `minEdgePct` | `0.028` | scan, place |
| `maxAnnualizedVol` | `1.25` | scan, place |
| `realizedVolEwmaLambda` | `0.93` | scan, place |
| `regimeShortVolReturnCount` | `4` | scan, place |
| `probabilityAdaptiveEdgeSlopePct` | `0.04` | scan, place |
| `allowProxyAnchorLive` | `false` | place |
| `hedgeEta` | `0.35` | scan, place, inventory-sync |
| `hedgeBandUsd` | `30` | inventory-sync, attribution |
| `maxGrossBtcDeltaUsd` | `200` | scan, place, inventory-sync |
| `maxHedgeStepUsd` | `100` | place, inventory-sync |
| `reverseHedgeBandUsd` | `60` | place, inventory-sync |
| `reverseConfirmCycles` | `2` | place, inventory-sync |
| `flattenBeforeReverse` | `true` | place, inventory-sync |
| `cancelPmOrdersBeforeExpirySec` | `45` | inventory-sync |
| `maxHlLeverage` (artifact default) | `2` | place, inventory-sync |
| `hlMarketSlippage` (artifact default) | `0.0025` | place, inventory-sync |

### Change inputs as one family

The three minute lanes describe one sleeve. Tune them together, never one at a time.

- Start from the Polymarket order size you actually want (`pmOrderUsd`) and use the same value in scan and place. Both use it to estimate shares and delta, so a mismatch makes scan describe a different sleeve from the one place is trading.
- inventory-sync does not take `pmOrderUsd`; it reacts to real inventory. Keep its `hedgeEta`, `hedgeBandUsd`, and `maxGrossBtcDeltaUsd` consistent with the size place is sending.
- Do not shrink `maxGrossBtcDeltaUsd` to the order size. The hedge target is clamped by it, and a hedge is only sent if it clears Hyperliquid's minimum order size. Set too small, a legitimate fill produces a target that is always below executable size.
- `maxHedgeStepUsd` damps churn without changing the target: each live order is `sign(driftUsd) * min(|driftUsd|, maxHedgeStepUsd)`, and the rest is picked up on later runs.
- place does not read `hedgeBandUsd`; keep it on inventory-sync and attribution, with the same value on both, or attribution's hedge-band hit rate will not describe the sleeve.
- Rejection-aware price retreat, markout suppression, and fill-size / time-to-expiry hedge scaling are internal behavior, not inputs.

## Runtime caveats

- Workflow `triggers` are metadata only. Real cadence comes from the schedules.
- The `schedules/*.jsonc` payloads are drafts. Check the exact `target` and `schedule` field names against your runtime once before relying on them.
- The runner parses `retry` but does not execute it. Nothing here relies on retries; inventory-sync is the recovery lane.
- Runtime config lives in workflow `input`, not `workflow.env`.
- Host-tool responses are normalized defensively inside single `ts` steps rather than assuming typed step outputs.
- Polymarket positions are read with `getPolymarketPositions` and `includeAllPages: true`, so inventory is complete on accounts with many open positions. The runtime must support that option.
- Hedges are Hyperliquid market orders with `hlMarketSlippage` tolerance. They pay the spread and taker fees on every step.
- After copying files into a workspace, verify them with `sha256sum`, then re-list the schedules and confirm their inputs still match the posture you intend.

## Security and permissions

- security.permissions: read-market-data, read-orderbook, read-polymarket-positions, read-polymarket-order-history, read-hyperliquid-positions, read-hyperliquid-open-orders, read-hyperliquid-trades, manage-prediction-orders, place-hyperliquid-orders, cancel-hyperliquid-orders, adjust-hyperliquid-leverage, write-run-artifacts.
- Live orders need double arming: the `--live` flag on the run **and** `"liveExecution": true` in the input. Either one alone is a dry run. `liveExecution` defaults to `false` in every artifact.
- The shipped place and inventory-sync schedule files are already armed (`"live": true`, `"liveExecution": true`). Set both to `false` before creating schedules if you want a dry rollout.
- Armed runs open leveraged perp exposure. The pack sets BTC cross leverage to `maxHlLeverage` (default `2`) on the Hyperliquid account before each hedge order.
- The hedge target is computed against the account's whole Hyperliquid BTC position. Run this pack on an account with no other BTC perp position, or it will trade that position toward its own target.
- Near expiry, inventory-sync cancels every open Hyperliquid BTC order on the account, not only its own.
- Polymarket order cancellation covers order IDs this pack recorded, aged orders on markets it traded, and, near expiry, any open order on the current series market. It does not cancel orders on other markets.
- Attribution's Polymarket summary is account-level, not pack-level, and is labeled that way in its output. Only `recentResolvedPmLosers` is matched to this pack's own executions.
- Do not store tokens, private keys, or auth headers in state or artifacts. The pack needs none in its inputs.

## Evidence

- Source artifacts: `workflows/btc-5m-pm-hl-runtime-pack/references/`
- Unverified local proof from the originating Gina app: the four artifacts were covered by a runtime-pack contract test suite, including tests for Hyperliquid position sign handling and the hedge step cap. Those tests are not part of this repository.
- Before going live, follow [`SMOKE_TEST_CHECKLIST.md`](./SMOKE_TEST_CHECKLIST.md).

## Backlinks

- [Category](../../docs/categories/workflows.md)
- [Awesome Gina Index](../../README.md)
