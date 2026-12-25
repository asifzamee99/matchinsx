-- =====================================================================
--  ONE-CLICK SETUP for a NEW Supabase project (Match Centre site).
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  = schema.sql + tournament.sql + seed-auction-results.sql. Safe to re-run.
-- =====================================================================

-- =====================================================================
--  Intra Navy Season X — Supabase schema
--  Run this whole file once in Supabase Dashboard → SQL Editor → New query.
--  It is idempotent: safe to re-run (it will not wipe existing data).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.teams (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique,
  short_code   text not null,
  color        text not null,
  sort_order   int  not null default 0,
  purse        integer not null default 100000 check (purse >= 0),
  budget_spent integer not null default 0 check (budget_spent >= 0),
  budget_remaining integer generated always as (purse - budget_spent) stored,
  created_at   timestamptz not null default now(),
  constraint teams_budget_ok check (budget_spent <= purse)
);

create table if not exists public.players (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(trim(name)) > 0),
  base_price     integer not null check (base_price >= 0),
  position       text not null default '',
  preferred_foot text not null default '',
  age            integer check (age is null or (age > 0 and age < 100)),
  category       text not null default '',
  photo_url      text,
  status         text not null default 'available'
                 check (status in ('available','drawn','sold','unsold')),
  round_drawn    integer,
  sold_price     integer check (sold_price is null or sold_price >= 0),
  team_id        uuid references public.teams(id) on delete set null,
  sold_at        timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists players_status_idx on public.players(status);
create index if not exists players_team_idx   on public.players(team_id);

-- Single-row table holding live auction state.
create table if not exists public.auction_state (
  id                int primary key default 1 check (id = 1),
  current_player_id uuid references public.players(id) on delete set null,
  current_bid       integer,
  current_round     integer not null default 1,
  is_complete       boolean not null default false,
  default_purse     integer not null default 100000,
  updated_at        timestamptz not null default now()
);

-- Squad rules (added in v1.1; ALTERs keep re-runs safe on existing projects).
-- Every team must finish with min_squad..max_squad players; every sale is >= min_bid.
alter table public.auction_state add column if not exists min_squad integer not null default 12;
alter table public.auction_state add column if not exists max_squad integer not null default 14;
alter table public.auction_state add column if not exists min_bid   integer not null default 500;

