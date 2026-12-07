# Workflows

Gina Workflows enable users to run automations that were defined either in plain language or in code. You described a job once, as a prompt or as a TypeScript `defineWorkflow` file, and Gina turned it into a versioned workflow it could validate, run, and schedule on your behalf.

Before anything ran for real, you tested the workflow in Gina's sandbox. A sandbox run was a dry run: live data sources and parsing ran normally, but there were no real-money side effects unless you explicitly asked for a live run. Once a dry run passed, you scheduled the workflow to fire on a trigger (for example, when BTC dropped 5%) or on any time interval down to the second: every 30 seconds, every minute, hourly, daily, or a custom cadence.

This folder holds 17 community workflow examples built that way. A few of the things people used them for:

- Code on a granular interval: [BTC 5m Polymarket x Hyperliquid Runtime Pack](btc-5m-pm-hl-runtime-pack/README.md) ran four code-based lanes every minute (scan, place, and hedge) plus a daily attribution review.
- Scheduled research: [Polymarket Signal Scanner](polymarket-signal-scanner/README.md) scanned active prediction markets on a cadence and ranked the highest-signal candidates on each run.
- Risk triggers: [Emergency Risk Exit](hyperliquid-kill-switch-and-flatten/README.md) cancelled open orders and flattened exposure the moment emergency guardrails were breached.

<div align="center">
<a href="https://www.youtube.com/watch?v=T47ialzAu_Y">
<img src="assets/youtube-thumbnail.jpg" alt="Create Mode on Gina, video walkthrough" width="860">
</a>
<br>
<sub>Create Mode on Gina: from a prompt, through a plan you approve, to a dry run and a schedule.</sub>
</div>

## Contents

