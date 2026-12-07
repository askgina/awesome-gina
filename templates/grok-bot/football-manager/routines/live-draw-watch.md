# Routine: Live draw watch (every 5 minutes, per draw fill)

| Field | Value |
| --- | --- |
| Name | `<MATCH> live watch` |
| Type | Temporary. The bot creates it after every draw fill and deletes it at settlement. |
| Schedule | `*/5 * * * *` (every 5 minutes), from kick-off until the market settles |
| Result goes to | You, in the bot's chat |

## Prompt

```text
Live draw watch for <MATCH>, market <MARKET_SLUG>. FotMob is the source of truth for score and clock. Cite the FotMob match page.

Each run, check the score, the clock, the take-profit ladder orders and the Draw bid. Then apply the plan the owner confirmed for this fill:
- Profit lock: after a big run-up while the game is level, sell about half the remaining shares, or enough to take back the stake plus about half the profit.
- Half-time, one team up by one: sell at least half, if the Draw bid is 10c or more.
- Half-time, one team up by two: sell everything.
- From about 65 minutes, any team leading: sell the rest, if the bid is 3c or more.
- Re-place any ladder order that went missing.
- Sell with limit orders near the shown bid after checking the book. Never use a market sell.

Execute only under the standing plan the owner confirmed for this fill. If a step falls outside that plan, message the owner with the exact order to confirm.

At settlement: report the result to the owner, log it in the journal, flag any redeem to a portfolio bot if one exists, and delete this routine.
```

See the [Football pregame analysis](../skills/football-pregame-analysis/SKILL.md) skill, section "Live draw watch", for the full rules.
