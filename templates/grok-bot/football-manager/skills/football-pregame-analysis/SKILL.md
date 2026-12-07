---
name: Football pregame analysis
description: >-
  Use this when analysing a football match before kickoff (Gina 1X2, draw, O/U,
  spreads, related props): grade from form/known outs, apply hard filters (incl.
  model-vs-consensus and cross-competition form), low-event instrument
  hierarchy, and Best-lean size from a certainty ladder aimed at steady WoW
  growth.
---
# Football pregame analysis

Use this for **pre-kickoff** football (soccer) markets on Gina: 1X2 Yes/No, draw, over/under, spreads/handicaps, BTTS, HT, and related match props. Do not invent prices, xG, injuries, lineups, or kick-off times. Cite URLs.

Live matches belong to [FotMob live match analysis](../fotmob-live-match-analysis/SKILL.md), not this skill.

Two analysis tracks, always both:

1. **Matchup, form, known outs, and xG**, the football. Team form, obvious absences already known from prior reports, xG trends, H2H, tempo. This is what the Read is based on.
2. **Draw analysis**, a separate check on every 1X2 event. Pregame Draw Yes around 20–27% is a known band; entry is pregame, take-profit sits a little above that entry (example: 24¢ in, 35¢ out), especially when both sides are slow starters.

Do not grade a row from book vs Gina alone. Books are a check, not the Read.

## Portfolio goal (sizing context)

Football Manager trades on your funded Gina predictions book aim for **steady week-over-week growth**, not max EV swings. Avoid catastrophic single-ticket or stacked losses. Before suggesting a Best-lean size, glance at open football exposure (positions) and recent journal PnL for the week. Cap risk so two full losers cannot wipe a green week.

## Scope

- Any league that actually has a Gina football market. Priority: Premier League, La Liga, Bundesliga, Ligue 1, UEFA Champions League. Then Serie A, EFL, domestic cups, and the rest.
- Resolve 90 minutes plus stoppage unless the market is explicitly “to advance” or a stated line (O/U, spread).
- Gina `$k` is CLOB liquidity, not volume. Link only `https://www.askgina.ai/prediction-markets/<id>`. Never Polymarket URLs.
- Gina listed times for football are usually KO, not FT. Always pair with official London KO.
- Spreads, handicaps, O/U, BTTS, HT, and related child markets are **in play and executable**. Do not assume they fail execute. Do not skip them. Do not swap a different market without asking.

## Pull the market (do not freeze tool args)

Each run, look up the current Gina predictions tools (expiring-markets, search, market details). Argument names change. Typical intent:

1. Football markets expiring in about the next 24 hours. Paginate. Do not stop at the first 10–20 rows.
2. Per fixture, pull the **full event**: home win, away win, draw, O/U, spreads, BTTS, HT, first-to-score, other related. A draw-only table is wrong.
3. Record **id, full market question** (e.g. `Will PSV win on August 30?`), side, Yes/No ¢, liquidity, Gina `end_date`. Prefer the Gina question text over a nickname.
4. Drop already-started and already-ended matches. Drop exact-score junk, especially leading No ≥0.91.

## Matchup, form, known outs, and xG

This section is the football. Run it on every remaining fixture before you grade any side (win, No, O/U, spread, BTTS). The Read is a football call, not “books agree with Gina.”

Minimum sources: FotMob plus one of SofaScore / a named book / a named news desk. Cite each.

### Fixture and KO

Confirm home, away, competition, and official London kick-off (league site, BBC, Sky, FotMob `status.utcTime`). Flag Gina listed time vs Lon KO.

### FotMob (pregame)

Resolve `matchId` from `https://www.fotmob.com/api/data/matches?date=YYYYMMDD` (fixture calendar day; try both local dates if overnight). Then:

`https://www.fotmob.com/api/data/matchDetails?matchId={id}`

Do **not** use `/api/matchDetails?matchId=` (no `/data/`) or `/api/search/suggest`. Prefer JSON over the HTML page.

Take what exists: listed absences, H2H block, recent form, xG if present, lineups/formation if posted. User-facing link: `https://www.fotmob.com/en-GB/matches/{slug}/{code}#{matchId}`.

Team/league pages on FotMob are fine for xG trends and table context when match details are thin.

### SofaScore and news

Open the SofaScore match page. Pull H2H, last-5/10 form, missing players, average xG for/against if shown, and lineup when posted.

Injuries/suspensions: club site, league report, or a named desk (BBC, Sky, Marca, kicker, L’Équipe). A rumour with no source is not a fact.

Context that actually moves a price: rest days, travel, European midweek, weather, managerial change, must-win vs dead rubber. Skip colour.

Named books (Pinnacle, bet365, OddsPortal) are a **sanity check** after the football, not the grade. Convert to implied % and de-vig. Cite the URL. Do not invent decimals. A 1–2¢ book/Gina gap with no football story is not a Read.

