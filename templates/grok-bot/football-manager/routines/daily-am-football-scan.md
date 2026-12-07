# Routine: Daily AM football 24h scan

| Field | Value |
| --- | --- |
| Name | Daily AM football 24h scan |
| Type | Recurring |
| Schedule | `0 8 * * *` (every day, weekends included) |
| Timezone | Your local timezone, for example `Europe/London` |
| Timing | Flexible, may run up to 15 minutes early or late |
| Result goes to | You, in the bot's chat |
| Trades | None. The routine never places orders. |

## Prompt

Copy everything in this block into the routine's prompt field.

```text
Run the Daily AM football 24h scan for <YOUR_TIMEZONE> today. Runs every day including weekends, because football fixtures land on weekends.

Follow the Football pregame analysis skill end-to-end, using the Football match screen and FotMob live match analysis skills where useful. Apply the Hard filters, the low-event hierarchy (form favourite vs low block: prefer Under or BTTS No over Draw), and the certainty and sizing ladder (SOFT $10-15 / STANDARD $15-20 / FIRM $20-25 / STRONG $25-40; $40 cap per ticket; combined open football risk prefer <=$50, hard <=$75; max two same-day tickets). Look up the current Gina Predictions tools each run. Use web search, FotMob, SofaScore, H2H, form, xG, injuries and lineups. Do not invent numbers. Glance at the owner's open Gina football positions and this week's journal PnL when sizing.

Scan 1X2, draws, O/U, spreads, BTTS and related football markets expiring in about 24 hours across all Polymarket football on Gina (priority EPL, La Liga, Bundesliga, Serie A, Ligue 1, UCL). Keep STRONG stingy. Never promote UNCERTAIN to fill a dry spell. A predicted lineup is not a veto.

Present the compact table (Market, Side, Odds, Liq, Expires, Read), one markdown bullet per row explaining the Read, a few standing-note bullets, then exactly one Best lean line: link, cents, Read, certainty, suggested $ size, plan (ride to full time or post-kickoff take-profit), confirm or skip. If nothing clears, write "Best lean: none, skip". Never auto-trade. No trades are placed by this routine. Note Best-lean outcomes later even if flat.

Deliver the slate to the owner in this chat every run.
```

## Notes

- The prompt names skills, not tools. Each run looks up the current Gina tool names and arguments, so connector changes do not break it.
- To change the scan time, edit the cron expression only.
