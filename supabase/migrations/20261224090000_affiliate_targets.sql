-- Affiliate OS (owner, 19 Dec 2026): each BD's targets for one month. An empty column means no target for it.
create table if not exists public.aos_targets (
  bd_id uuid not null references public.aos_bds (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  sales numeric check (sales > 0),
  creators integer check (creators > 0),
  samples integer check (samples > 0),
  posted integer check (posted > 0),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (bd_id, month)
);
alter table public.aos_targets enable row level security;
