-- Affiliate OS (owner, 19 Dec 2026): the day each sample was first seen at each step, plus the courier and tracking number typed in.
-- TikTok gives no shipped or delivered date, so these are the days Rezekii first saw the status.
create table if not exists public.aos_sample_track (
  username text not null,
  product_id text not null,
  requested_on date,
  approved_on date,
  shipped_on date,
  delivered_on date,
  posted_on date,
  -- true: already at this step when records began, so the real day is this one or earlier
  seeded boolean not null default false,
  courier text,
  tracking text,
  updated_by text,
  updated_at timestamptz,
  primary key (username, product_id)
);
alter table public.aos_sample_track enable row level security;

create or replace function public.aos_record_samples(p_seed boolean default false) returns integer language plpgsql set search_path = public as $$
declare n integer;
begin
  insert into aos_sample_track as t (username, product_id, requested_on, approved_on, shipped_on, delivered_on, posted_on, seeded)
  select username, product_id,
    case when step = 1 then day end, case when step = 2 then day end, case when step = 3 then day end,
    case when step = 4 then day end, case when step = 5 or posts > 0 then day end, p_seed
  from (
    select username, product_id,
      max(case lower(regexp_replace(sample_status, '[^a-zA-Z]', '', 'g'))
        when 'pending' then 1 when 'requested' then 1 when 'awaitingshipment' then 2 when 'awaitingcollection' then 2
        when 'shipped' then 3 when 'contentpending' then 4 when 'completed' then 5 else 0 end) as step,
      sum(coalesce(videos, 0) + coalesce(lives, 0)) as posts,
      coalesce((max(as_of)::timestamptz at time zone 'Asia/Kuala_Lumpur')::date, (now() at time zone 'Asia/Kuala_Lumpur')::date) as day
    from tap_creator_products
    where sample_status not in ('NotRequested', '')
    group by username, product_id
  ) s
  where step > 0
  -- the first day seen at a step is kept
  on conflict (username, product_id) do update set
    requested_on = coalesce(t.requested_on, excluded.requested_on),
    approved_on = coalesce(t.approved_on, excluded.approved_on),
    shipped_on = coalesce(t.shipped_on, excluded.shipped_on),
    delivered_on = coalesce(t.delivered_on, excluded.delivered_on),
    posted_on = coalesce(t.posted_on, excluded.posted_on),
    -- once a later step is seen as it happens, its date is exact
    seeded = t.seeded and not ((t.delivered_on is null and excluded.delivered_on is not null) or (t.shipped_on is null and excluded.shipped_on is not null));
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.aos_record_samples(boolean) from public, anon, authenticated;
grant execute on function public.aos_record_samples(boolean) to service_role;

select public.aos_record_samples(true);

-- Just after the 11 pm daily record, Malaysia time.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('aos-record-samples', '5 15 * * *', 'select public.aos_record_samples()');
  end if;
end $$;
