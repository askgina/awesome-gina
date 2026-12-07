---
name: Football match screen
description: >-
  Use this when screening football (soccer) match markets on Gina/Polymarket for
  a league slate (EPL, La Liga, UCL, or other leagues), comparing Gina 1X2 and
  related markets to official London kick-offs.
---
# Football match screen

Screen football match markets that exist on Gina/Polymarket. Do not invent prices, scores, or kick-off times.

For a real Read (STRONG / UNCERTAIN / WEAK) run [Football pregame analysis](../football-pregame-analysis/SKILL.md): matchup/lineups/xG plus the separate draw section. This skill is the pull + table shell only.

## Scope
- Leagues: Premier League, La Liga, UEFA Champions League, plus any other football league that actually has Gina markets (Serie A, Bundesliga, Ligue 1, EPL-adjacent, cups).
- Cover 1X2 (home / draw / away Yes-No), draw Yes, O/U, spreads/handicaps, BTTS, HT, and related. Spreads and child markets are executable. Do not assume they fail execute.
- Markets resolve 90 minutes plus stoppage unless the market is explicitly “to advance”.

## Pull
1. Discover markets via the Gina predictions connector (`getExpiringMarkets` with football/soccer/epl categories, and `searchPredictionMarkets` per fixture). Look up current tool args each run.
2. Per fixture take the full event: moneyline triple, draw, O/U, spreads, BTTS, related.
3. Record id, **full market question** (e.g. `Will PSV win on August 30?`), slug, Yes prices, liquidity (Gina `$k` is CLOB, not volume), and Gina `end_date`.
4. Link only as `https://www.askgina.ai/prediction-markets/<id>`. Never use Polymarket URLs.

## Research
Do not stamp UNCERTAIN because books ≈ Gina. Pull FotMob/SofaScore form, lineups, xG, injuries (see pregame skill). Named books are a check after the football.

Confirm official London kick-off. Flag Gina listed time vs Lon KO (Gina football times are usually KO, not FT).

Drop ended markets. Drop exact-score junk, especially leading No ≥0.91.

## Present
- Title **Football · D Mon YYYY**. Table: Market | the ownere | Odds | Liq | Expires | Read.
- Market cell is `[full Gina question](https://www.askgina.ai/prediction-markets/<id>)`.
- Sort STRONG first, UNCERTAIN middle, WEAK last.
- Context bullets below the table.
- Draw Yes in the ~20–27% band: enter pregame, rest TP a little above entry (example 24¢ → 35¢) when the sides do not score early. Immediate fills vs resting TPs are different tools.

## Do not
- Run a general all-category 70–90% bonding scan (that is a different job).
- Assume spreads fail execute.
- Place trades unless the user confirmed the ticket.
