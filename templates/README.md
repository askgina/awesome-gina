# Templates

Complete, copyable bot setups. Each template folder has its own README with setup steps, a profile or system prompt, skills, routines and a manifest (`template.json`).

Canonical path: `templates/<platform>/<template-slug>/`

## Grok Bot

| Template | What it does |
| --- | --- |
| [Football Manager](grok-bot/football-manager/README.md) | Daily football market screen on Ask Gina with graded tickets, one sized Best lean, post-kickoff take-profits and a trade journal. Trades only when you confirm. |

## Contributing a template

- Read [CONTRIBUTING.md](../CONTRIBUTING.md) first.
- Keep secrets, wallet addresses, personal positions or PnL, private links and personal names out of the folder. Use placeholders such as `<YOUR_NOTION_TRADE_JOURNAL>`.
- Include a README with setup steps, requirements, a first-run checklist and a not-financial-advice disclaimer where trading is involved.
- Declare connectors, side effects and routine schedules in `template.json`.
