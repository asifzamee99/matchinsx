-- =====================================================================
--  Match Centre update 6 — Man of the Match
--  Run once in Supabase → SQL Editor → New query → Run. Safe to re-run.
--  Adds ONE new empty column. Does not change, move or delete any existing data.
-- =====================================================================
alter table public.matches add column if not exists motm_id uuid references public.players(id) on delete set null;

-- Check: your results are untouched
select match_no, status, home_score, away_score, motm_id from public.matches order by match_no;
