# Routine: Post-kickoff take-profit (one-shot)

| Field | Value |
| --- | --- |
| Name | `<MATCH> take-profit` |
| Type | One-shot. The bot creates it after a confirmed fill and it deletes itself. |
| Schedule | About 5 minutes after official kick-off, as `minute hour day month *` in your timezone |
| Result goes to | You, in the bot's chat |

Why it exists: Polymarket cancels resting sports limit orders at kick-off, so a pregame take-profit gets wiped. The take-profit is rested after kick-off instead.

The bot fills in the placeholders from the confirmed ticket. You do not create this routine by hand.

## Prompt

```text
After kick-off of <MATCH>, look up the current Gina manage-orders and positions tools. Confirm the funded wallet is <YOUR_WALLET_LABEL>.

If the position in market <MARKET_SLUG> is gone, flat, resolved, or the match is past full time, tell the owner and delete this routine.

Otherwise rest a sell take-profit covering the full remaining share size. Ladder for draw fills: about one third of the shares at 1.7x, 2.1x and 3.2x entry (a 14c entry gives 24c, 30c and 45c), rounded to tick and capped below 99c. For other markets use the single price agreed in chat: <TP_PRICE>. Use an explicit price, prefer the market slug, and use the standing authorization from the confirmed ticket.

Tell the owner the order id, shares and price. Then delete this routine, because it is one-shot.
```

## Rules

- Never rest a sports take-profit before kick-off.
- Do not leave a recurring cron running after the job is done.
- Do not swap markets or change the take-profit size unless the owner asks.
- Never use Definitive or Flash trades.

See the [Football post-KO take-profit routine](../skills/football-post-ko-take-profit-routine/SKILL.md) skill for the full procedure.