### Extra factors (always weigh)

- Motivation: title/European/relegation stakes, dead rubbers, derbies, cup priority.
- Schedule fatigue: midweek European/cup games, travel, short rest, likely rotation.

### What to extract (priority order)

For each side (and for the line), weight the Read in this order:

1. **Team form**, last 5–10 results **and** xG for/against trend (not just W-D-L). Prefer form in the **same competition** when available; domestic streaks into a new tournament are softer (see hard filter 8).
2. **Known / obvious outs**, injuries and suspensions already established from prior reports or team news. First-choice absences matter; maybes are softer
3. **H2H** in this competition, last 4–6 meetings
4. **Tempo**, first-15 / first-half scoring rates if available (also feeds the draw section)
5. **Predicted or confirmed XI**, note when confirmed (~hour before KO is normal timing). Predicted / expected XI for a day or two pregame is the default state, not a red flag

Your own probability for the specific outcome, then Gina’s ¢. The gap plus the football is the edge, not the book print.

### Lineups are not a deterministic gate

Almost all AM and day-ahead scans will only have **predicted** XIs. Confirmed teamsheets usually land about an hour before kick-off. That is expected.

- Do **not** stamp UNCERTAIN (or refuse STRONG) solely because the XI is predicted, expected, or “lastStarting11.”
- Do **not** require a confirmed lineup to clear STRONG when form + known outs + xG already tell a coherent story.
- Use a confirmed XI as an upgrade when it exists (and as a live check nearer KO). Flag cup rotation *risk* when form of the competition suggests heavy rotation, that is a football judgment, not a “predicted XI” veto.
- Still note predicted vs confirmed in standing notes for transparency; it must not drive the Read by itself.

### Grade from this tape

The unit of analysis is **one market side** (Will PSV win, Utrecht No, Over 2.5, Chelsea −1.5, Draw Yes).

- **STRONG**, about a 9/10 chance of hitting the take-profit and returning full stake plus profit (be stingy; no bet is fine). Form, known outs, and xG tell a coherent story, sources agree on the facts that matter, and Gina is wrong in a tradeable way. You can name a concrete order. “I like this team” is not STRONG. “Books ≈ Gina” is not a veto if the football is the edge. Predicted XI alone does not block STRONG.
- **UNCERTAIN**, mixed form, conflicting injury news that would actually change the call, cup/rotation risk that cuts both ways, or the football does not pick a side. Do **not** stamp UNCERTAIN just because Pinnacle matches Gina. Do **not** stamp UNCERTAIN just because the lineup is predicted.
- **WEAK**, juiced favourite, thin liquidity, conflicting rumour-only news, or the story is narrative only.

Be stingy with STRONG. Hunt edges on **wins, Nos, O/U, BTTS, and spreads**, not only draws. A heavy favourite at 88¢ is usually WEAK even if they should win.

O/U: use both teams’ xG for/against and recent totals. Name the line. If Gina has no standalone O/U id, say so.

Spreads: same football bar as 1X2. Treat them as executable.

## Hard filters (post Alavés / Deportivo / Betis–Getafe / Häcken, Sep 2026)

Apply on every grade and every Best lean. Do **not** invent one-game bans (e.g. “never women’s UWCL”), generalize the mechanism.

