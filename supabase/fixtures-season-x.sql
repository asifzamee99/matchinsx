-- =====================================================================
--  Intra Navy Season X — official fixtures (from the published fixture card)
--  Paste into Supabase → SQL Editor → New query → Run.
--  Replaces any matches that have NOT started yet; refuses if a match has started.
--  Times are Bangladesh time (+06).
-- =====================================================================
do $$
begin
  if exists (select 1 from public.matches where status not in ('scheduled','postponed')) then
    raise exception 'A match has already started; fixtures were not changed.';
  end if;
  delete from public.matches;

  insert into public.matches
    (match_no, stage, round_label, home_team_id, away_team_id, home_label, away_label, kickoff_at, venue, half_minutes, et_minutes, players_on_field)
  select f.no, f.stage, f.round, h.id, a.id, f.hl, f.al, f.ko::timestamptz, '', f.half, 5, 7
  from (values
    ( 1, 'Group',      'Day 1',      'Royal Armada',  'Sea Raptors',   '',          '',                  '2026-12-25 14:15+06', 10),
    ( 2, 'Group',      'Day 1',      'Sea Wolves',    'Thunder Fleet', '',          '',                  '2026-12-25 14:45+06', 10),
    ( 3, 'Group',      'Day 1',      'Tiger Sharks',  'Royal Armada',  '',          '',                  '2026-12-25 15:15+06', 10),
    ( 4, 'Group',      'Day 1',      'Sea Raptors',   'Sea Wolves',    '',          '',                  '2026-12-25 15:45+06', 10),
    ( 5, 'Group',      'Day 1',      'Thunder Fleet', 'Tiger Sharks',  '',          '',                  '2026-12-25 16:15+06', 10),
    ( 6, 'Group',      'Day 1',      'Royal Armada',  'Sea Wolves',    '',          '',                  '2026-12-25 16:45+06', 10),
    ( 7, 'Group',      'Day 1',      'Sea Raptors',   'Thunder Fleet', '',          '',                  '2026-12-25 17:15+06', 10),
    ( 8, 'Group',      'Day 2',      'Sea Wolves',    'Tiger Sharks',  '',          '',                  '2026-12-26 13:00+06', 10),
    ( 9, 'Group',      'Day 2',      'Royal Armada',  'Thunder Fleet', '',          '',                  '2026-12-26 13:30+06', 10),
    (10, 'Group',      'Day 2',      'Sea Raptors',   'Tiger Sharks',  '',          '',                  '2026-12-26 14:00+06', 10),
    (11, 'Semi-final', 'Semi-final', null,            null,            '2nd place', '3rd place',         '2026-12-26 15:00+06', 10),
    (12, 'Final',      'Final',      null,            null,            '1st place', 'Semi-final winner', '2026-12-26 15:50+06', 15)
  ) as f(no, stage, round, home, away, hl, al, ko, half)
  left join public.teams h on h.name = f.home
  left join public.teams a on a.name = f.away;
end $$;

-- Check: 12 rows, teams filled for matches 1–10
select m.match_no, to_char(m.kickoff_at at time zone 'Asia/Dhaka', 'Dy DD Mon HH12:MI AM') as kickoff,
       m.stage, coalesce(h.name, m.home_label) as home, coalesce(a.name, m.away_label) as away, m.half_minutes
from public.matches m
left join public.teams h on h.id = m.home_team_id
left join public.teams a on a.id = m.away_team_id
order by m.match_no;
