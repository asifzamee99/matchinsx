# Intra Navy Season X — Match Centre (project notes for Claude)

Live site: https://matchinsx.vercel.app (Vercel project `matchinsx`, deploys on every push to `main`).
Owner: Asif Abdullah Zamee (GitHub `asifzamee99`). Database: the owner's own Supabase project.

## What this is
A Next.js 16 app (see AGENTS.md: read `node_modules/next/dist/docs/` before using Next APIs) that started as a
live player-auction site and now mainly serves the **Match Centre** for a 5-team, **9-a-side** football tournament
(25–26 Dec 2026, organised by the Navy Football Association).

- `/` redirects to `/tournament` (public Match Centre). `/auction` = original auction results board.
- `/tournament/control` = organiser control panel (same login as `/admin`, env `ADMIN_USERNAME/ADMIN_PASSWORD`).
- All admin writes go through `src/app/api/tournament/route.ts` (`action` switch, service-role Supabase client).
  The public pages only read (anon key) and stay live via Supabase Realtime.

## Data (supabase/)
- `teams`, `players` (from the auction; `category` = tier S/A/B/C, plus `jersey_no`, `nickname`), `matches`,
  `match_events`, `match_undo` (snapshot per admin action for Undo).
- Schema changes are SQL files the owner pastes into Supabase → SQL Editor: `tournament.sql`, `update-2…`, `update-3…`,
  `update-4-knockout-sync.sql`, `update-5-…`, `update-6-motm.sql` (`matches.motm_id`). `setup-new-project.sql` = everything for a brand-new project. Always idempotent;
  never touch existing results.

## Tournament rules encoded in code (`src/lib/tournament.ts`)
- Group: single round robin (10 matches). Table order: points → goal difference → head-to-head (points, then GD,
  between the level teams) → penalty shoot-out result (`teams.tiebreak_rank`).
- Bracket: Semi-final (match 11) = Group 2nd v Group 3rd; Final (match 12) = Group 1st v Winner of match 11.
  Slots use `home_source/away_source` (`GROUP:n`, `WINNER:n`, `LOSER:n`) and fill automatically once the group is
  finished (`resolveSlots` + `syncKnockouts` in the API). `*_manual = true` = admin override, never auto-changed.
- Table badges (→ Final, → Semi, Q, Out) appear only when mathematically certain: `clinchStatus` tries every
  W/D/L outcome of the remaining group matches. A `GROUP:n` slot fills before the group ends only if that place is
  certain; otherwise it waits for the last group match.
- Kick-off requires both line-ups saved with exactly `players_on_field` (9) starters incl. a goalkeeper
  (position contains GK). Checked in the UI and in the API (`lineupIssues`).
- Minutes played come from `home_start/away_start` (line-up snapshot at kick-off) + SUB/RED events; older matches
  without a snapshot are rebuilt by reversing subs/reds (`src/lib/stats.ts`). Goalkeeper per side = `*_keeper`
  (passes to the incoming player when the keeper is subbed off); clean sheet = keeper(s) of a finished match with 0
  conceded in normal/extra time.
- In-match penalties: `PENALTY_GOAL` / `PENALTY_MISSED` / `PENALTY_SAVED` events; taker = player_id, keeper (saves) =
  related_player_id, `conceded_by_id` = defender. Logged via the `penalty` action.
- Shoot-outs: Semi-final/Final only, level score. Kicks in `shootout_kicks` (separate from match stats); best of 5 then
  sudden death; only players on the pitch at the end (current line-up) may kick, no repeats until all have kicked.
  `shootout_finish` sets pens + full-time and the winner syncs into the next fixture.
- `/tournament/stats` = player stats page. Player photos live in `public/players/*.webp` (copied from the auction site).
- Group matches 10-minute halves, Semi 10, Final 15. Times are Bangladesh time (UTC+6).

## Speed (control panel)
- Match-time actions use `runFast` (ControlPanel): optimistic overlay (`control/optimistic.ts` + `optimistic` in
  `useTournamentData`) and a sequential background queue; slow actions (`run`) wait for that queue first. Requests carry
  `ago` (ms between press and send); the API stamps clock/minutes with `now - ago` (AsyncLocalStorage `nowMs()`).
- Undo snapshot reads run in parallel and the insert/prune happens in `after()`; `needsSync` limits knockout sync.
  `vercel.json` pins functions to `dub1` (Supabase is eu-west-1).
- Export: `src/lib/exportLog.ts` (xlsx loaded on demand + JSON backup).

## Working rules
- Keep existing styling, team data and completed results intact. Prefer additive SQL.
- Test with `npm run lint` and `npx tsc --noEmit`; build with `npm run build` (needs Google Fonts access).
- Commit as the owner (`170444658+asifzamee99@users.noreply.github.com`): Vercel Hobby blocks deploys of commits
  whose author isn't the account owner.