- [How workflows were made](#how-workflows-were-made)
- [Planning example: trending Polymarket scanner](#planning-example-trending-polymarket-scanner)
- [Planning and build rules](#planning-and-build-rules)
- [Index of workflows in this folder](#index-of-workflows-in-this-folder)
- [Contributing](#contributing)

## How workflows were made

Create Mode was where workflows got planned and built. It had two paths, Fast and Pro, and both ended in the same place: a validated workflow, a passing dry run, and a schedule.

Fast mode went straight from prompt to a reviewed workflow. You wrote a prompt, Gina ran safety checks, built the workflow, and presented a Fast Review of what it had built before you scheduled it. It suited straightforward jobs where the prompt was the whole specification, for example:

```text
Send me a morning crypto market recap every weekday at 8am UK time
```

Pro mode added a written plan that you approved before any code existed, and its pipeline ran in order: Prompt, Plan, Build, Review, Run, Schedule. You described the job in a sentence or two, and Gina drafted a plan and streamed it into the builder as a Plan Preview card: the workflow title, its shape (for example "Triggered scanner workflow"), the goal, and a numbered checklist of implementation steps. Nothing was implemented at this point. The sticky footer read "Approval moves Gina from planning into implementation mode" and offered three actions: Refine, Approve & Edit, and Approve. Pro mode did not write workflow files until you approved the plan.

<div align="center">
<img src="assets/plan-preview.png" alt="Automation Builder at the Plan stage, with the Plan Preview card showing goal and workflow shape, and the approval footer" width="860">
<br>
<sub>The Plan Preview card: title, workflow shape, goal, and the approval footer.</sub>
</div>

After approval, Gina wrote the workflow file and validated it. The Review stage showed the workflow's nodes, and each node's Code tab exposed the actual TypeScript, so you could read exactly what would run before anything executed. The first run was always a dry run: real data sources and parsing ran normally while transaction steps were simulated. Scheduling came after a passing dry run. Once the run tab showed "Dry run passed", you picked a cadence (anywhere from every 30 seconds to hourly, daily, or a custom schedule) and scheduled the workflow.

## Planning example: trending Polymarket scanner

This is the plan behind the video above, written in the same grouped-bullet shape the Plan Preview used. The prompt:

```text
Build a market scanner that finds trending prediction markets on Polymarket
```

Workflow shape: Triggered scanner workflow.

**Goal**
- One workflow that scans Polymarket for trending markets.
  - Focus on discovery, ranking, and readable output.
  - Read-only: no trading, no order placement.

**Workflow shape**
- Triggered scanner workflow.
  - Manual run first; optional scheduled runs later.

**Steps**
1. Define inputs
   - Category filter: all / politics / sports / crypto / etc.
   - Result count: for example, top 10-25.
   - Optional exclusions: low liquidity, near-resolved, and duplicate topics or series.
2. Gather market data
   - Pull trending and search results from Polymarket tools.
   - Optionally fetch a broader dataset for SQL-style filtering.
3. Compute the trending score
   - Base the score on volume and activity.
   - Boost for recent momentum, and for a resolution that is soon but not too soon.
   - Penalize illiquid or stale markets.
4. Format results
   - Include question, slug, category, yes price, volume, end time, and a short score explanation.
   - Save a report artifact and return a summary.

Future extensions (optional follow-on work, not required steps): scheduled scans, alerts for newly trending markets, and category-specific leaderboards.

**Risks and open questions**
- "Trending" is subjective: highest recent volume is only one possible definition.
- Data availability and schema drift in upstream market tools.
- Noise control: near-resolved markets, thin books, duplicate event series.
- Delivery preference: report artifact only, a console summary, or an alert-style output.

**Approval**
- The footer stated the handoff plainly: "Approval moves Gina from planning into implementation mode."
- Three actions were available: Refine, Approve & Edit, and Approve.

**What this became.** The video built a workflow titled Polymarket Trending Scanner. The closest example in this repository is [Polymarket Signal Scanner](polymarket-signal-scanner/README.md), which scans active markets, ranks high-signal candidates, and stores shortlist snapshots. [Polymarket Market Hygiene Scan](polymarket-market-hygiene-scan/README.md) is a related read-only scan that deduplicates event variants and flags thin books.

## Planning and build rules

Create Mode followed a small set of rules when planning and building. They are worth knowing when you read or write examples in this folder.

- Plan first, in grouped bullets; Gina asked a question only when a missing decision blocked the plan.
- No implementation before approval: no workflow files, no validate, no run. One workflow target per turn.
- Workflows are TypeScript `defineWorkflow` files at `automations/workflows/<id>@latest.ts`, with required fields version, id, name, stateFiles, and steps. Allowed step types: ts, sql, kv, host, and bash, with host tools drawn from the product's canonical list (do not invent tool names). In this repository, the copyable source for each example lives at `workflows/<workflow-folder>/references/<artifact>@latest.ts`.
- After each write, the workflow was validated and then run. On failure, the same file was patched, and work stopped after at most two repair attempts unless you asked to continue.
- Trading and transfer tools were dry-run by default; `--live` applied only after an explicit request for a live run.
- Before a workflow was called ready, its trigger, inputs, outputs, side effects, and failure modes were summarised.
- Scratch and debug files were cleaned up before finishing; nothing ad-hoc was left outside the canonical workflow file.

## Index of workflows in this folder

### Market Data

| Workflow | Description |
| --- | --- |
| [Polymarket Market Hygiene Scan](polymarket-market-hygiene-scan/README.md) | Scan active markets, deduplicate event variants, and flag thin-liquidity books. |
| [Polymarket Signal Scanner](polymarket-signal-scanner/README.md) | Scan active Polymarket markets, rank high-signal candidates, and persist shortlist snapshots. |
| [Crowded Trade Scanner](hyperliquid-funding-and-crowding-scanner/README.md) | Rank crowded Hyperliquid perp setups using funding, spread, and held-exposure pressure. |
| [NBA Matchup Edge Report](nba-matchup-edge-report/README.md) | Build the daily NBA matchup edge markdown report used by a downstream executor. |

### Trading

| Workflow | Description |
| --- | --- |
| [Weather Bond Rotator](weather-bond-rotator/README.md) | Rotate exact Polymarket weather close-to-bond watchers and emit gated dry-run trade intents. |
| [BTC 5m Polymarket x Hyperliquid Runtime Pack](btc-5m-pm-hl-runtime-pack/README.md) | Four-workflow pack that prices BTC 5-minute Polymarket markets off Hyperliquid, places passive Polymarket orders, hedges filled inventory with the Hyperliquid BTC perp, and reviews results daily. Experimental. |
| [Signal Prediction Stop-Loss v2](signal-prediction-stoploss-v2/README.md) | Attempt 15m BTC signal trades and monitor filled positions with stop-loss exits. |
| [BTC Hourly Stop-Loss](btc-hourly-sl/README.md) | Run BTC hourly entry and stop-loss logic from minutes 45-58 each hour. |
| [BTC Hourly Force Sell](btc-hourly-sell/README.md) | Force-close the BTC hourly position at minute 59 and clear state on a confirmed exit. |
| [Daily Trend Reversal](hl-ha-daily-ema7-riskflip/README.md) | Trade daily Hyperliquid trend reversals with bounded sizing, stale-order cleanup, and protective stops. |
| [Risk Budget Planner](hyperliquid-portfolio-risk-calibrator/README.md) | Read Hyperliquid portfolio state and output risk budgets, leverage caps, and rebalance guidance. |
| [Portfolio Rebalancer](hyperliquid-portfolio-rebalance-executor/README.md) | Trim Hyperliquid exposure back toward target leverage and concentration bands. |
| [Position Risk Watcher](hyperliquid-position-guardian/README.md) | Watch Hyperliquid positions for liquidation, spread, and stop-health risk, and cut exposure when needed. |
| [Auto Trailing Stops](hyperliquid-trailing-stop-maintainer/README.md) | Move and repair Hyperliquid protective stops using configurable trailing rules. |
| [Stale Order Cleanup](hyperliquid-stale-order-janitor/README.md) | Cancel stale, duplicate, and orphaned Hyperliquid orders that no longer match live exposure. |
| [Trend Basket Trader](hyperliquid-multi-asset-trend-basket/README.md) | Build and execute a bounded multi-asset Hyperliquid trend basket when momentum aligns. |
| [Emergency Risk Exit](hyperliquid-kill-switch-and-flatten/README.md) | Cancel open orders and flatten Hyperliquid exposure when emergency guardrails are breached. |

Several trading examples place or cancel live orders when armed. Treat trading examples as dangerous by default: keep dry-run on until you understand the side effects, and read each workflow's own README for its trigger, inputs, outputs, side effects, and failure modes.

## Contributing

Add new workflows under `workflows/<workflow-folder>/` as described in [CONTRIBUTING.md](../CONTRIBUTING.md), and run `ruby scripts/validate_primitives.rb` before opening a PR.

Nothing in this folder is financial advice; you are responsible for anything you run or schedule.
