---
name: FotMob live match analysis
description: >-
  Use this when analysing a live (or just-finished) football match on FotMob to
  judge a 1X2 position: home win, away win, or draw. Pull match details,
  momentum, xG, shots, and events, then say hold, cut, or add.
---
# FotMob live match analysis

Use FotMob as the live source of truth for in-play football. Do not invent score, minute, xG, or momentum. Cite the FotMob match URL.

Applies whenever the user names a live game, pastes a FotMob link, or asks hold/cut/add on a home-win, away-win, or draw position.

## Resolve the match

Need a numeric FotMob `matchId`. Resolve in this order:

1. User pasted a FotMob URL. The id is the hash fragment (`…#5970111`) or the `matchId` query. Page path is `/matches/{slug}/{code}`.
2. User named teams + day. Fetch the date list, then pick the unique fixture:
   `https://www.fotmob.com/api/data/matches?date=YYYYMMDD`
   Date is the fixture calendar day (not always UTC). If the match is overnight, try both local dates. Each league has `matches[]` with `id`, `home.name`, `away.name`, `status.scoreStr`, `status.liveTime`, `status.utcTime`.
3. If several fixtures match, disambiguate with league, KO time (Europe/London), or venue. Do not guess.

Then fetch **one** details payload:

`https://www.fotmob.com/api/data/matchDetails?matchId={id}`

Prefer this JSON over the HTML page. The HTML match page often drops the clock and xG. If the API 404s or is empty, fall back to the match page `https://www.fotmob.com/en-GB/matches/{slug}` and a browser only if JSON is blocked.

Also keep `https://www.fotmob.com/en-GB/matches/{slug}/{code}#{matchId}` as the user-facing link.

Do **not** use `/api/matchDetails?matchId=` (no `/data/`) or `/api/search/suggest`, those 404.

## Read the payload

From `header` + `general`:

- Home / away names and ids (home is index 0)
- `header.teams[].score` and `header.status.scoreStr`
- Clock: `status.liveTime.short` (`HT`, `67’`, `FT`) and `liveTime.long`
- Period flags: `started`, `finished`, `ongoing`; `halfs.firstHalfStarted` / `firstHalfEnded` / `secondHalfStarted`
- Reds: `numberOfHomeRedCards`, `numberOfAwayRedCards`
- KO: `general.matchTimeUTC` / `matchTimeUTCDate`

From `content.matchFacts.events.events` (newest first):

- Goals (`type: Goal`) with `time` / `timeStr`, scorer, `newScore`, `isHome`, assist, own-goal, penalty
- Cards (`type: Card`) yellow/red and who
- HT/FT markers (`type: Half`)

From `content.matchFacts.momentum.main.data`:

- Array of `{minute, value}`. **Positive = home, negative = away** (xT-based). Note which side has been on top in the last 10–15 minutes vs the whole half.

From `content.stats.Periods.All` (and `FirstHalf` / `SecondHalf` when present), under `top_stats` plus shots/xG/passes:

- Ball possession (home, away)
- Expected goals (xG)
- xG open play, xG on target (xGOT)
- Total shots, shots on target, shots inside box
- Touches in opposition box
- Big chances / big chances missed
- Corners
- Accurate passes

`Periods.All` during HT is first-half-only. After 90'+ it is the full match. Always say which period the stats cover.

Ignore junk: poll widgets, transfer values, TV listings.

## Analyse the state

Always answer in this order:

1. **Clock and score.** Minute or HT/FT, score, who scored and when. Note reds.
2. **Territory and chance quality.** Possession, box touches, shots, xG and xGOT, big chances. A 1-0 on 0.08 xG vs 0.50 is a different game than 1-0 on 1.4 xG.
3. **Momentum.** Who ran the last 10–15 minutes. A goal spike that immediately fades still belongs to the other side.
4. **Finishing luck.** xGOT vs goals; big chances missed. One low-xG goal against a side that is missing sitters is fragile.
5. **Time remaining.** 90'+stoppage is the default resolution for football match markets unless the market is explicitly “to advance”. HT 1-0 is not FT 1-0. After ~70' a one-goal lead is much stickier than at 32'.

Do not treat pregame team quality as a substitute for the live tape. Use it only as a prior: a heavy favourite who is losing on chances is still more likely to get a result than a dog who is losing on chances.

## Evaluate the position

The position is one of: **home win**, **away win**, or **draw** (or the Yes/No of that outcome). Map market “team A / team B” onto FotMob home/away before talking.

Compare the live tape to the **current** price of that outcome (if a market price is available). Do not invent odds.

Give a single verdict:

- **Hold**, tape still supports the position; remaining time + xG/momentum do not make the price a gift to the other side.
- **Cut**, tape has turned against the position (second goal, red, collapse in xG/momentum, or late clock with the needed event still missing).
- **Add**, tape is better than the current price (favourite dominating xG while the position is still cheap). Only say add if the user asked about sizing or the price looks clearly wrong.
- **Uncertain**, HT with both sides creating, or stats missing.

State the remaining payoff plainly: what happens to the position if the next goal is home, away, or nobody scores. Asymmetry matters more than the already-sunk P&L.

If no market price was given, still give hold/cut/add on football grounds and say the tape is unpriced.

## Present

Short. Lead with clock, score, verdict.

Then 3–6 facts: xG, shots/on target, possession, box touches, last goal, momentum side, cards/reds. Link the FotMob match page.

If a market is in play, one line of current 1X2 vs the tape. Football match markets resolve 90'+stoppage unless marked “to advance”.

Do not place trades unless the user confirmed the ticket.

## Failures

- No `matchId` and no unique date-list hit → ask for the FotMob link rather than analysing the wrong game.
- Details JSON missing `stats` or `momentum` (low coverage) → say so, and only use score, clock, and events.
- Cached or stale fetch → re-fetch once. If the clock does not move, say the snapshot time.
- Never fill xG, minute, or score from memory of a previous match.
