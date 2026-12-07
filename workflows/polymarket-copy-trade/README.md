---
id: polymarket-copy-trade
slug: polymarket-copy-trade
name: Polymarket Copy Trade Workflow
type: workflow
summary: Watch Polymarket leader wallets through a Gravia trader_new_trade webhook and mirror their trades with conservative, capped follower sizing.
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
    - manage-gravia-watchers
    - read-orderbook
    - write-agentfs-state
    - place-prediction-trade
    - close-prediction-position
evidence:
  setup: workflows/polymarket-copy-trade/README.md#setup
  example: null
tags: [workflows, trading, polymarket, copy-trading, gravia, webhook]
---

# Polymarket Copy Trade Workflow

Workflow submission with artifact at `workflows/polymarket-copy-trade/references/polymarket-copy-trade@latest.ts`.

Ported from Ask Gina's checked-in copy-trade example (previously named `struct-copy-trade-example`). The trigger now runs on Gravia; Struct is no longer used.

## What it does

- **Bootstrap run** (no `trigger.payload`): validates inputs, derives a stable `stateNamespace`, and, when `createScheduledPrompt` is true, creates a Gravia conditional schedule for `trader_new_trade` on the listed `walletAddresses` that targets this same workflow.
- **Webhook run** (`trigger.payload` present): reads the leader's trade from `trigger.payload.data`, resolves the exact Polymarket market, applies wallet, market, side and probability-band guardrails, rejects duplicate or stale events, and derives a follower trade plan.
- Buys are sized from the leader's notional (`fixed` USD or a `sourceNotionalFraction`), capped by `maxNotionalUsd`.
- Sells mirror the fraction of shares the leader sold against the follower's tracked position, reconciled with live Polymarket holdings.
- Skips orders below the market minimum after an orderbook preflight. All live orders are full-immediate (FOK).
- Persists mirrored share state in `/workspace/outputs/polymarket_copy_trade_state.json`, keyed by `stateNamespace::sourceWallet::token::outcome`, and records unresolved drift when the follower cannot fully exit.

## Capability contract

- Trigger: Gravia conditional webhook `trader_new_trade` (created by the bootstrap run), or manual run for bootstrap.
- Inputs: `createScheduledPrompt`, `walletAddresses`, `stateNamespace`, `walletAllowlist`, `walletBlocklist`, `allowedTradeEvents`, `dryRun`, `marketAllowlist`, `marketBlocklist`, `allowedSides`, `sizingMode`, `fixedUsd`, `sourceNotionalFraction`, `maxNotionalUsd`, `maxSlippage`, `minProbability`, `maxProbability`, `skipIfMissingNotional`, `placeOrders`.
- Conservative defaults: `createScheduledPrompt = false`, `dryRun = true`, `placeOrders = false`, `allowedSides = ["buy"]`, `allowedTradeEvents = ["trader_new_trade"]`.
- Outputs: a deterministic plan with a stable reason (executed, dry run, duplicate, stale, below minimum size, filtered, unresolved drift).
- Side effects: `createScheduledPrompt` (bootstrap), `tradePredictionMarket` buys and sells when `placeOrders` is true and `dryRun` is false, state file writes.
- Failure modes: market not resolvable, missing source share count, below-minimum order size, orderbook too thin, follower holding smaller than the mirrored ledger (drift).

## Setup

1. Use `workflows/polymarket-copy-trade/references/polymarket-copy-trade@latest.ts` as the source artifact.
2. Validate with `workflow validate polymarket-copy-trade`.
3. Run once with `walletAddresses` set and `createScheduledPrompt: true` to create the Gravia watcher. Leave `dryRun: true` at first.
4. Review dry-run plans from a few webhook runs, then set `dryRun: false` and `placeOrders: true` with a small `maxNotionalUsd`.
5. Running bootstrap again creates another watcher; it is not ensure-exists.

## Security and permissions

- security.permissions: read-market-data, manage-gravia-watchers, read-orderbook, write-agentfs-state, place-prediction-trade, close-prediction-position.
- This workflow can place and close real Polymarket positions when `placeOrders` is true and `dryRun` is false. Keep `maxNotionalUsd` small and only follow wallets you trust.

## Evidence

- evidence.setup: workflows/polymarket-copy-trade/README.md#setup
- evidence.example: missing (add a run log before claiming verified status)
- Workflow artifact: workflows/polymarket-copy-trade/references/polymarket-copy-trade@latest.ts

## Backlinks

- [Category](../../docs/categories/workflows.md)
- [Awesome Gina Index](../../README.md)
