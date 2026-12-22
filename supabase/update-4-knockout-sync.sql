-- =====================================================================
--  Match Centre update 4 — knockout auto-sync, manual overrides, 9-a-side
--  Run once in Supabase → SQL Editor → New query → Run. Safe to re-run.
--  Does not change any score, event or finished result.
-- =====================================================================

-- Where each knockout slot gets its team from:
--   'GROUP:1' = group 1st, 'GROUP:2' = 2nd …, 'WINNER:11' = winner of match 11, 'LOSER:11' = loser of match 11, '' = picked by hand
alter table public.matches add column if not exists home_source text not null default '';
alter table public.matches add column if not exists away_source text not null default '';
-- true = an admin picked this team by hand: automatic sync never touches it
alter table public.matches add column if not exists home_manual boolean not null default false;
alter table public.matches add column if not exists away_manual boolean not null default false;

-- Season X bracket: Semi-final = 2nd v 3rd, Final = 1st v Semi-final winner
update public.matches set home_source = 'GROUP:2', away_source = 'GROUP:3'
 where stage = 'Semi-final' and home_source = '' and away_source = '';

update public.matches f set home_source = 'GROUP:1', away_source = 'WINNER:' || s.match_no
  from (select match_no from public.matches where stage = 'Semi-final' order by match_no limit 1) s
 where f.stage = 'Final' and f.home_source = '' and f.away_source = '';

-- 9-a-side: nine players on the pitch in every match
update public.matches set players_on_field = 9 where players_on_field <> 9;

-- Check
select match_no, stage, home_label, home_source, away_label, away_source, players_on_field
from public.matches order by match_no;
