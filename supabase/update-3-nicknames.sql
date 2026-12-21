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
