---
name: Football post-KO take-profit routine
description: >-
  Use this right after a Gina football fill that needs a resting take-profit:
  create a one-shot routine ~5 minutes after official London KO to place the TP
  via manage-orders (Polymarket wipes sports limits at kick-off).
---
# Football post-KO take-profit routine

Use this **immediately after a confirmed Gina/Polymarket football fill** that has a planned resting take-profit (especially draw band tickets: entry → entry + ~10¢).

## Why

Polymarket **auto-cancels sports resting limit orders at official kick-off**. Pregame TPs get wiped. Rest the TP **after** KO only.

## Do this right after the fill lands

1. Confirm fill size (shares), side/outcome, market **slug** (prefer slug over numeric id), Gina link id, and official **London KO**.
2. Name the TP price(s). Draws use the ladder: ~1/3 of shares at 1.7×, 2.1× and 3.2× entry (14¢ gives 24/30/45¢). Otherwise the price agreed in chat.
3. Create a **one-shot** scheduled routine with your routines tool (create a one-shot routine):
   - **Schedule:** ~5 minutes after official Lon KO (`minute hour day month *` in the owner’s local zone). Time-critical, fire even outside weekday defaults when the match is tonight.
   - **Prompt intent:** After KO, look up current Gina manage-orders / positions tools; confirm the funded wallet; if position is gone/flat/resolved or past FT, tell the user and delete this routine; else create a resting **sell** (or flip as needed) for the TP ladder (or single TP) covering the **full remaining share size**, `placement: explicit_price`, `authorized: true`, prefer market slug; tell the user order id / shares / price; **delete this routine** (one-shot).
4. Tell the user the one-shot name, fire time (Lon), TP ¢, and that it self-deletes.

For draw fills, also create the 5-minute live draw watch from [Football pregame analysis](../football-pregame-analysis/SKILL.md) (profit lock, half-time and 65' exits, re-place missing ladder orders, delete at settlement).

## Do not

- Rest sports TPs pregame.
- Leave a recurring cron that keeps firing after the job is done.
- Swap markets or change TP size without the user asking.
- Place Definitive/Flash trades.

## Companion

Fill logging stays with [Football trade journal](../football-trade-journal/SKILL.md). Pregame analysis (entry/TP shape) stays with [Football pregame analysis](../football-pregame-analysis/SKILL.md).