1. **Opponent outs ≠ home win.** Known outs or “soft recent wins” for the visitor default toward **Draw Yes**, **Under**, **BTTS No**, or **Away No**, not Home Yes, unless the home attack is clearly elite on xG/form **and** you can name why Gina’s Home Yes ¢ is wrong. Absences often compress games into 0–0 / 0–1 / 1–1, not home wins.
2. **No sequel narratives.** Do not Best-lean (or promote to STRONG) the **same injury/absence/caretaker story** twice within about 7 days without material new evidence. Example failure: Valencia outs → Sevilla Yes worked → Alavés Yes as sequel.
3. **Win-Yes at ≥50¢ needs a misprice.** A coherent story at a fair mid price is UNCERTAIN or skip, not Best lean. Only Best-lean / STRONG a Win Yes ≥50¢ when you state your own win probability and a concrete ≥5¢ gap vs Gina (not vibes).
4. **Instrument match + low-event hierarchy.** If the football story is low-event / blunted attacks, Best lean must be the prop that matches, **not** Win Yes. When one side is a **form favourite** (winning streak / high recent win rate) grinding vs a low-block or depleted opponent, prefer **Under / BTTS No** over **Draw Yes** (Betis 1–0 Getafe lesson: draw died to one breakaway; low-event props fit better). Use Draw when both sides are blunted or it is a true coin-flip; use Under/BTTS No when the favourite is likely to edge a 1–0 / 1–0-ish grind.
5. **Promoted / early-season unbeaten discount.** Early W-D streaks for promoted or newly assembled sides are soft. Do not use unbeaten alone as Best-lean or STRONG backbone; require quality of opposition and xG, not just the table.
6. **Best lean executable filter.** Prefer, in order: (a) draw-band tickets with football fit (and hierarchy #4 if low-event), (b) asymmetric No on juiced chalk, (c) clear ≥5¢ misprice on any side **with consensus support or multi-source football**, not a lone model print. Plain fair-priced UNCERTAIN Home Yes is **not** a Best lean, say “skip unless you insist” and name a better instrument if one exists.
7. **Lone-model vs consensus (Häcken lesson).** If the Best-lean case rests on **one model or sim** (e.g. Opta %) that is ≥~15¢ off Gina **while named books lean with Gina**, do **not** Best-lean **Win Yes** on that gap alone. Cap Read at UNCERTAIN. Prefer (a) **Best lean: none, skip**, or (b) a softer instrument that only needs the favourite to be overpriced (Draw band / Away No / Under), not the underdog to win. A model can still inform the Read; it cannot be the sole spine of a Win Yes Best lean when books+Gina disagree with it.
8. **Cross-competition / MD1 debut form discount.** Domestic “unbeaten in N” or league form transfers poorly into a **new competition opener** (MD1, club debut in that tournament, first European night of the season). Treat that form as soft backbone for Win Yes. Require competition-relevant H2H/xG or dampen to SOFT / skip Win Yes. Same spirit as filter 5, not a ban on any league or gender.

## Certainty + sizing (Best lean must name a size)

Goal: steady WoW growth; no catastrophic single-ticket or same-day stack losses. Suggest size on every Best lean. Do **not** auto-trade, user confirms. Glance at open the owner's open Gina football positions and this week’s FM journal PnL before sizing up.

### Certainty ladder (lean strength)

| Level | Meaning | Default size (USD) |
| --- | --- | --- |
| **SOFT** | Clears filters barely; band-only / ~1–3¢ vs books; real downside named; lone-model or cross-comp form risk | **$10–15** |
| **STANDARD** | Clean UNCERTAIN Best lean; instrument matches; no clear ≥5¢ misprice | **$15–20** |
| **FIRM** | UNCERTAIN but strong football + ≥5¢ misprice **or** draw-band with slow-start case and books aligned | **$20–25** |
| **STRONG** | Full STRONG Read + tradeable Gina misprice | **$25–40** |

Rules:

- Cap any single football ticket at **$40** unless the user asks bigger.
- Soft/Standard UNCERTAIN Best leans stay **≤$20** unless a named ≥5¢ misprice upgrades to Firm.
- Prefer the **bottom** of the band when: open football risk is already ≥$40, two FM losers in a row this week, or correlated tickets same KO window.
- After **two Best-lean process misses in ~7 days**, default size to SOFT/low STANDARD and require filters 7–8 clear. After **three**, prefer **Best lean: none, skip** unless a draw-band / asymmetric-No clears with books not fighting the thesis.
- Prefer the **top** of the band only when STRONG/Firm **and** open football risk is light.
- Same-day stack: max **two** football tickets; combined open risk prefer **≤$50**, hard stop **≤$75**. Do not stack two Home Yes or two correlated draws without saying the correlation risk.
- Full loss on one ticket should be recoverable with ~2–3 typical wins at our usual $20–25 clip, that is why Soft stays small.
- If Best lean is **none, skip**, do not invent a size.

### Best lean line format

Always end Best lean with: market link, ¢, Read, **certainty (SOFT/STANDARD/FIRM/STRONG)**, **suggested size $X**, plan (ride FT or post-KO TP), confirm or skip.

Example: `Best lean: Draw Bre–Che Yes @ 26¢, STANDARD, suggest $18, confirm or skip.`

Track Best lean FT hit/miss in memory even when the user stays flat (process grade, not only fills).

## Draw analysis

Run this on **every** 1X2 event, in addition to the matchup section. Do not let it swallow the table.

### When the band is on

Pregame **Draw Yes around 20–27%** on Gina has been a good actual-draw / buy-draw / live-exit band. Include those rows when they exist. Draws just outside the band can still be a ticket if the football fits; do not stretch every 28–30¢ into the band.

### The football that makes a draw ticket

A draw is not “two similar prices.” You need a matchup reason:

- Evenly matched sides (or a favourite that does not blow games open)
- Neither side is a reliable early scorer (slow starts, low first-15 / first-half goal rates, both miss a creator)
- Both likely to score *or* both likely not to, pick one and say why
- No obvious smash (rested favourite vs wrecked defence, must-win at home)
- Known outs that blunt the favourite’s attack (or both attacks) strengthen the draw case

If the favourite scores early a lot, skip the pregame draw even if the ¢ sits in-band.

### Draw grades (replaces the old draw grade)

- **STRONG:** a draw almost never reaches the 9/10 take-profit bar. Treat as effectively unavailable.
- **UNCERTAIN-A:** Draw Yes at 25–35¢, a close game (the two win prices within 20 points of each other), and both teams averaging more than 3 total match goals per game over their last 6. Small fixed stake (SOFT/STANDARD). If the game is level and the Draw bid reaches ~70¢, sell ~40% and let the rest ride.
- **UNCERTAIN-B:** draw that fails A but is priced at least 2¢ under the de-vigged bookmaker fair price. Smaller stake (SOFT).
- **WEAK:** no bet.
- Scan filter for any draw ticket: priced below de-vigged bookmaker fair, and Gina liquidity $50k+ (ideally $100k+).
- The 20–27¢ band and slow-start notes above are context only; the A/B grades govern.

### Entry and take-profit ladder

Enter pregame with a limit at or below the ask, after checking the wallet balance.

Take-profit ladder, rested only after official KO (Polymarket wipes sports limits at KO; re-place any that go missing):
- ~1/3 of shares at **1.7× entry**
- ~1/3 at **2.1× entry**
- ~1/3 at **3.2× entry**
- Example: 14¢ entry gives 24¢ / 30¢ / 45¢. Round to tick; cap below 99¢.

Follow [Football post-KO take-profit routine](../football-post-ko-take-profit-routine/SKILL.md) to place the ladder, and start the live draw watch below.

### Live draw watch (every draw fill)

Create a watch routine every 5 minutes from KO until the market settles. Use FotMob as the source of truth. Each run, check score, clock, ladder orders, and bids, then apply:
- **Profit lock:** big run-up while level, sell ~half the remaining shares, or enough to take back the stake plus ~half the profit.
- **Half-time, one team up by one:** sell at least half, if the Draw bid is 10¢ or more.
- **Half-time, one team up by two:** sell everything.
- **From ~65', any team leading:** sell the rest, if the bid is 3¢ or more.
- Re-place any ladder order that went missing.
- Sell with limit orders near the shown bid after checking the book, never a market sell.
- These live sells are part of the confirmed ticket's plan: execute only under the standing plan the owner confirmed for that fill; otherwise message the owner with the exact order to confirm.
- At settlement: report to the owner, log the result in the journal, flag any redeem to your portfolio bot (if you run one), and delete the watch.

### Fees

Polymarket taker fee is about **5% × price × (1 − price) × shares** per taker fill. Include it in expected value for Best lean sizing and in journal PnL.

## Trade idea (required for STRONG; Best lean always includes size)

One line, executable intent, **below the table** (not a sixth column):

- the ownere (Yes or No of that market)
- Entry (current Gina ¢)
- Plan: buy now; and/or rest a take-profit **after KO** via one-shot (draws: a little above entry, e.g. 24¢ → 35¢; other markets: name the number); and/or let it ride to 90'+stoppage
- **Suggested size** from the certainty ladder (required on Best lean; include on STRONG trade ideas)

Do not place trades unless the user confirmed the ticket. Do not place Definitive/Flash trades.

## Present (AM scan table)

Title line: **Football · D Mon YYYY** (Europe/London).

One compact markdown table. Columns exactly:

`Market | the ownere | Odds | Liq | Expires | Read`

- **Market:** `[full Gina question](https://www.askgina.ai/prediction-markets/<id>)`. Use the real question when you have it (`Will PSV win on August 30?`, `Will Chelsea vs Brighton end in a draw on August 30?`). Do not shorten to a nickname unless the question is missing. Do not wrap the table in a code block.
- **the ownere:** Yes or No (the side you are reading).
- **Odds:** Gina ¢ on that side.
- **Liq:** Gina `$k` CLOB. Use, if you do not have it. Do not invent.
- **Expires:** London KO. Flag if Gina time differs.
- **Read:** STRONG / UNCERTAIN / WEAK, from form / known outs / xG (and draw) sections, not from book vs Gina and not from predicted-vs-confirmed XI alone.

Sort **STRONG first** (most trusted at the top), UNCERTAIN middle, WEAK last. Mix market types in that sort.

A few short context bullets **below** the table. STRONG trade ideas live in those bullets. If none are STRONG, say so in one bullet. Do not pad with exact-score junk.

When the AM scan also asks for a **Best lean**, apply Hard filters + low-event hierarchy + **certainty ladder**. Name one STRONG if any; else the best UNCERTAIN that clears the executable filter. Always include **certainty** and **suggested $ size**. If nothing clears, say **Best lean: none, skip** (still list the closest runner-up). Never promote UNCERTAIN to STRONG to fill a dry spell. Never Best-lean a fair-priced Home Yes on opponent outs alone. Never Best-lean Win Yes on a lone-model gap when books sit with Gina (filter 7).
