-- Affiliate OS (owner, 19 Dec 2026): the Rezekii account a BD signs in with. The manager picks it; it is never matched by email.
alter table public.aos_bds add column if not exists user_id uuid references public.app_users (id) on delete set null;
create unique index if not exists aos_bds_user on public.aos_bds (user_id) where user_id is not null;
