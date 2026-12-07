<div align="center">

# ⚽ Football Manager

### A Grok Bot template for daily football prediction-market screening on Ask Gina

![Grok Bot template](https://img.shields.io/badge/Grok_Bot-template-111111)
![Connector](https://img.shields.io/badge/connector-Gina_Predictions_MCP-0a7cff)
![Status](https://img.shields.io/badge/status-experimental-orange)
![Trades](https://img.shields.io/badge/trades-only_when_you_confirm-2ea44f)

</div>

Football Manager scans every football market on Ask Gina that kicks off in the next ~24 hours. It researches each game, grades every ticket **STRONG, UNCERTAIN or WEAK**, and sends you one table with one **Best lean** and a suggested size. If nothing clears the bar, it says skip.

It never trades on its own. You confirm the exact ticket, or you grant a scoped standing permission for a named slate. After a fill it rests the take-profit after kick-off, watches draws live, and writes the result to your journal.

This is a **Grok Bot template**. It is a bundle of a profile, skills, routines and setup notes you copy into your own bot.

<div align="center">
<img src="assets/daily-slate.png" alt="Football Manager daily slate: a table of markets with side, price, kick-off and note, followed by short bullets explaining each read" width="860">
<br>
<sub>The morning slate: one compact table, one bullet per row, one Best lean (or skip).</sub>
</div>

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [What is in this folder](#what-is-in-this-folder)
- [Requirements](#requirements)
- [Setup](#setup)
- [First-run checklist](#first-run-checklist)
- [Customisation](#customisation)
- [Safety](#safety)
- [Disclaimer](#disclaimer)

## Features

- **Daily 24h scan.** Every day at your chosen time, including weekends. Covers 1X2, draws, over/under, spreads, BTTS and related markets. Priority leagues are the Premier League, La Liga, Bundesliga, Serie A, Ligue 1 and the Champions League, plus any league with Gina markets.
- **Research on every game.** Form, xG trends, known absences, head-to-head, tempo and bookmaker prices from FotMob, SofaScore, web search and named bookmakers.
- **Honest grading.** STRONG is rare by design. UNCERTAIN and WEAK are first-class answers.
- **Hard filters.** Eight written rules stop the bot from repeating known mistakes.
- **Sized Best lean.** $10 to $40 per ticket from a certainty ladder, with caps on open risk.
- **Confirm before trade.** Nothing is bought without your yes.
- **Post-kickoff take-profit.** A one-shot routine rests the sell about 5 minutes after kick-off, because Polymarket wipes pregame sports limit orders at kick-off.
- **Live draw watch.** A 5-minute watch applies your profit-lock and half-time exit rules to draw positions.
- **FotMob live analysis.** Ask "hold, cut or add?" on any live game and get a verdict from the live tape.
- **Trade journal.** Optional Notion journal, one row per fill, with result, PnL and a lesson.
- **Optional reporting.** Send fills and closed-trade PnL to a portfolio bot if you run one.

## How it works

<div align="center">
<img src="assets/workflow.png" alt="Flowchart from the 8:00 daily scan through research, grading, filters, sizing, owner confirmation, buy, take-profit, live watch, journal and reporting" width="460">
</div>

The same flow as a diagram you can copy:

```mermaid
flowchart TD
    A[Daily scan at your chosen time] --> B[Gina Predictions: football markets expiring in about 24h]
    B --> C[Pull prices, liquidity and kick-off times]
    C --> D[Research each game]
    D --> E[Grade STRONG, UNCERTAIN or WEAK]
    E --> F[Hard filters, low-event hierarchy, draw-band check]
    F --> G[Size from the certainty ladder]
    G --> H[Table plus one Best lean, or skip]
    H --> I{You confirm?}
    I -- No --> J[No trade, track the Best lean result]
    I -- Yes --> K[Buy: full fill, 2% max slippage]
    K --> L[Log the row in the journal]
    K --> M[One-shot routine rests the take-profit after kick-off]
    K --> N[Live: FotMob says hold, cut or add]
    M --> O[Full time: settle PnL and lesson]
    N --> O
    O --> P[Report fills and PnL to a portfolio bot, optional]
```

### 1. The daily loop

1. The routine fires at your scan time and looks up the current Gina Predictions tools.
2. It pulls every football market expiring in about 24 hours, paginating until done. For each fixture it pulls the whole event: wins, draw, over/under, spreads, BTTS and related markets.
3. It drops started and finished matches, and exact-score junk.
4. It researches each remaining game and grades each market side.
5. It applies the hard filters, sizes the Best lean and sends you the slate.

### 2. Grading

The unit of grading is one market side, such as "PSV win Yes", "Utrecht No", "Over 2.5" or "Draw Yes".

| Grade | Meaning |
| --- | --- |
| **STRONG** | About a 9 in 10 chance of hitting the take-profit and returning full stake plus profit. Form, known absences and xG tell one coherent story, sources agree, and Gina is wrong in a tradeable way. Be stingy. No bet is fine. |
| **UNCERTAIN** | Mixed form, conflicting news that would change the call, or rotation risk that cuts both ways. The bot does not stamp UNCERTAIN just because the bookmakers match Gina, or because the lineup is only predicted. |
| **WEAK** | Juiced favourite, thin liquidity, rumour-only news, or a story that is narrative only. A heavy favourite at 88c is usually WEAK. |

The Read comes from the football (form, xG, absences, head-to-head, tempo). Bookmaker prices are a sanity check, not the grade. Confirmed lineups upgrade a Read but a predicted lineup never vetoes one.

### 3. Hard filters

Applied to every grade and every Best lean:

1. **Opponent outs do not mean a home win.** Absences usually compress games into low scores. Default to Draw, Under, BTTS No or Away No.
2. **No sequel narratives.** The same injury or caretaker story is not promoted twice within about 7 days without new evidence.
3. **Win Yes at 50c or more needs a misprice.** State your own win probability and a concrete gap of at least 5c.
4. **Instrument must match the read.** In low-event games the Best lean is the matching prop, not Win Yes. A grinding form favourite against a low block prefers Under or BTTS No over Draw.
5. **Promoted or early-season unbeaten runs are soft.** They need opposition quality and xG behind them.
6. **Best lean must be executable.** Prefer draw-band tickets with football fit, then an asymmetric No on juiced chalk, then a clear 5c misprice with multi-source support. A fair-priced UNCERTAIN Home Yes is "skip unless you insist".
7. **A lone model is not consensus.** If the case rests on one model that is far off Gina while the bookmakers side with Gina, cap the Read at UNCERTAIN.
8. **New-competition form is discounted.** Domestic streaks transfer poorly into a competition opener.

### 4. Sizing

| Level | Meaning | Default size |
| --- | --- | --- |
| **SOFT** | Barely clears the filters, small edge, real downside named | $10 to $15 |
| **STANDARD** | Clean UNCERTAIN Best lean, instrument matches | $15 to $20 |
| **FIRM** | Strong football case plus a gap of at least 5c, or a draw-band ticket with a slow-start case | $20 to $25 |
| **STRONG** | Full STRONG read plus a tradeable misprice | $25 to $40 |

- Hard cap of **$40** per ticket unless you ask for more.
- At most **two** football tickets per day. Combined open risk preferably **$50 or less**, hard stop **$75**.
- Size down when open risk is already $40 or more, after two losers in a week, or when tickets share a kick-off window.
- After repeated Best-lean misses the bot defaults to small sizes, then to skip.
- Every Best lean ends with: link, price, Read, certainty, suggested size, plan, confirm or skip.

### 5. Draw rules

- Draw Yes in roughly the 20 to 27c band is a known entry zone, but only with a football reason: evenly matched sides and slow starters.
- Draw grades: STRONG is effectively unavailable. UNCERTAIN-A needs Draw Yes at 25 to 35c, a close game, and both teams averaging more than 3 total goals per game over their last 6. UNCERTAIN-B is a draw priced at least 2c under the de-vigged bookmaker fair price, with a smaller stake.
- Scan filter: priced below the de-vigged fair price and $50k+ liquidity, ideally $100k+.
- Take-profit ladder, rested after kick-off: about a third of the shares each at 1.7x, 2.1x and 3.2x entry. A 14c entry gives 24c, 30c and 45c.
- Live exits: profit lock on a big run-up while level, sell at least half at half-time when one team leads by one, sell everything at half-time when a team leads by two, and sell the rest from about 65 minutes when anyone leads.

### 6. Confirm, take-profit, journal, reporting

- **Confirm.** The bot sends the exact order. You answer yes, change the size, or skip.
- **Take-profit.** After the fill it creates a one-shot routine for about 5 minutes after official kick-off. That routine rests the sell, tells you the order id, shares and price, then deletes itself.
- **Journal.** One row per fill in your Notion journal. At full time it sets the result and PnL (net of taker fees, about 5% x price x (1 - price) x shares) and appends a short lesson.
- **Reporting.** Fills and closed-trade PnL can go to a portfolio bot, if you run one. This is optional.

## What is in this folder

```text
football-manager/
├── README.md                          this file
├── template.json                      manifest: skills, routines, connectors, placeholders
├── profile.md                         bot description / system prompt
├── assets/
│   ├── daily-slate.png
│   └── workflow.png
├── skills/
│   ├── getting-started/               first conversation with a new owner
│   ├── football-pregame-analysis/     grading, hard filters, sizing, draw rules
│   ├── football-match-screen/         market pull and table shell
│   ├── fotmob-live-match-analysis/    hold, cut or add from the live tape
│   ├── football-post-ko-take-profit-routine/
│   └── football-trade-journal/
├── routines/
│   ├── daily-am-football-scan.md      recurring, 0 8 * * *
│   ├── post-kickoff-take-profit.md    one-shot, created per fill
│   └── live-draw-watch.md             every 5 minutes, created per draw fill
└── journal/
    └── notion-journal-schema.md       columns for the optional Notion journal
```

## Requirements

| Requirement | Needed | Notes |
| --- | --- | --- |
| Grok Bot account | Yes | You create one bot from this template |
| Gina Predictions MCP | Yes | `https://askgina.ai/ai/predictions/mcp`, docs at [docs.askgina.ai](https://docs.askgina.ai/predictions-mcp/index). Read-only is enough for scanning. Trading needs a funded account. |
| Web search and page fetch | Yes | Built in. Used for FotMob, SofaScore, injury news and bookmaker odds. No connector needed. |
| Notion | Optional | For the trade journal |
| A portfolio bot | Optional | Receives fills and PnL |

## Setup

### Quick path

1. Create a new bot in Grok Bot.
2. Open this folder on GitHub and copy the contents of `profile.md` and each file under `skills/` and `routines/`.
3. Paste them into your bot and say: "Set yourself up from this. Use profile.md as your instructions, save each SKILL.md as a skill, and create the daily scan routine. Then run the getting-started skill."

### Step by step

1. **Create the bot.** In Grok Bot, create a new bot and name it `Football Manager`.
2. **Paste the profile.** Copy the system prompt from [`profile.md`](profile.md) into the bot's description. Replace `<OWNER_NAME>`, `<YOUR_TIMEZONE>` and `<YOUR_SIZE_FLAG>`.
3. **Add the skills.** For each folder in [`skills/`](skills/), ask the bot to save the `SKILL.md` text as a skill with the same name. Do all six, including `getting-started`.
4. **Connect the connectors.**
   - Connect the **Gina Predictions MCP** from the app's connector settings and sign in. Never paste tokens into chat.
   - Optionally connect **Notion** for the journal.
5. **Set up the journal (optional).** Create a Notion database with the columns in [`journal/notion-journal-schema.md`](journal/notion-journal-schema.md). Tell the bot where it is. The bot keeps the link in its own memory, not in this repo.
6. **Create the routines.**
   - **Daily scan.** Create a routine from [`routines/daily-am-football-scan.md`](routines/daily-am-football-scan.md) with schedule `0 8 * * *` in your timezone. Make it flexible by about 15 minutes. Deliver the result to your chat.
   - **Post-kickoff take-profit.** Do not create this one by hand. The bot creates it after each confirmed fill, using [`routines/post-kickoff-take-profit.md`](routines/post-kickoff-take-profit.md).
   - **Live draw watch.** Also bot-created, after each draw fill, using [`routines/live-draw-watch.md`](routines/live-draw-watch.md).
7. **Run the getting-started skill.** The bot asks 8 questions one at a time: name, timezone, Gina connector, trading account, journal, scan time, sizing limits and sibling bots.
8. **Run a first scan.** Ask for a scan now, or wait for the first morning run.

## First-run checklist

- [ ] The profile is pasted and all placeholders are replaced.
- [ ] All six skills are saved.
- [ ] Gina Predictions shows as connected, and the bot can read a football market.
- [ ] You know which funded account the bot would trade on, and you have not given any wallet details in chat.
- [ ] The daily scan routine exists with the right time and timezone.
- [ ] The first slate has a table, one bullet per row and exactly one Best lean (or skip).
- [ ] Every market link goes to `askgina.ai/prediction-markets/<id>`.
- [ ] The bot asked you to confirm before any order.
- [ ] If you use a journal: the database exists and the bot can add a test row.
- [ ] After your first confirmed fill: a one-shot take-profit routine exists for about 5 minutes after kick-off.

## Customisation

- **Scan time and timezone.** Edit the cron expression in the routine. `30 7 * * *` runs at 07:30.
- **Leagues.** Change the priority league list in the routine prompt and in `football-pregame-analysis`.
- **Sizing.** Edit the ladder, the $40 cap and the $50 / $75 open-risk limits in `football-pregame-analysis`. Keep the numbers consistent with the routine prompt.
- **Grading bar.** Tighten or relax the STRONG definition and the hard filters. Each filter is a numbered rule, so you can add your own as filter 9 and up.
- **Draw rules.** Change the 20 to 27c band, the UNCERTAIN-A and B tests, the ladder multiples and the live exits.
- **Research sources.** Add or swap sources such as another stats site, a league site or a named news desk.
- **Journal.** Add columns, or drop the journal and remove the `football-trade-journal` skill.
- **Reporting.** Name a sibling bot in `profile.md` if you want fills and PnL sent somewhere.
- **Research-only mode.** Leave the trading account unfunded. The scan, grading and Best lean still work, and the bot tracks Best-lean results without money on them.

## Safety

- No trade without your explicit confirmation of the exact order, or a scoped and time-boxed standing permission.
- Routines never place orders on their own. The scan only reports.
- Take-profits are rested after kick-off, never pregame.
- Sell with limit orders near the shown bid after checking the book, never market sells.
- No secrets live in this repo. Connector sign-in goes through the app. Wallet addresses, Notion links and ids stay in your bot's memory.

## Disclaimer

This template is research and execution tooling, **not financial advice**. Prediction markets are risky and you can lose your whole stake. Grades are opinions produced from public data and can be wrong. Past results do not predict future results. You are responsible for every order you confirm, and for following the laws and platform rules where you live.
