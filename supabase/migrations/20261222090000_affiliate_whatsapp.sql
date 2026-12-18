-- Affiliate OS WhatsApp, block 3 (owner, 18 Dec 2026): one number per BD, run by a small program on the office computer
-- (Evolution API + Chatwoot) that only calls out to Rezekii. Separate from the official inbox (wa_messages, wa_chats).
-- Everything starts switched off. Read and written by the server only.

create table if not exists public.aos_wa_numbers (
  bd_id uuid primary key references public.aos_bds (id) on delete cascade,
  state text not null default 'off' check (state in ('off', 'qr', 'connected')),
  phone text,
  qr text,
  qr_wanted_at timestamptz,
  drafts boolean not null default false
);
alter table public.aos_wa_numbers enable row level security;

create table if not exists public.aos_wa_setup (
  id boolean primary key default true check (id),
  warm_on boolean not null default false,
  daily_limit int not null default 10 check (daily_limit between 1 and 50),
  from_hour int not null default 10 check (from_hour between 0 and 23),
  to_hour int not null default 20 check (to_hour between 1 and 24),
  gap_min int not null default 8 check (gap_min between 1 and 240),
  gap_max int not null default 25 check (gap_max between 1 and 240),
  warm_since date,
  -- The office computer's program: the SHA-256 of its key, and when it last called.
  key_hash text,
  seen_at timestamptz
);
alter table public.aos_wa_setup enable row level security;
insert into public.aos_wa_setup (id) values (true) on conflict do nothing;

create table if not exists public.aos_wa_log (
  id bigint generated always as identity primary key,
  bd_id uuid not null references public.aos_bds (id) on delete cascade,
  creator_id uuid references public.aos_creators (id) on delete cascade,
  peer_bd_id uuid references public.aos_bds (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  body text not null,
  status text not null check (status in ('received', 'draft', 'queued', 'sending', 'sent', 'failed', 'discarded')),
  external_id text unique,
  by_name text,
  at timestamptz not null default now(),
  check ((creator_id is null) <> (peer_bd_id is null))
);
create index if not exists aos_wa_log_chat on public.aos_wa_log (bd_id, creator_id, at desc);
create index if not exists aos_wa_log_status on public.aos_wa_log (status) where status in ('queued', 'sending');
alter table public.aos_wa_log enable row level security;
