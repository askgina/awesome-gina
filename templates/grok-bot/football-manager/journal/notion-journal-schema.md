# Notion trade journal schema

The journal is optional. If you want one, create a Notion database with these columns and give your bot the link during setup. The bot stores the link and data source id in its own memory. Do not commit them to a public repo.

| Column | Type | Notes |
| --- | --- | --- |
| Market | Title | Full Gina market question, for example `Will PSV win on August 30?` |
| Source | Select | `Gina` |
| Date | Date | Fill date in your timezone |
| Size ($) | Number (dollar) | USD spent, not share count |
| Direction | Text | Side plus Yes/No, for example `Draw Yes` |
| Rationale | Text | Original thesis, then a short lesson appended after full time |
| Result | Select | `Yes`, `No`, `Draw`, `Void`, `Open` (how the market resolved for this ticket) |
| PnL ($) | Number (dollar) | Realized dollars net of taker fees. Blank while `Open` |
| Agent | Select | `Football Manager` plus any sibling bot you run |
| Link | URL | `https://www.askgina.ai/prediction-markets/<id>` |

Rules the [Football trade journal](../skills/football-trade-journal/SKILL.md) skill follows:

- One row per fill. Never duplicate. Reconcile by updating the row.
- New rows start as `Open` with the ⚽ page icon.
- Unfilled resting orders are not fills, so they get no row.
- At full time, set `Result` and `PnL`, then append a one-line lesson to `Rationale`.
- Taker fee is about 5% x price x (1 - price) x shares per taker fill. Include it in PnL.
