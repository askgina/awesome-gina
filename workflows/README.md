# Workflows

This folder holds community workflow examples for Ask Gina. A workflow is a versioned TypeScript `defineWorkflow` file that Gina can validate, dry-run, and schedule. Create Mode is how those workflows get planned and built in the product.

<div align="center">
<a href="https://www.youtube.com/watch?v=T47ialzAu_Y">
<img src="assets/youtube-thumbnail.jpg" alt="Create Mode on Gina, video walkthrough" width="860">
</a>
<br>
<sub>Create Mode on Gina: from a prompt, through a plan you approve, to a dry run and a schedule.</sub>
</div>

## Contents

- [How workflows get made](#how-workflows-get-made)
  - [Fast mode](#fast-mode)
  - [Pro mode](#pro-mode)
- [Planning example: trending Polymarket scanner](#planning-example-trending-polymarket-scanner)
- [Planning and build rules](#planning-and-build-rules)
- [Index of workflows in this folder](#index-of-workflows-in-this-folder)
- [Contributing](#contributing)

## How workflows get made

Create Mode has two paths. Fast mode goes straight from prompt to a reviewed workflow. Pro mode adds a written plan that you approve before any files are written.

### Fast mode

Fast mode is for straightforward jobs. You write a prompt, Gina runs safety checks, you get a Fast Review of what it built, and then you can schedule it. A typical Fast prompt:

```text
Send me a morning crypto market recap every weekday at 8am UK time
```

### Pro mode

Pro mode is for workflows that need a written plan before any code exists. The pipeline runs in order: Prompt, Plan, Build, Review, Run, Schedule.

**Prompt.** You pick Pro and describe the job in one or two sentences.

<div align="center">
<img src="assets/pro-prompt.png" alt="Create Mode home with Pro selected and the prompt: Build a market scanner that finds trending prediction markets on Polymarket" width="860">
<br>
<sub>Create Mode home, Pro selected, with the scanner prompt filled in.</sub>
</div>

**Plan.** Gina drafts a plan and streams it into the builder. The right pane shows a Plan Preview card with the workflow title, its shape ("Triggered scanner workflow"), the goal, and the proposed structure. Nothing is implemented yet: the sticky footer reads "Approval moves Gina from planning into implementation mode", with three actions: Refine, Approve & Edit, and Approve.

<div align="center">
<img src="assets/plan-preview.png" alt="Automation Builder at the Plan stage, with the Plan Preview card showing goal and workflow shape, and the approval footer" width="860">
<br>
<sub>The Plan Preview card: title, workflow shape, goal, and the approval footer.</sub>
</div>

Scrolling the preview shows the numbered checklist of steps the implementation will follow. Approving here is the gate: Pro mode does not write workflow files until you approve the plan.

<div align="center">
<img src="assets/plan-steps.png" alt="Plan Preview scrolled to the numbered checklist: define inputs, gather market data, compute trending score, format results, future extensions" width="860">
<br>
<sub>The plan's numbered checklist, with the Approve footer still in view.</sub>
</div>

**Build and Review.** After approval, Gina writes the workflow file and validates it. The Review stage shows the workflow's nodes, and each node's Code tab exposes the actual TypeScript, so you can read exactly what will run before anything executes.

<div align="center">
<img src="assets/review-code.png" alt="Review stage for Polymarket Trending Scanner, with the Scan Markets node's Code tab open showing TypeScript input handling" width="860">
<br>
<sub>Review stage: the Scan Markets node with its Code tab open, and the dry-run notice above the Run button.</sub>
</div>

**Run and Schedule.** The first run is a dry run: real data sources and parsing run normally, while transaction steps are simulated. Scheduling comes after a passing dry run. Once the live run tab shows "Dry run passed", you pick a cadence (every 5 or 15 minutes, hourly, daily, or a custom schedule) and schedule the workflow.

<div align="center">
<img src="assets/live-run-schedule.png" alt="Live run tab showing a passed dry run with the run JSON, next to the scheduling sidebar with cadence options" width="860">
<br>
<sub>A passed dry run with its output JSON, and the scheduling sidebar ready to set a cadence.</sub>
</div>

## Planning example: trending Polymarket scanner

This is the plan behind the video above, written in the same grouped-bullet shape the Plan Preview uses. The prompt:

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
- The footer states the handoff plainly: "Approval moves Gina from planning into implementation mode."
- Three actions are available: Refine, Approve & Edit, and Approve.

**What this became.** The video builds a workflow titled Polymarket Trending Scanner. The closest example already in this repository is [Polymarket Signal Scanner](polymarket-signal-scanner/README.md), which scans active markets, ranks high-signal candidates, and stores shortlist snapshots. [Polymarket Market Hygiene Scan](polymarket-market-hygiene-scan/README.md) is a related read-only scan that focuses on deduplicating event variants and flagging thin books.

## Planning and build rules

Create Mode follows a small set of rules when planning and building. They are worth knowing when you read or write examples in this folder.

- Plan first. Plans use grouped bullets, not a long flat list, and Gina asks a question only when a missing decision blocks the plan.
- No implementation before approval: no workflow files, no validate, no run until the plan is approved. One workflow target per turn.
- After approval, workflows are TypeScript `defineWorkflow` files at `automations/workflows/<id>@latest.ts`, with required fields version, id, name, stateFiles, and steps. Allowed step types are ts, sql, kv, host, and bash. Host tools come from the product's canonical list; do not invent tool names. In this repository, the copyable source for each example lives at `workflows/<workflow-folder>/references/<artifact>@latest.ts`.
- After each write, validate and then run. If either fails, patch the same file, and stop after at most two repair attempts unless the user asks to continue.
- Trading and transfer tools are dry-run by default. They go live only when a run is invoked with `--live`, and only after an explicit request for a live run.
- Before a workflow is called ready, its trigger, inputs, outputs, side effects, and failure modes are summarised.
- Scratch and debug files are cleaned up before finishing; nothing ad-hoc is left outside the canonical workflow file.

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
