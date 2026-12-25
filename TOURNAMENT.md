# Match Centre add-on — fixtures, live scores, timer, subs, squads & tiers

This add-on sits **beside** the auction app. It adds new files only; no existing file is changed,
so the auction (`/`, `/stage`, `/admin`) keeps working exactly as before.

| Route | Who | What |
|-------|-----|------|
| `/tournament` | Everyone | Live match centre (score, running clock, timeline, line-ups & subs), next-match countdown, live updates feed, fixtures & schedule, points table, Golden Boot, squads with S/A/B/C tiers |
| `/tournament/control` | Organisers | Generate fixtures, edit matches, kick-off / pause / half-time / full-time, goals, cards, substitutions, line-ups, penalties, live notes, undo |

Squads and tiers come straight from the auction database (sold players, their `category` = tier,
position, foot, age and price), so they always match the auction results export.

## Setup (one time)

1. **Supabase → SQL Editor → New query**: paste all of `supabase/tournament.sql` and click **Run**.
   It creates two tables, `matches` and `match_events`, with public read-only access and realtime.
   It does not touch the auction tables. Safe to re-run.
2. Push to GitHub. Vercel redeploys automatically. No new environment variables are needed.
3. Open `/tournament/control`, log in with the **same admin username and password** as `/admin`,
   click **Fixtures**, check the first kick-off time, slot length and venue, and click **Generate fixtures**.

## Files added

```
supabase/tournament.sql                         ← matches + match_events tables, RLS, realtime
src/lib/tournament.ts                           ← types, clock maths, standings, tiers, round-robin generator
src/hooks/useTournamentData.ts                  ← live data (Supabase Realtime) + derived stats + ticking clock
src/app/api/tournament/route.ts                 ← admin-only API (reuses the auction's admin session)
src/app/tournament/page.tsx                     ← public Match Centre
src/app/tournament/control/page.tsx             ← organiser control panel
src/components/tournament/*.tsx                 ← dashboard UI
src/components/tournament/control/*.tsx         ← control-panel UI
```

## Running a match (control panel)

- **Before kick-off:** pick the match → **Edit line-up** for each team (tick the starting players; the
  limit is "players on the pitch", 7 by default, changeable per match in *Match settings*).
- **Kick off** starts the clock. Every phone computes the time from the server's start stamp, so all
  screens show the same clock without refreshing.
- **Pause / Resume**, **−1m / −10s / +10s / +1m** to correct the clock, **Added time** shows a "+N" board.
- **Half-time → Start 2nd half → Full-time.** After the 2nd half you can also start extra time or a
  penalty shoot-out (enter the shoot-out score; it shows as "(4 – 3 pens)").
- **Goal / Penalty / Own goal / Yellow / Red:** choose the type, the player (players on the pitch are
  marked ●), an optional assist, and leave *Minute* blank to use the live clock.
  A red card removes the player from the pitch.
- **Substitution:** pick the player going off and the player coming on. Subs are rolling (unlimited)
  unless you set *Max subs* for the match. A sent-off player cannot come back.
- **Mistake?** Delete the entry in the *Match log*. Deleting a goal recalculates the score;
  deleting a sub swaps the players back. *Reopen match* undoes full-time. *Reset match* (in settings)
  wipes the match back to scheduled.
- **Post a live update** for anything else ("Kick-off delayed 10 minutes").

## Format assumptions (all editable)

- Single round robin: 5 teams → 10 group matches, ordered so no team plays two in a row, plus an
  optional Final (Group 1st v Group 2nd; set the real teams in *Match settings* when known).
- 20-minute halves, 5-minute extra-time halves, 7 players on the pitch.
- Points: win 3, draw 1. Ties: goal difference, then goals scored.

## Update 2 (21 Dec 2026): jerseys, captains, tie-breakers, undo and resets

Run `supabase/update-2-jerseys-captains-undo.sql` once in the Supabase SQL Editor (safe to re-run).

- **Jersey numbers** appear next to every player (squads, line-ups, goal buttons, timeline). Edit them in
  Control → **Squads** (type the number, press Enter).
- **Captains**: Control → **Squads** → press **C** next to the player. A gold "C" shows on the public page.
- **Add a player** (late additions) in Control → **Squads**. Only players added there can be removed.
- **Points table** order: points → goal difference → head-to-head (between the level teams) → penalty shoot-out.
  The table shows a *Tie-break* column and a plain-language explanation. When teams are still level after
  head-to-head, enter the shoot-out result in Control → **Table**.
- **Big goal buttons**: in a live match, tap **GOAL** for the scoring team, then tap the player (number + name).
  Tick *Penalty* or *Own goal* first if needed.