create table if not exists public.activity_logs (
  id          bigint generated always as identity primary key,
  type        text not null,          -- DRAWN, SOLD, UNSOLD, RETURNED, ROUND_STARTED, SALE_UNDONE, ...
  message     text not null,
  player_id   uuid references public.players(id) on delete set null,
  player_name text,
  team_id     uuid references public.teams(id) on delete set null,
  team_name   text,
  price       integer,
  round       integer,
  undone      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists activity_created_idx on public.activity_logs(created_at desc);

-- ---------------------------------------------------------------------
-- Seed: 5 teams + state row
-- ---------------------------------------------------------------------
insert into public.teams (name, short_code, color, sort_order, purse) values
  ('Tiger Sharks',  'TS', '#050505', 1, 100000),
  ('Sea Wolves',    'SW', '#16A34A', 2, 100000),
  ('Thunder Fleet', 'TF', '#F8FAFC', 3, 100000),
  ('Royal Armada',  'RA', '#2563EB', 4, 100000),
  ('Sea Raptors',   'SR', '#DC2626', 5, 100000)
on conflict (name) do nothing;

-- Official team colours (v1.2). The app also applies these by team name, so this only keeps
-- the database (and anything reading it directly) consistent. Safe to re-run.
update public.teams set color = v.color
  from (values ('Tiger Sharks', '#050505'), ('Sea Wolves', '#16A34A'), ('Sea Raptors', '#DC2626'),
               ('Royal Armada', '#2563EB'), ('Thunder Fleet', '#F8FAFC')) as v(name, color)
 where teams.name = v.name and teams.color is distinct from v.color;

insert into public.auction_state (id) values (1) on conflict (id) do nothing;

-- Full row images in realtime UPDATE payloads.
alter table public.teams         replica identity full;
alter table public.players       replica identity full;
alter table public.auction_state replica identity full;
alter table public.activity_logs replica identity full;

-- ---------------------------------------------------------------------
-- Row Level Security: public read-only. Writes happen only through the
-- service role (server API routes), which bypasses RLS. No insert/update/
-- delete policies exist, so the anon key cannot write anything.
-- ---------------------------------------------------------------------
alter table public.teams         enable row level security;
alter table public.players       enable row level security;
alter table public.auction_state enable row level security;
alter table public.activity_logs enable row level security;

drop policy if exists "public read teams"    on public.teams;
drop policy if exists "public read players"  on public.players;
drop policy if exists "public read state"    on public.auction_state;
drop policy if exists "public read activity" on public.activity_logs;
create policy "public read teams"    on public.teams         for select to anon, authenticated using (true);
create policy "public read players"  on public.players       for select to anon, authenticated using (true);
create policy "public read state"    on public.auction_state for select to anon, authenticated using (true);
create policy "public read activity" on public.activity_logs for select to anon, authenticated using (true);

grant usage on schema public to anon, authenticated;
grant select on public.teams, public.players, public.auction_state, public.activity_logs
  to anon, authenticated;

-- The server (service role) needs full access; Supabase grants this by default,
-- but it is stated explicitly here so the schema does not depend on defaults.
grant usage on schema public to service_role;
grant all on public.teams, public.players, public.auction_state, public.activity_logs to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Defence in depth: strip write privileges from client roles entirely.
revoke insert, update, delete, truncate on public.teams, public.players,
  public.auction_state, public.activity_logs from anon, authenticated;

-- ---------------------------------------------------------------------
-- Realtime publication
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['teams','players','auction_state','activity_logs'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
-- Formats points with thousands separators for activity messages (13500 → 13,500).
create or replace function public.fmt_pts(v integer) returns text
language sql immutable as $$ select to_char(v, 'FM999,999,999,990') $$;

-- Maximum a team may bid right now: the purse left after reserving min_bid for every
-- compulsory slot still to fill (to reach min_squad) after this purchase.
-- 0 when the squad is full. p_exclude_player lets edit_sale ignore the sale being edited.
create or replace function public.team_max_bid(p_team_id uuid, p_exclude_player uuid default null)
returns integer language plpgsql stable security definer set search_path = public as $$
declare st public.auction_state; remaining int; squad int;
begin
  select * into st from auction_state where id = 1;
  select t.budget_remaining + coalesce((select sold_price from players
           where id = p_exclude_player and status = 'sold' and team_id = t.id), 0)
    into remaining from teams t where t.id = p_team_id;
  select count(*) into squad from players
   where team_id = p_team_id and status = 'sold' and id is distinct from p_exclude_player;
  if squad >= st.max_squad then return 0; end if;
  return greatest(0, remaining - st.min_bid * greatest(0, st.min_squad - (squad + 1)));
end $$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

drop trigger if exists players_touch on public.players;
create trigger players_touch before update on public.players
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Atomic auction operations (SECURITY DEFINER, executable by service_role only)
-- ---------------------------------------------------------------------

-- Draw a uniformly random player from the active pool. The draw happens
-- here, at the moment of the request: no order exists beforehand.
-- gen_random_uuid() is backed by the server's cryptographic RNG.
create or replace function public.draw_next_player()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  st public.auction_state;
  n_available int;
  n_unsold int;
  picked public.players;
begin
  select * into st from auction_state where id = 1 for update;
  if st.current_player_id is not null then
    raise exception 'A player is already on stage. Resolve them first.';
  end if;

  select count(*) into n_available from players where status = 'available';
  if n_available = 0 then
    select count(*) into n_unsold from players where status = 'unsold';
    if n_unsold = 0 then
      update auction_state set is_complete = true, updated_at = now() where id = 1;
      return jsonb_build_object('result', 'complete');
    end if;
    -- Start the next re-draw round with every unsold player.
    st.current_round := st.current_round + 1;
    update players set status = 'available' where status = 'unsold';
    update auction_state set current_round = st.current_round, updated_at = now() where id = 1;
    insert into activity_logs (type, message, round)
      values ('ROUND_STARTED',
              format('Round %s — Unsold Re-Draw started (%s players)', st.current_round, n_unsold),
              st.current_round);
  end if;

  select * into picked from players where status = 'available'
    order by gen_random_uuid() limit 1 for update;

  update players set status = 'drawn', round_drawn = st.current_round where id = picked.id;
  update auction_state
     set current_player_id = picked.id, current_bid = picked.base_price,
         is_complete = false, updated_at = now()
   where id = 1;
  insert into activity_logs (type, message, player_id, player_name, price, round)
    values ('DRAWN', format('%s drawn (base %s)', picked.name, fmt_pts(picked.base_price)),
            picked.id, picked.name, picked.base_price, st.current_round);

  return jsonb_build_object('result', 'drawn', 'player_id', picked.id, 'round', st.current_round);
end $$;

create or replace function public.set_current_bid(p_bid integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_bid is null or p_bid < 0 then raise exception 'Invalid bid'; end if;
  update auction_state set current_bid = p_bid, updated_at = now()
   where id = 1 and current_player_id is not null;
end $$;

create or replace function public.sell_player(p_player_id uuid, p_team_id uuid, p_price integer)
returns void language plpgsql security definer set search_path = public as $$
declare st public.auction_state; pl public.players; tm public.teams; max_bid int;
begin
  select * into st from auction_state where id = 1 for update;
  if st.current_player_id is distinct from p_player_id then
    raise exception 'That player is not on stage.';
  end if;
  select * into pl from players where id = p_player_id for update;
  if pl.status <> 'drawn' then raise exception 'Player is not in drawn state.'; end if;
  select * into tm from teams where id = p_team_id for update;
  if not found then raise exception 'Team not found.'; end if;
  if p_price is null or p_price < st.min_bid then
    raise exception 'Price must be at least the minimum bid of %.', fmt_pts(st.min_bid);
  end if;
  max_bid := team_max_bid(tm.id);
  if max_bid = 0 and (select count(*) from players where team_id = tm.id and status = 'sold') >= st.max_squad then
    raise exception '% already has the maximum of % players.', tm.name, st.max_squad;
  end if;
  if p_price > max_bid then
    raise exception '% can bid at most % (must keep % per remaining compulsory slot).',
      tm.name, fmt_pts(max_bid), fmt_pts(st.min_bid);
  end if;

  update teams set budget_spent = budget_spent + p_price where id = tm.id;
  update players set status = 'sold', sold_price = p_price, team_id = tm.id, sold_at = now()
   where id = pl.id;
  update auction_state set current_player_id = null, current_bid = null, updated_at = now() where id = 1;
  insert into activity_logs (type, message, player_id, player_name, team_id, team_name, price, round)
    values ('SOLD', format('%s sold to %s for %s', pl.name, tm.name, fmt_pts(p_price)),
            pl.id, pl.name, tm.id, tm.name, p_price, pl.round_drawn);
end $$;

create or replace function public.mark_unsold(p_player_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare st public.auction_state; pl public.players;
begin
  select * into st from auction_state where id = 1 for update;
  if st.current_player_id is distinct from p_player_id then
    raise exception 'That player is not on stage.';
  end if;
  select * into pl from players where id = p_player_id for update;
  update players set status = 'unsold' where id = pl.id;
  update auction_state set current_player_id = null, current_bid = null, updated_at = now() where id = 1;
  insert into activity_logs (type, message, player_id, player_name, price, round)
    values ('UNSOLD', format('%s went unsold', pl.name), pl.id, pl.name, pl.base_price, pl.round_drawn);
end $$;

create or replace function public.return_to_pool(p_player_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare st public.auction_state; pl public.players;
begin
  select * into st from auction_state where id = 1 for update;
  if st.current_player_id is distinct from p_player_id then
    raise exception 'That player is not on stage.';
  end if;
  select * into pl from players where id = p_player_id for update;
  update players set status = 'available', round_drawn = null where id = pl.id;
  update auction_state set current_player_id = null, current_bid = null, updated_at = now() where id = 1;
  insert into activity_logs (type, message, player_id, player_name, round)
    values ('RETURNED', format('%s returned to the pool', pl.name), pl.id, pl.name, st.current_round);
end $$;

-- Undo the most recent SOLD / UNSOLD result: refund the purse and put the
-- player back on stage so the auctioneer can record the correct outcome.
create or replace function public.undo_last_result()
returns jsonb language plpgsql security definer set search_path = public as $$
declare st public.auction_state; lg public.activity_logs; pl public.players;
begin
  select * into st from auction_state where id = 1 for update;
  if st.current_player_id is not null then
    raise exception 'Clear the stage (return the current player to the pool) before undoing.';
  end if;
  select * into lg from activity_logs
   where type in ('SOLD','UNSOLD') and undone = false
   order by id desc limit 1 for update;
  if not found then raise exception 'Nothing to undo.'; end if;

  select * into pl from players where id = lg.player_id for update;
  if not found then raise exception 'The player for that action no longer exists.'; end if;

  if lg.type = 'SOLD' then
    if pl.status <> 'sold' then raise exception 'Player has changed since that sale; edit it instead.'; end if;
    update teams set budget_spent = budget_spent - pl.sold_price where id = pl.team_id;
  else
    if pl.status <> 'unsold' then raise exception 'Player has already been re-drawn; cannot undo.'; end if;
  end if;

  update players set status = 'drawn', sold_price = null, team_id = null, sold_at = null where id = pl.id;
  update auction_state set current_player_id = pl.id, current_bid = coalesce(lg.price, pl.base_price),
         is_complete = false, updated_at = now() where id = 1;
  update activity_logs set undone = true where id = lg.id;
  insert into activity_logs (type, message, player_id, player_name, team_id, team_name, price, round)
    values (case when lg.type = 'SOLD' then 'SALE_UNDONE' else 'UNSOLD_UNDONE' end,
            case when lg.type = 'SOLD'
                 then format('Sale undone: %s (%s refunded to %s) — back on stage', pl.name, fmt_pts(lg.price), lg.team_name)
                 else format('Unsold undone: %s back on stage', pl.name) end,
            pl.id, pl.name, lg.team_id, lg.team_name, lg.price, pl.round_drawn);
  return jsonb_build_object('player_id', pl.id, 'type', lg.type);
end $$;

-- Change the team and/or price of a completed sale with purse recalculation.
create or replace function public.edit_sale(p_player_id uuid, p_team_id uuid, p_price integer)
returns void language plpgsql security definer set search_path = public as $$
declare st public.auction_state; pl public.players; old_tm public.teams; new_tm public.teams; available int;
begin
  select * into st from auction_state where id = 1 for update;
  select * into pl from players where id = p_player_id for update;
  if not found or pl.status <> 'sold' then raise exception 'Player is not sold.'; end if;
  if p_price is null or p_price < st.min_bid then
    raise exception 'Price must be at least the minimum bid of %.', fmt_pts(st.min_bid);
  end if;
  select * into old_tm from teams where id = pl.team_id for update;
  select * into new_tm from teams where id = p_team_id for update;
  if new_tm.id is null then raise exception 'Team not found.'; end if;

  -- Max bid for the target team as if this sale had not happened.
  available := team_max_bid(new_tm.id, pl.id);
  if (select count(*) from players where team_id = new_tm.id and status = 'sold' and id <> pl.id) >= st.max_squad then
    raise exception '% already has the maximum of % players.', new_tm.name, st.max_squad;
  end if;
  if p_price > available then
    raise exception '% can bid at most % for this player (must keep % per remaining compulsory slot).',
      new_tm.name, fmt_pts(available), fmt_pts(st.min_bid);
  end if;

  if old_tm.id is not null then
    update teams set budget_spent = budget_spent - pl.sold_price where id = old_tm.id;
  end if;
  update teams set budget_spent = budget_spent + p_price where id = new_tm.id;
  update players set team_id = new_tm.id, sold_price = p_price where id = pl.id;
  update activity_logs set price = p_price, team_id = new_tm.id, team_name = new_tm.name
   where id = (select id from activity_logs where type = 'SOLD' and player_id = pl.id and undone = false
               order by id desc limit 1);
  insert into activity_logs (type, message, player_id, player_name, team_id, team_name, price, round)
    values ('SALE_EDITED',
            format('Sale edited: %s → %s for %s (was %s, %s)', pl.name, new_tm.name, fmt_pts(p_price),
                   coalesce(old_tm.name, '—'), fmt_pts(pl.sold_price)),
            pl.id, pl.name, new_tm.id, new_tm.name, p_price, pl.round_drawn);
end $$;

-- Cancel a completed sale: refund and send the player to 'unsold' or 'available'.
create or replace function public.cancel_sale(p_player_id uuid, p_target text)
returns void language plpgsql security definer set search_path = public as $$
declare pl public.players; tm_name text;
begin
  if p_target not in ('unsold','available') then raise exception 'Invalid target status.'; end if;
  perform 1 from auction_state where id = 1 for update;
  select * into pl from players where id = p_player_id for update;
  if not found or pl.status <> 'sold' then raise exception 'Player is not sold.'; end if;
  select name into tm_name from teams where id = pl.team_id;
  update teams set budget_spent = budget_spent - pl.sold_price where id = pl.team_id;
  update players set status = p_target, sold_price = null, team_id = null, sold_at = null,
         round_drawn = case when p_target = 'available' then null else round_drawn end
   where id = pl.id;
  update activity_logs set undone = true
   where type = 'SOLD' and player_id = pl.id and undone = false;
  update auction_state set is_complete = false where id = 1;
  insert into activity_logs (type, message, player_id, player_name, team_name, price, round)
    values ('SALE_UNDONE',
            format('Sale cancelled: %s (%s refunded to %s), moved to %s', pl.name, fmt_pts(pl.sold_price), tm_name, p_target),
            pl.id, pl.name, tm_name, pl.sold_price, pl.round_drawn);
end $$;

-- Reset. p_clear_players = true deletes every player as well.
create or replace function public.reset_auction(p_clear_players boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform 1 from auction_state where id = 1 for update;
  update auction_state set current_player_id = null, current_bid = null, current_round = 1,
         is_complete = false, updated_at = now() where id = 1;
  update teams set budget_spent = 0 where true;
  if p_clear_players then
    delete from players where true;
  else
    update players set status = 'available', round_drawn = null, sold_price = null,
           team_id = null, sold_at = null where true;
  end if;
  delete from activity_logs where true;
  insert into activity_logs (type, message)
    values ('RESET', case when p_clear_players then 'Auction reset — all players cleared'
                          else 'Auction reset — all bids and sales cleared' end);
end $$;

-- Bulk import (rows: [{name, base_price, position, preferred_foot, age, category}])
create or replace function public.import_players(p_rows jsonb, p_replace boolean)
returns integer language plpgsql security definer set search_path = public as $$
declare inserted int;
begin
  perform 1 from auction_state where id = 1 for update;
  if p_replace then
    delete from players where status = 'available';
  end if;
  insert into players (name, base_price, position, preferred_foot, age, category)
  select trim(r->>'name'), (r->>'base_price')::int, coalesce(r->>'position',''),
         coalesce(r->>'preferred_foot',''), nullif(r->>'age','')::int, coalesce(r->>'category','')
    from jsonb_array_elements(p_rows) r;
  get diagnostics inserted = row_count;
  update auction_state set is_complete = false where id = 1 and inserted > 0;
  insert into activity_logs (type, message)
    values ('IMPORT', format('%s players imported%s', inserted,
            case when p_replace then ' (replaced undrawn pool)' else '' end));
  return inserted;
end $$;

-- Lock down: only the service role (server) may call the write functions.
do $$
declare f text;
begin
  foreach f in array array[
    'draw_next_player()', 'set_current_bid(integer)', 'team_max_bid(uuid,uuid)', 'sell_player(uuid,uuid,integer)',
    'mark_unsold(uuid)', 'return_to_pool(uuid)', 'undo_last_result()',
    'edit_sale(uuid,uuid,integer)', 'cancel_sale(uuid,text)', 'reset_auction(boolean)',
    'import_players(jsonb,boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Storage bucket for player photos: public read, service-role write only.
-- (No insert/update/delete policies for anon/authenticated → only the
-- server, using the service role key, can upload or delete.)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('player-photos', 'player-photos', true, 2097152,
        array['image/webp','image/jpeg','image/png'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "public read player photos" on storage.objects;
create policy "public read player photos" on storage.objects
  for select to anon, authenticated using (bucket_id = 'player-photos');

-- =====================================================================
--  Intra Navy Season X — Match Centre add-on (fixtures, live scores, subs)
--  Run this whole file once in Supabase Dashboard → SQL Editor → New query,
--  AFTER supabase/schema.sql. It only ADDS two tables; it never touches the
--  auction tables or data. Idempotent: safe to re-run.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Matches: one row per fixture. The live clock is stored as
--   clock_base_sec   = match seconds accumulated before the current run
--   clock_started_at = server time the clock was last started (null when paused)
-- so every device computes the same running time locally, with no polling.
-- ---------------------------------------------------------------------
create table if not exists public.matches (
  id                uuid primary key default gen_random_uuid(),
  match_no          integer not null default 0,
  stage             text not null default 'Group',          -- Group | Semi-final | 3rd Place | Final | Friendly
  round_label       text not null default '',               -- e.g. "Matchday 1"
  home_team_id      uuid references public.teams(id) on delete set null,
  away_team_id      uuid references public.teams(id) on delete set null,
  home_label        text not null default '',               -- placeholder while a team is TBD (e.g. "Group 1st")
  away_label        text not null default '',
  kickoff_at        timestamptz,
  venue             text not null default '',
  status            text not null default 'scheduled'
                    check (status in ('scheduled','live','break','finished','postponed')),
  period            integer not null default 0 check (period between 0 and 5),  -- 0 not started · 1/2 halves · 3/4 extra time · 5 penalties
  half_minutes      integer not null default 20 check (half_minutes between 1 and 60),
  et_minutes        integer not null default 5  check (et_minutes between 1 and 30),
  clock_running     boolean not null default false,
  clock_started_at  timestamptz,
  clock_base_sec    integer not null default 0 check (clock_base_sec >= 0),
  added_minutes     integer not null default 0 check (added_minutes between 0 and 30),
  home_score        integer not null default 0 check (home_score >= 0),
  away_score        integer not null default 0 check (away_score >= 0),
  home_pens         integer check (home_pens is null or home_pens >= 0),
  away_pens         integer check (away_pens is null or away_pens >= 0),
  players_on_field  integer not null default 7 check (players_on_field between 3 and 11),
  max_subs          integer check (max_subs is null or max_subs >= 0),   -- null = rolling / unlimited
  home_lineup       uuid[] not null default '{}',            -- players currently on the pitch
  away_lineup       uuid[] not null default '{}',
  notes             text not null default '',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists matches_kickoff_idx on public.matches(kickoff_at);

create table if not exists public.match_events (
  id                  bigint generated always as identity primary key,
  match_id            uuid not null references public.matches(id) on delete cascade,
  type                text not null
                      check (type in ('GOAL','PENALTY_GOAL','OWN_GOAL','YELLOW','RED','SUB',
                                      'KICKOFF','PERIOD_END','PERIOD_START','FULL_TIME','NOTE','PENALTIES')),
  team_id             uuid references public.teams(id) on delete set null,  -- for goals: the team the goal counts for
  period              integer not null default 0,
  minute              integer,                       -- absolute match minute (1-based)
  second              integer,                       -- absolute match second (for ordering)
  player_id           uuid references public.players(id) on delete set null,   -- scorer / booked player / player ON
  player_name         text,
  related_player_id   uuid references public.players(id) on delete set null,   -- assist / player OFF
  related_player_name text,
  note                text not null default '',
  created_at          timestamptz not null default now()
);
create index if not exists match_events_match_idx on public.match_events(match_id, id);

create or replace function public.matches_touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists matches_touch on public.matches;
create trigger matches_touch before update on public.matches
  for each row execute function public.matches_touch_updated_at();

alter table public.matches      replica identity full;
alter table public.match_events replica identity full;

-- ---------------------------------------------------------------------
-- Public read-only (same model as the auction tables). Writes happen only
-- through /api/tournament with the service role after the admin login check.
-- ---------------------------------------------------------------------
alter table public.matches      enable row level security;
alter table public.match_events enable row level security;

drop policy if exists "public read matches"      on public.matches;
drop policy if exists "public read match events" on public.match_events;
create policy "public read matches"      on public.matches      for select to anon, authenticated using (true);
create policy "public read match events" on public.match_events for select to anon, authenticated using (true);

grant select on public.matches, public.match_events to anon, authenticated;
grant all    on public.matches, public.match_events to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke insert, update, delete, truncate on public.matches, public.match_events from anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['matches','match_events'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- =====================================================================
--  Intra Navy Season X — load the auction results (teams + 64 sold players)
--  Generated from the auction results export (18 Dec 2026, 7:14 PM).
--  Run AFTER supabase/schema.sql and supabase/tournament.sql.
--  Only loads players when the players table is empty, so it is safe to re-run.
-- =====================================================================
do $$
begin
  if exists (select 1 from public.players) then
    raise notice 'players table already has rows: seed skipped';
    return;
  end if;

  insert into public.players (name, team_id, sold_price, base_price, position, category, preferred_foot, age, round_drawn, sold_at, status)
  select v.name, t.id, v.sold, v.base, v.pos, v.cat, v.foot, v.age, v.rnd, v.at::timestamptz, 'sold'
  from (values
  ('Zuhaer Ar Rafi', 'Royal Armada', 45000, 5000, 'LWB', 'S', 'Both', 18, 1, '2026-12-18 17:24:33+06'),
  ('Ahnaf Hossain Rushad', 'Thunder Fleet', 35000, 5000, 'LM/CM/CB/LB', 'S', 'Right', 17, 1, '2026-12-18 16:29:17+06'),
  ('Md Abdullah Alamin', 'Sea Raptors', 35000, 5000, 'LB', 'S', 'Right', 18, 1, '2026-12-18 17:12:44+06'),
  ('Ahnaf Abrar Nuhin', 'Sea Wolves', 30000, 2000, 'CF', 'A', 'Right', 18, 1, '2026-12-18 17:49:01+06'),
  ('Mohaiminul Islam Rafsan', 'Tiger Sharks', 30000, 5000, 'ST/LB/RB', 'S', 'Right', 20, 1, '2026-12-18 16:48:59+06'),
  ('Areez Ferdous Orbi', 'Thunder Fleet', 20000, 2000, 'CM', 'A', 'Right', 19, 1, '2026-12-18 16:37:08+06'),
  ('Farhan Kamal', 'Thunder Fleet', 20000, 5000, 'LM/CM/RM', 'S', 'Right', 25, 1, '2026-12-18 16:44:06+06'),
  ('Muiz Kabir', 'Sea Raptors', 18000, 2000, 'LB/RB', 'A', 'Right', 17, 1, '2026-12-18 18:04:37+06'),
  ('Faiaz Ehtasham Quraishi Prottoy', 'Sea Wolves', 14000, 2000, 'RB/CB', 'A', 'Left', 20, 1, '2026-12-18 17:27:26+06'),
  ('Sahran Daian mahmud', 'Sea Raptors', 14000, 2000, 'LM/RM', 'A', 'Right', 21, 1, '2026-12-18 16:45:44+06'),
  ('Nafis Mohammad Shams', 'Tiger Sharks', 12000, 2000, 'ST/LW/CM', 'A', 'Right', 16, 1, '2026-12-18 16:21:56+06'),
  ('Mushawwir Shafiq', 'Tiger Sharks', 10000, 1000, 'LB/RB', 'B', 'Right', 17, 1, '2026-12-18 18:05:27+06'),
  ('Neyamun Nasir siddique', 'Royal Armada', 10000, 2000, 'LB/LW', 'A', 'Right', 15, 1, '2026-12-18 17:43:00+06'),
  ('Rafeed Elahee', 'Tiger Sharks', 10000, 2000, 'GK', 'A', 'Right', 27, 1, '2026-12-18 16:53:09+06'),
  ('Shadman Ul Karim', 'Sea Wolves', 10000, 2000, 'CM', 'A', 'Right', 32, 1, '2026-12-18 17:28:27+06'),
  ('Shoyaib Islam Samin', 'Tiger Sharks', 10000, 2000, 'CAM', 'A', 'Right', 22, 1, '2026-12-18 17:42:00+06'),
  ('Diddy Tahmeed Ferdous Khan', 'Sea Wolves', 9000, 2000, 'LM/RM', 'A', 'Right', 28, 1, '2026-12-18 17:59:10+06'),
  ('Lionel Nazari Raad', 'Royal Armada', 9000, 2000, 'ST', 'A', 'Left', 24, 1, '2026-12-18 17:02:17+06'),
  ('Mahtab Hossain Fahim', 'Thunder Fleet', 9000, 2000, 'GK', 'A', 'Right', 16, 1, '2026-12-18 16:46:38+06'),
  ('Diprjit Saha Pritam', 'Sea Wolves', 8000, 1000, 'CB', 'B', 'Right', 16, 1, '2026-12-18 17:52:28+06'),
  ('Fahim Faysal Anonno', 'Sea Wolves', 8000, 1000, 'CM/LM', 'B', 'Right', 20, 1, '2026-12-18 17:05:33+06'),
  ('Jayeem Bhuiyan', 'Sea Raptors', 8000, 1000, 'CM', 'B', 'Right', 20, 1, '2026-12-18 17:55:55+06'),
  ('Mashrur Rafid Zaman Nadvee', 'Royal Armada', 8000, 2000, 'GK', 'A', 'Right', 21, 1, '2026-12-18 17:49:59+06'),
  ('Sheikh Abiaz Evan Ahmed', 'Sea Raptors', 8000, 2000, 'LB/RB', 'A', 'Left', 21, 1, '2026-12-18 17:00:49+06'),
  ('Yamin Chowdhury', 'Tiger Sharks', 8000, 2000, 'ST', 'A', 'Right', 24, 2, '2026-12-18 18:16:18+06'),
  ('Tahmid Ahmed', 'Tiger Sharks', 7000, 1000, 'LB', 'B', 'Right', 17, 1, '2026-12-18 16:27:12+06'),
  ('Tahseen Araf Avik', 'Sea Raptors', 7000, 2000, 'GK', 'A', 'Right', 23, 1, '2026-12-18 16:24:26+06'),
  ('Jumeir Tehjeeb', 'Royal Armada', 6000, 1000, 'LB/RB', 'B', 'Right', 19, 1, '2026-12-18 17:40:59+06'),
  ('Mashrur Ashraf', 'Thunder Fleet', 6000, 2000, 'RM/CM/LM', 'A', 'Right', 16, 1, '2026-12-18 16:34:07+06'),
  ('Mohammad Jubayeed Hasan Rushad', 'Tiger Sharks', 6000, 1000, 'CDM', 'B', 'Left', 22, 1, '2026-12-18 17:07:12+06'),
  ('Monjurul Kabir Shafin', 'Sea Wolves', 6000, 500, 'LM', 'C', 'Right', 16, 3, '2026-12-18 18:32:05+06'),
  ('Mubashshir Tahmid', 'Thunder Fleet', 6000, 2000, 'LM/ST', 'A', 'Right', 27, 1, '2026-12-18 17:15:42+06'),
  ('Munem Tajwar Probhat', 'Royal Armada', 6000, 1000, 'LB/RB/LM/RM', 'B', 'Right', 30, 1, '2026-12-18 16:56:22+06'),
  ('Ahmad Aydin', 'Sea Raptors', 5000, 2000, 'LWS', 'A', 'Right', 20, 1, '2026-12-18 16:51:09+06'),
  ('Ahmed Ayaan', 'Royal Armada', 5000, 1000, 'CM', 'B', 'Left', 18, 1, '2026-12-18 17:31:09+06'),
  ('Farhan Bin Rashid Rafan', 'Sea Wolves', 5000, 2000, 'GK', 'A', 'Right', 18, 1, '2026-12-18 17:09:04+06'),
  ('Muktadir Shafiq', 'Sea Wolves', 5000, 1000, 'CM', 'B', 'Right', 19, 1, '2026-12-18 16:59:42+06'),
  ('Zafir Bin Alamgir', 'Royal Armada', 4500, 2000, 'GK', 'A', 'Right', 32, 1, '2026-12-18 18:00:45+06'),
  ('Hasin Muhtadi', 'Tiger Sharks', 3500, 2000, 'GK', 'A', 'Right', 21, 1, '2026-12-18 17:30:12+06'),
  ('Farhan Bin Zahid Raaid', 'Royal Armada', 3000, 1000, 'LB/LM/LW', 'B', 'Right', 18, 1, '2026-12-18 17:47:27+06'),
  ('Zaber Al Hoque', 'Tiger Sharks', 2500, 1000, 'CB/RB', 'B', 'Right', 20, 1, '2026-12-18 17:45:57+06'),
  ('Ahmad Abrar', 'Sea Wolves', 1200, 500, 'GK', 'C', 'Right', 19, 3, '2026-12-18 18:28:45+06'),
  ('Tahsin Jawad', 'Thunder Fleet', 1200, 500, 'ST/AM', 'C', 'Right', 18, 1, '2026-12-18 17:13:51+06'),
  ('Aqeel Affan', 'Royal Armada', 1000, 500, 'GK', 'C', 'Right', 17, 3, '2026-12-18 18:29:17+06'),
  ('Arham Zaheen Mustafa', 'Sea Raptors', 1000, 1000, 'ST', 'B', 'Right', 26, 1, '2026-12-18 16:22:44+06'),
  ('Arman Shahed', 'Sea Raptors', 1000, 1000, 'CM/CDM', 'B', 'Both', 18, 2, '2026-12-18 18:14:52+06'),
  ('Mahir Daiyan', 'Sea Raptors', 1000, 1000, 'ST', 'B', 'Right', 24, 1, '2026-12-18 17:51:11+06'),
  ('Nahian Azmain', 'Sea Wolves', 1000, 1000, 'ST/CM/RM', 'B', 'Right', 30, 3, '2026-12-18 18:28:21+06'),
  ('Rafee Syed', 'Sea Wolves', 1000, 500, 'LB', 'C', 'Right', 35, 3, '2026-12-18 18:27:48+06'),
  ('Ziyan Abdullah', 'Sea Wolves', 1000, 1000, 'GK', 'B', 'Left', 16, 2, '2026-12-18 18:19:40+06'),
  ('Alham Haque', 'Royal Armada', 900, 500, 'RM', 'C', 'Right', 18, 1, '2026-12-18 16:35:07+06'),
  ('Zinedine Hasnat Sabik', 'Thunder Fleet', 800, 1000, 'ST', 'B', 'Right', 25, 4, '2026-12-18 18:46:12+06'),
  ('Arabi as Sami Ruhan', 'Sea Raptors', 600, 500, 'LB/RB', 'C', 'Right', 13, 1, '2026-12-18 17:38:27+06'),
  ('Ahnaf Nahian', 'Tiger Sharks', 500, 500, 'DM', 'C', 'Right', 16, 2, '2026-12-18 18:20:31+06'),
  ('Farhan Tanvir Alam', 'Sea Raptors', 500, 1000, 'GK', 'B', 'Right', 21, 2, '2026-12-18 18:12:23+06'),
  ('Monmoy Ahmed', 'Sea Raptors', 500, 500, 'LB', 'C', 'Right', 32, 1, '2026-12-18 16:32:12+06'),
  ('Muhtasim Hasan Aumi', 'Tiger Sharks', 500, 500, 'RB/RW', 'C', 'Left', 20, 2, '2026-12-18 18:24:25+06'),
  ('Priom Raad', 'Sea Wolves', 500, 500, 'CB', 'C', 'Left', 15, 1, '2026-12-18 17:02:59+06'),
  ('Ramin Muntakim', 'Royal Armada', 500, 500, 'RB/CB/LB', 'C', 'Right', 13, 3, '2026-12-18 18:27:25+06'),
  ('Ramin Zakaria', 'Royal Armada', 500, 500, 'AM/DM', 'C', 'Right', 17, 2, '2026-12-18 18:23:57+06'),
  ('Rezwan Bin Zahid', 'Thunder Fleet', 500, 500, 'LB/CB', 'C', 'Right', 21, 4, '2026-12-18 18:46:28+06'),
  ('Saran Yasar Rad', 'Thunder Fleet', 500, 500, 'LWB/CM', 'C', 'Right', 19, 1, '2026-12-18 17:39:12+06'),
  ('Shahir Shahed', 'Royal Armada', 500, 500, 'CF', 'C', 'Right', 22, 1, '2026-12-18 16:57:15+06'),
  ('Yeamun Abdullah', 'Thunder Fleet', 500, 500, 'LB', 'C', 'Right', 13, 1, '2026-12-18 17:56:22+06')
  ) as v(name, team, sold, base, pos, cat, foot, age, rnd, at)
  join public.teams t on t.name = v.team;

  update public.teams t
     set budget_spent = coalesce((select sum(p.sold_price) from public.players p where p.team_id = t.id and p.status = 'sold'), 0);

  update public.auction_state set current_round = 4, is_complete = true, current_player_id = null, current_bid = null where id = 1;

  insert into public.activity_logs (type, message) values ('IMPORTED', 'Auction results imported (64 players)');
end $$;

-- Check: should list 5 teams with 12/14/11/14/13 players
select t.name, count(p.id) as players, t.budget_spent
from public.teams t left join public.players p on p.team_id = t.id
group by t.name, t.sort_order, t.budget_spent order by t.sort_order;

-- =====================================================================
--  Match Centre update 2 — jersey numbers, captains, tie-breakers, undo history
--  Run once in Supabase → SQL Editor → New query → Run. Safe to re-run.
--  Changes nothing that exists: only adds columns/tables and fills empty jersey numbers.
-- =====================================================================

-- Jersey numbers (shown everywhere a player appears) and team captains
alter table public.players add column if not exists jersey_no integer
  check (jersey_no is null or (jersey_no >= 0 and jersey_no <= 999));
alter table public.teams add column if not exists captain_id uuid references public.players(id) on delete set null;

-- Final tie-breaker: order decided by a penalty shoot-out (1 = wins the tie)
alter table public.teams add column if not exists tiebreak_rank integer
  check (tiebreak_rank is null or tiebreak_rank > 0);

-- Undo history: a snapshot of a match (row + its events) before every change made in the control panel
create table if not exists public.match_undo (
  id         bigint generated always as identity primary key,
  match_id   uuid not null references public.matches(id) on delete cascade,
  label      text not null default '',
  match_row  jsonb not null,
  events     jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists match_undo_match_idx on public.match_undo(match_id, id desc);

-- Undo re-inserts events with their original ids
alter table public.match_events alter column id set generated by default;

alter table public.match_undo enable row level security;
drop policy if exists "public read match undo" on public.match_undo;
create policy "public read match undo" on public.match_undo for select to anon, authenticated using (true);
grant select on public.match_undo to anon, authenticated;
grant all on public.match_undo to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke insert, update, delete, truncate on public.match_undo from anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'match_undo') then
    alter publication supabase_realtime add table public.match_undo;
  end if;
end $$;

-- Jersey numbers from the merged jersey orders sheet (only fills players that have none yet)
update public.players p
   set jersey_no = v.no
  from (values
    ('Mohaiminul Islam Rafsan', 4),
    ('Nafis Mohammad Shams', 5),
    ('Mushawwir Shafiq', 3),
    ('Rafeed Elahee', 1),
    ('Shoyaib Islam Samin', 8),
    ('Yamin Chowdhury', 7),
    ('Tahmid Ahmed', 66),
    ('Mohammad Jubayeed Hasan Rushad', 6),
    ('Hasin Muhtadi', 13),
    ('Zaber Al Hoque', 2),
    ('Ahnaf Nahian', 33),
    ('Muhtasim Hasan Aumi', 11),
    ('Ahnaf Abrar Nuhin', 7),
    ('Faiaz Ehtasham Quraishi Prottoy', 4),
    ('Shadman Ul Karim', 21),
    ('Diddy Tahmeed Ferdous Khan', 10),
    ('Diprjit Saha Pritam', 5),
    ('Fahim Faysal Anonno', 17),
    ('Monjurul Kabir Shafin', 6),
    ('Farhan Bin Rashid Rafan', 1),
    ('Muktadir Shafiq', 11),
    ('Ahmad Abrar', 77),
    ('Nahian Azmain', 14),
    ('Rafee Syed', 19),
    ('Ziyan Abdullah', 2),
    ('Priom Raad', 13),
    ('Ahnaf Hossain Rushad', 11),
    ('Areez Ferdous Orbi', 8),
    ('Farhan Kamal', 30),
    ('Mahtab Hossain Fahim', 1),
    ('Mashrur Ashraf', 17),
    ('Mubashshir Tahmid', 9),
    ('Tahsin Jawad', 18),
    ('Zinedine Hasnat Sabik', 4),
    ('Rezwan Bin Zahid', 21),
    ('Saran Yasar Rad', 19),
    ('Yeamun Abdullah', 13),
    ('Zuhaer Ar Rafi', 11),
    ('Neyamun Nasir siddique', 5),
    ('Lionel Nazari Raad', 7),
    ('Mashrur Rafid Zaman Nadvee', 8),
    ('Jumeir Tehjeeb', 4),
    ('Munem Tajwar Probhat', 27),
    ('Ahmed Ayaan', 9),
    ('Zafir Bin Alamgir', 1),
    ('Farhan Bin Zahid Raaid', 24),
    ('Aqeel Affan', 99),
    ('Alham Haque', 12),
    ('Shahir Shahed', 23),
    ('Md Abdullah Alamin', 7),
    ('Muiz Kabir', 5),
    ('Sahran Daian mahmud', 4),
    ('Jayeem Bhuiyan', 6),
    ('Sheikh Abiaz Evan Ahmed', 19),
    ('Tahseen Araf Avik', 41),
    ('Ahmad Aydin', 11),
    ('Arham Zaheen Mustafa', 17),
    ('Arman Shahed', 8),
    ('Mahir Daiyan', 9),
    ('Arabi as Sami Ruhan', 18),
    ('Farhan Tanvir Alam', 1),
    ('Monmoy Ahmed', 14)
  ) as v(name, no)
 where p.name = v.name and p.jersey_no is null;

-- Check: players still without a number
select t.name as team, p.name as player
from public.players p join public.teams t on t.id = p.team_id
where p.status = 'sold' and p.jersey_no is null
order by t.sort_order, p.name;

-- =====================================================================
--  Match Centre update 3 — player nicknames (for full player editing)
--  Run once in Supabase → SQL Editor → New query → Run. Safe to re-run.
--  Adds a nickname field and pre-fills it from the jersey orders sheet (only where empty).
-- =====================================================================
alter table public.players add column if not exists nickname text not null default '';

update public.players p
   set nickname = v.nick
  from (values
    ('Mohaiminul Islam Rafsan', 'Rafsan'),
    ('Nafis Mohammad Shams', 'Nafis'),
    ('Mushawwir Shafiq', 'Mushawwir'),
    ('Rafeed Elahee', 'Rafeed'),
    ('Yamin Chowdhury', 'Yamin'),
    ('Tahmid Ahmed', 'Tahmid'),
    ('Mohammad Jubayeed Hasan Rushad', 'Rushad'),
    ('Hasin Muhtadi', 'Hasin'),
    ('Zaber Al Hoque', 'Zaber'),
    ('Ahnaf Nahian', 'Nahian'),
    ('Muhtasim Hasan Aumi', 'Aumi'),
    ('Ahnaf Abrar Nuhin', 'Nuhin'),
    ('Faiaz Ehtasham Quraishi Prottoy', 'Prottoy'),
    ('Shadman Ul Karim', 'Shadman'),
    ('Diddy Tahmeed Ferdous Khan', 'Tahmeed'),
    ('Diprjit Saha Pritam', 'Diprojit'),
    ('Fahim Faysal Anonno', 'Anonno'),
    ('Monjurul Kabir Shafin', 'Shafin'),
    ('Farhan Bin Rashid Rafan', 'Rafan'),
    ('Muktadir Shafiq', 'Muktadir'),
    ('Ahmad Abrar', 'Ahmad'),
    ('Nahian Azmain', 'Nahian'),
    ('Rafee Syed', 'Rafee'),
    ('Ziyan Abdullah', 'Ziyan'),
    ('Priom Raad', 'Raad'),
    ('Ahnaf Hossain Rushad', 'Rushad'),
    ('Areez Ferdous Orbi', 'Ariz'),
    ('Farhan Kamal', 'Farhan'),
    ('Mahtab Hossain Fahim', 'Fahim'),
    ('Mashrur Ashraf', 'Mashrur'),
    ('Mubashshir Tahmid', 'Mubashshir'),
    ('Tahsin Jawad', 'Tahsin'),
    ('Zinedine Hasnat Sabik', 'Sabik'),
    ('Rezwan Bin Zahid', 'Rezwan'),
    ('Saran Yasar Rad', 'Saran'),
    ('Yeamun Abdullah', 'Yeamun Abdullah'),
    ('Neyamun Nasir siddique', 'Neyamun'),
    ('Lionel Nazari Raad', 'Nazari'),
    ('Mashrur Rafid Zaman Nadvee', 'Nadvee'),
    ('Jumeir Tehjeeb', 'Jumeir'),
    ('Munem Tajwar Probhat', 'Provat'),
    ('Ahmed Ayaan', 'Ayaan'),
    ('Zafir Bin Alamgir', 'Zafir'),
    ('Farhan Bin Zahid Raaid', 'Raaid'),
    ('Aqeel Affan', 'Affan'),
    ('Alham Haque', 'Alham'),
    ('Shahir Shahed', 'Shahir'),
    ('Md Abdullah Alamin', 'Abdullah'),
    ('Muiz Kabir', 'Muizz'),
    ('Sahran Daian mahmud', 'Sahran'),
    ('Jayeem Bhuiyan', 'Jayeem'),
    ('Sheikh Abiaz Evan Ahmed', 'Abiyaz'),
    ('Tahseen Araf Avik', 'Avik'),
    ('Ahmad Aydin', 'Aydin'),
    ('Arham Zaheen Mustafa', 'Zaheen'),
    ('Arman Shahed', 'Arman'),
    ('Mahir Daiyan', 'Mahir'),
    ('Arabi as Sami Ruhan', 'Ruhan'),
    ('Farhan Tanvir Alam', 'Farhan'),
    ('Monmoy Ahmed', 'Monmoy'),
    ('Ramin Muntakim', 'Ramin'),
    ('Ramin Zakaria', 'Ramin'),
    ('Shoyaib Islam Samin', 'Samin'),
    ('Zuhaer Ar Rafi', 'Zuhaer')
  ) as v(name, nick)
 where p.name = v.name and p.nickname = '';

select count(*) filter (where nickname <> '') as with_nickname, count(*) as players from public.players;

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

-- =====================================================================
--  Match Centre update 5 — player stats, in-match penalties, penalty shoot-outs, player photos
--  Run once in Supabase → SQL Editor → New query → Run. Safe to re-run.
--  Adds columns/tables only; no score, event or result is changed.
-- =====================================================================

-- Starting line-ups (snapshot at kick-off, for minutes played) and goalkeepers (clean sheets, saves)
alter table public.matches add column if not exists home_start uuid[] not null default '{}';
alter table public.matches add column if not exists away_start uuid[] not null default '{}';
alter table public.matches add column if not exists home_keeper uuid references public.players(id) on delete set null;
alter table public.matches add column if not exists away_keeper uuid references public.players(id) on delete set null;
alter table public.matches add column if not exists home_start_keeper uuid references public.players(id) on delete set null;
alter table public.matches add column if not exists away_start_keeper uuid references public.players(id) on delete set null;
-- Team that takes the first kick of a penalty shoot-out
alter table public.matches add column if not exists shootout_first uuid references public.teams(id) on delete set null;

-- In-match penalties: who conceded it, plus missed / saved outcomes
alter table public.match_events add column if not exists conceded_by_id uuid references public.players(id) on delete set null;
alter table public.match_events add column if not exists conceded_by_name text;
alter table public.match_events drop constraint if exists match_events_type_check;
alter table public.match_events add constraint match_events_type_check
  check (type in ('GOAL','PENALTY_GOAL','OWN_GOAL','PENALTY_MISSED','PENALTY_SAVED','YELLOW','RED','SUB',
                  'KICKOFF','PERIOD_END','PERIOD_START','FULL_TIME','NOTE','PENALTIES'));

-- Penalty shoot-out, kick by kick (kept apart from match goals)
create table if not exists public.shootout_kicks (
  id          bigint generated by default as identity primary key,
  match_id    uuid not null references public.matches(id) on delete cascade,
  seq         integer not null,
  team_id     uuid references public.teams(id) on delete set null,
  taker_id    uuid references public.players(id) on delete set null,
  taker_name  text,
  keeper_id   uuid references public.players(id) on delete set null,
  keeper_name text,
  result      text not null check (result in ('SCORED','SAVED','MISSED')),
  created_at  timestamptz not null default now()
);
create index if not exists shootout_kicks_match_idx on public.shootout_kicks(match_id, seq);
alter table public.shootout_kicks replica identity full;
alter table public.shootout_kicks enable row level security;
drop policy if exists "public read shootout kicks" on public.shootout_kicks;
create policy "public read shootout kicks" on public.shootout_kicks for select to anon, authenticated using (true);
grant select on public.shootout_kicks to anon, authenticated;
grant all on public.shootout_kicks to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke insert, update, delete, truncate on public.shootout_kicks from anon, authenticated;
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shootout_kicks') then
    alter publication supabase_realtime add table public.shootout_kicks;
  end if;
end $$;

-- Undo also restores shoot-out kicks
alter table public.match_undo add column if not exists kicks jsonb not null default '[]'::jsonb;

-- Player photos (copied from the auction site into this website's /players folder)
update public.players p
   set photo_url = v.url
  from (values
    ('Ahmad Abrar', '/players/ahmad-abrar.webp'),
    ('Ahmad Aydin', '/players/ahmad-aydin.webp'),
    ('Ahmed Ayaan', '/players/ahmed-ayaan.webp'),
    ('Ahnaf Abrar Nuhin', '/players/ahnaf-abrar-nuhin.webp'),
    ('Ahnaf Hossain Rushad', '/players/ahnaf-hossain-rushad.webp'),
    ('Ahnaf Nahian', '/players/ahnaf-nahian.webp'),
    ('Alham Haque', '/players/alham-haque.webp'),
    ('Aqeel Affan', '/players/aqeel-affan.webp'),
    ('Arabi as Sami Ruhan', '/players/arabi-as-sami-ruhan.webp'),
    ('Areez Ferdous Orbi', '/players/areez-ferdous-orbi.webp'),
    ('Arham Zaheen Mustafa', '/players/arham-zaheen-mustafa.webp'),
    ('Arman Shahed', '/players/arman-shahed.webp'),
    ('Diddy Tahmeed Ferdous Khan', '/players/diddy-tahmeed-ferdous-khan.webp'),
    ('Diprjit Saha Pritam', '/players/diprjit-saha-pritam.webp'),
    ('Fahim Faysal Anonno', '/players/fahim-faysal-anonno.webp'),
    ('Faiaz Ehtasham Quraishi Prottoy', '/players/faiaz-ehtasham-quraishi-prottoy.webp'),
    ('Farhan Bin Rashid Rafan', '/players/farhan-bin-rashid-rafan.webp'),
    ('Farhan Bin Zahid Raaid', '/players/farhan-bin-zahid-raaid.webp'),
    ('Farhan Kamal', '/players/farhan-kamal.webp'),
    ('Farhan Tanvir Alam', '/players/farhan-tanvir-alam.webp'),
    ('Hasin Muhtadi', '/players/hasin-muhtadi.webp'),
    ('Jayeem Bhuiyan', '/players/jayeem-bhuiyan.webp'),
    ('Jumeir Tehjeeb', '/players/jumeir-tehjeeb.webp'),
    ('Lionel Nazari Raad', '/players/lionel-nazari-raad.webp'),
    ('Mahir Daiyan', '/players/mahir-daiyan.webp'),
    ('Mahtab Hossain Fahim', '/players/mahtab-hossain-fahim.webp'),
    ('Mashrur Ashraf', '/players/mashrur-ashraf.webp'),
    ('Mashrur Rafid Zaman Nadvee', '/players/mashrur-rafid-zaman-nadvee.webp'),
    ('Md Abdullah Alamin', '/players/md-abdullah-alamin.webp'),
    ('Mohaiminul Islam Rafsan', '/players/mohaiminul-islam-rafsan.webp'),
    ('Mohammad Jubayeed Hasan Rushad', '/players/mohammad-jubayeed-hasan-rushad.webp'),
    ('Monjurul Kabir Shafin', '/players/monjurul-kabir-shafin.webp'),
    ('Monmoy Ahmed', '/players/monmoy-ahmed.webp'),
    ('Mubashshir Tahmid', '/players/mubashshir-tahmid.webp'),
    ('Muhtasim Hasan Aumi', '/players/muhtasim-hasan-aumi.webp'),
    ('Muiz Kabir', '/players/muiz-kabir.webp'),
    ('Muktadir Shafiq', '/players/muktadir-shafiq.webp'),
    ('Munem Tajwar Probhat', '/players/munem-tajwar-probhat.webp'),
    ('Mushawwir Shafiq', '/players/mushawwir-shafiq.webp'),
    ('Nafis Mohammad Shams', '/players/nafis-mohammad-shams.webp'),
    ('Nahian Azmain', '/players/nahian-azmain.webp'),
    ('Neyamun Nasir siddique', '/players/neyamun-nasir-siddique.webp'),
    ('Priom Raad', '/players/priom-raad.webp'),
    ('Rafee Syed', '/players/rafee-syed.webp'),
    ('Rafeed Elahee', '/players/rafeed-elahee.webp'),
    ('Ramin Muntakim', '/players/ramin-muntakim.webp'),
    ('Ramin Zakaria', '/players/ramin-zakaria.webp'),
    ('Rezwan Bin Zahid', '/players/rezwan-bin-zahid.webp'),
    ('Sahran Daian mahmud', '/players/sahran-daian-mahmud.webp'),
    ('Saran Yasar Rad', '/players/saran-yasar-rad.webp'),
    ('Shadman Ul Karim', '/players/shadman-ul-karim.webp'),
    ('Shahir Shahed', '/players/shahir-shahed.webp'),
    ('Sheikh Abiaz Evan Ahmed', '/players/sheikh-abiaz-evan-ahmed.webp'),
    ('Shoyaib Islam Samin', '/players/shoyaib-islam-samin.webp'),
    ('Tahmid Ahmed', '/players/tahmid-ahmed.webp'),
    ('Tahseen Araf Avik', '/players/tahseen-araf-avik.webp'),
    ('Tahsin Jawad', '/players/tahsin-jawad.webp'),
    ('Yamin Chowdhury', '/players/yamin-chowdhury.webp'),
    ('Yeamun Abdullah', '/players/yeamun-abdullah.webp'),
    ('Zaber Al Hoque', '/players/zaber-al-hoque.webp'),
    ('Zafir Bin Alamgir', '/players/zafir-bin-alamgir.webp'),
    ('Zinedine Hasnat Sabik', '/players/zinedine-hasnat-sabik.webp'),
    ('Ziyan Abdullah', '/players/ziyan-abdullah.webp'),
    ('Zuhaer Ar Rafi', '/players/zuhaer-ar-rafi.webp')
  ) as v(name, url)
 where p.name = v.name and (p.photo_url is null or p.photo_url = '');

select count(*) filter (where photo_url like '/players/%') as players_with_photo, count(*) as players from public.players;


-- ===== update-6-motm.sql =====
alter table public.matches add column if not exists motm_id uuid references public.players(id) on delete set null;
