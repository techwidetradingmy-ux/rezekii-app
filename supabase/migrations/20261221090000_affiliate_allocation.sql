-- Affiliate OS: the campaign creators a manager can hand to BDs, counted from TikTok's rows (owner, 18 Dec 2026).
create or replace function public.aos_allocation() returns jsonb
language sql stable
set search_path = ''
as $$
  with shops as (
    select lower(username) u, shop, sum(coalesce(paid, 0)) paid, sum(coalesce(videos, 0) + coalesce(lives, 0)) posts, max(nick_name) nick
    from public.tap_creator_products group by 1, 2
  ), t as (
    select u, sum(paid) paid, sum(posts) posts, max(nick) nick, (array_agg(shop order by paid desc nulls last, shop))[1] shop
    from shops group by u
  )
  select jsonb_build_object(
    'total', (select count(*) from t),
    'pool', (select count(*) from t where paid < 1000 and (paid > 0 or posts > 0)),
    'notStarted', (select count(*) from t where paid = 0 and posts = 0),
    'withLevel', (select count(distinct lower(m.username)) from public.market_creators m join t on t.u = lower(m.username) where m.tt_level is not null),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('handle', u, 'name', nick, 'shop', shop, 'paid', round(paid)) order by paid desc, u), '[]'::jsonb) from t where paid >= 1000)
  )
$$;
revoke execute on function public.aos_allocation() from public, anon, authenticated;