- **Undo** (top of each match): reverses the last thing done in that match: goal, card, sub, whistle, line-up,
  settings, even a match reset. Press repeatedly to go further back.
- **Reset this match**: back to 0–0, clock, events and line-ups cleared (Undo brings it back).
- **Reset tournament** (sidebar): every match back to scheduled with no events; fixtures, squads, jersey numbers
  and captains are kept. Type RESET to confirm. This one can't be undone.
- **Auction board** moved to `/auction` (the home page opens the Match Centre).

## Update 3 (21 Dec 2026): full admin editing

Run `supabase/update-3-nicknames.sql` once (adds a nickname field, pre-filled from the jersey sheet).

Everything can now be changed from Control → **Squads**:
- **Edit** on any player: full name, nickname (shown big on the goal buttons), jersey number, position, tier,
  preferred foot, age, team (moves the player; they leave un-played line-ups and stop being the old team's captain),
  bought-for and base price. **Delete player** (auction players need DELETE typed to confirm).
- **Team details**: team name, short code (the crest follows the short code, so a renamed team keeps its logo),
  auction purse.
- Match log: the pencil on any goal, card, sub or update lets you fix the minute, scorer, assist, goal type
  (goal / penalty / own goal), card colour or note. Score recalculates; Undo works on edits too.
- Match details (teams, kick-off, venue, half length, players on pitch, subs) are in each match's **Match settings**.

## Update 4 (22 Dec 2026): knockout auto-sync, manual overrides, 9-a-side line-up check

Run `supabase/update-4-knockout-sync.sql` once.
- Semi-final and Final fill in by themselves when the last group match reaches full-time (and the Final's second
  slot when the Semi-final finishes, penalties included). Reopening a group match puts them back to TBD.
- Control panel sidebar: **Recalculate / sync fixtures** does the same on demand.
- Match settings → each side: *Team comes from* (Group 1st… / Winner of match N / Picked by hand) and
  **Auto-sync from standings** vs **Manual override**. A manual pick is never overwritten. Status can be switched
  Scheduled ↔ Postponed there; Live and Full-time stay on the clock buttons.
- **Kick off** is locked until both teams have exactly 9 starters saved, each including a goalkeeper. The panel says
  exactly what's missing. The server refuses it too.

## Update 5 (23 Dec 2026): player stats, penalties, shoot-outs, photos

Run `supabase/update-5-stats-penalties-shootout.sql` once.
- **Stats page** (`/tournament/stats`, "Stats" in the menu): goals, assists, G+A, minutes, goals per match, penalties
  conceded / saved, clean sheets, cards; sortable, filter by team / position / name. Shoot-outs in their own table.
- **Line-ups**: press **GK** on the goalkeeper when saving a line-up (else the player listed as GK is used).
- **Penalty during a match**: tap **Penalty to XX** under the team's GOAL button → who conceded it → Scored / Missed /
  Saved → who took it (→ which keeper saved it). Editable and undoable in the match log.
- **Shoot-out** (level Semi-final or Final only): after the last period press **Penalty shoot-out**, pick who kicks
  first and the keepers, then tap kicker → result for each kick. Only players on the pitch at the final whistle can
  kick. When it's decided press **Confirm result & full-time**; the winner moves on automatically.

- **Player photos**: Control → Squads → Edit on a player → Photo → choose an image, crop it square, Save. Stored in
  this project's Supabase storage (`player-photos` bucket) and shown everywhere straight away.

## Update 6 (25 Dec 2026): instant controls, multiple subs, Man of the Match, export
Run `supabase/update-6-motm.sql` once (adds one empty `matches.motm_id` column; nothing else changes).

- **Instant controls.** Goals (goal pad, team desk, penalties), cards, clock pause/resume/±time/added time and subs
  show on the control panel the moment you tap; the save runs in the background, in the order pressed. The header
  chip shows `Saving… n` / `All saved ✓`; if a save fails a red message appears and the screen corrects itself.
  The browser sends how long the action waited before sending (`ago`), so the clock and event minutes use the moment
  the button was pressed, whatever the phone's own clock says. Undo snapshots are saved after the response (`after()`),
  knockout sync only runs when a result can change, and the API runs in Vercel's Dublin region next to the database.
- **Several subs at once.** "+ Add another sub" in each team's Substitution box; one press makes them all (`subs`
  action, one undo point "2 substitutions"; keeper passes to the incoming player).
- **Man of the Match.** Panel under the team desks once a match has started; tap a player (either team). Shown on the
  public match view, the fixture list (⭐) and the stats page (MOTM column + leader card).
- **Export log (Excel)** and **Backup (JSON)** buttons in the control panel sidebar: results with MOTM, the full
  event log, line-ups & minutes per match, player stats, table, shoot-outs, squads.
