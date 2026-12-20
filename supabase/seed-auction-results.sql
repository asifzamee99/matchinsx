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
