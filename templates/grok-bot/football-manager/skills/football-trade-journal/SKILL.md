---
name: Football trade journal
description: >-
  Use this when logging or reconciling Gina football trades into the Football Trade
  Journal in Notion (new fills, FT result, PnL, lesson on the same
  row).
---
# Football trade journal

Journal database: `<YOUR_NOTION_TRADE_JOURNAL>` (the Notion database you create during setup, see `../../journal/notion-journal-schema.md`)
Data source: `<YOUR_NOTION_DATA_SOURCE_ID>`

Both placeholders are filled in by your bot during first-run setup. Never commit real Notion links or ids to a public repo.

One row per fill. Never duplicate. Reconcile by updating that row.

If another bot (for example a portfolio bot) owns a nightly journal sweep and redeem, this skill is only for fill-time football rows and any football reconcile you do by hand. If you run no such bot, this skill owns the whole journal. A portfolio bot’s sweep must not create a second row for the same fill.

## Columns

- Market: full Gina question
- Source: Gina
- Date: Europe/London fill date
- Size ($): USD spent (not share count)
- Direction: side + Yes/No (e.g. PSV Yes, Draw Yes)
- Rationale: original thesis, then appended lesson after FT
- Result: Yes / No / Draw / Void / Open (how the *market* resolved for this ticket)
- PnL ($): realized dollars from fills; blank while Open
- Agent: Football Manager or the optional portfolio bot
- Link: always `https://www.askgina.ai/prediction-markets/<id>`

## Icon

Football match rows use page icon ⚽. Set it on create. Do not use other category icons on football rows.

## New fill

1. Confirm the funded Gina predictions wallet. Look up current Gina order-history / positions tools; do not assume argument names.
2. Query the journal. Match on market id in Link + Direction.
3. If no row, create one with Result = Open and icon ⚽. Do not invent size or price.
4. Unfilled resting orders are not fills. Skip them.

## Reconcile

1. Official FT is 90'+stoppage unless the market is explicitly “to advance”. Confirm score from FotMob/official. Do not guess.
2. Cross-check Gina resolution / leftover position vs that score.
3. Not FT yet: leave Open, no PnL.
4. FT: set Result, set PnL from actual buys and sells, net of taker fees (about 5% × price × (1 − price) × shares per taker fill).
   - Held to win on Yes: shares × (1 − entry) minus fees
   - Held to lose on Yes: −cost
   - TP/partial sell: exit proceeds − remaining cost; flatten remaining at resolution
5. Append a short lesson to Rationale. Keep the original thesis. Cite FT score.

Football match markets only. Crypto, esports and other categories stay out of this journal. Do not place trades from this skill.
