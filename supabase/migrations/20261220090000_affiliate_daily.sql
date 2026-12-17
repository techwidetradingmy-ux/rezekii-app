-- Affiliate OS, module 4 (owner, 17 Dec 2026): one record a day of each creator's TikTok totals in our campaigns.
-- TikTok only gives running totals, so a month's figure is the latest total less the total when the month began.
create table if not exists public.aos_daily (
  day date not null,
  username text not null,
  paid numeric not null default 0,
  videos integer not null default 0,
  lives integer not null default 0,
  samples integer not null default 0,
  primary key (username, day)
);
alter table public.aos_daily enable row level security;

create or replace function public.aos_record_day() returns integer language plpgsql set search_path = public as $$
declare n integer;
begin
  insert into aos_daily (day, username, paid, videos, lives, samples)
  select (now() at time zone 'Asia/Kuala_Lumpur')::date, username, coalesce(sum(paid), 0), coalesce(sum(videos), 0), coalesce(sum(lives), 0),
    count(*) filter (where sample_status not in ('NotRequested', ''))
  from tap_creator_products group by username
  on conflict (username, day) do update set paid = excluded.paid, videos = excluded.videos, lives = excluded.lives, samples = excluded.samples;
  get diagnostics n = row_count;
  return n;
end $$;

-- This month so far and the last whole month, per creator. last_* stays empty until records cover that whole month.
create or replace function public.aos_months(p_names text[], p_today date default null)
returns table (username text, since date, latest date, this_paid numeric, this_videos integer, this_lives integer, last_paid numeric)
language sql stable set search_path = public as $$
  with m as (select date_trunc('month', coalesce(p_today, (now() at time zone 'Asia/Kuala_Lumpur')::date))::date as start),
  t as (
    select d.username, min(d.day) as since, max(d.day) as latest,
      (array_agg(d.paid order by d.day desc))[1] as p, (array_agg(d.videos order by d.day desc))[1] as v, (array_agg(d.lives order by d.day desc))[1] as l,
      -- the total the month started from: the last record before it, or the first one ever
      coalesce((array_agg(d.paid order by d.day desc) filter (where d.day < m.start))[1], (array_agg(d.paid order by d.day))[1]) as p0,
      coalesce((array_agg(d.videos order by d.day desc) filter (where d.day < m.start))[1], (array_agg(d.videos order by d.day))[1]) as v0,
      coalesce((array_agg(d.lives order by d.day desc) filter (where d.day < m.start))[1], (array_agg(d.lives order by d.day))[1]) as l0,
      (array_agg(d.paid order by d.day desc) filter (where d.day < m.start))[1] as end_last,
      (array_agg(d.paid order by d.day desc) filter (where d.day < m.start - interval '1 month'))[1] as start_last,
      count(*) filter (where d.day < m.start and d.day >= m.start - interval '1 month') as in_last
    from aos_daily d cross join m
    where d.username = any (p_names) and d.day <= coalesce(p_today, (now() at time zone 'Asia/Kuala_Lumpur')::date)
    group by d.username
  )
  select t.username, t.since, t.latest, greatest(t.p - t.p0, 0), greatest(t.v - t.v0, 0), greatest(t.l - t.l0, 0),
    case when t.start_last is not null and t.in_last > 0 then greatest(t.end_last - t.start_last, 0) end
  from t
$$;

revoke execute on function public.aos_record_day() from public, anon, authenticated;
revoke execute on function public.aos_months(text[], date) from public, anon, authenticated;
grant execute on function public.aos_record_day(), public.aos_months(text[], date) to service_role;

-- 11 pm Malaysia time every night.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('aos-record-day', '0 15 * * *', 'select public.aos_record_day()');
  end if;
end $$;
