-- Affiliate OS, module 1 (owner, 17 Dec 2026): the creator database and which BD looks after each creator.
-- Read and written by the server only.

create table if not exists public.aos_bds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists aos_bds_name on public.aos_bds (lower(name));
alter table public.aos_bds enable row level security;

-- One row per creator: the unique handle is what stops the same creator being added twice.
create table if not exists public.aos_creators (
  id uuid primary key default gen_random_uuid(),
  handle text not null unique check (handle = lower(handle) and handle !~ '[@\s]'),
  name text,
  category text,
  followers bigint check (followers >= 0),
  level smallint check (level between 1 and 8),
  month_gmv numeric(14, 2) check (month_gmv >= 0),
  region text,
  whatsapp text,
  joined_on date,
  note text,
  bd_id uuid references public.aos_bds (id) on delete restrict,
  bd_since timestamptz,
  bd_changed_by text,
  added_by text,
  created_at timestamptz not null default now()
);
create index if not exists aos_creators_bd on public.aos_creators (bd_id);
alter table public.aos_creators enable row level security;

-- Every hand-over, written by the database itself so a change and its record can't come apart.
create table if not exists public.aos_assignments (
  id bigint generated always as identity primary key,
  creator_id uuid not null references public.aos_creators (id) on delete cascade,
  from_bd uuid references public.aos_bds (id),
  to_bd uuid references public.aos_bds (id),
  changed_by text,
  at timestamptz not null default now()
);
create index if not exists aos_assignments_creator on public.aos_assignments (creator_id, at desc);
alter table public.aos_assignments enable row level security;

create or replace function public.aos_log_assignment() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.bd_id is not null then
      insert into public.aos_assignments (creator_id, from_bd, to_bd, changed_by) values (new.id, null, new.bd_id, new.bd_changed_by);
    end if;
  elsif new.bd_id is distinct from old.bd_id then
    insert into public.aos_assignments (creator_id, from_bd, to_bd, changed_by) values (new.id, old.bd_id, new.bd_id, new.bd_changed_by);
  end if;
  return null;
end $$;
drop trigger if exists aos_creators_assignment on public.aos_creators;
create trigger aos_creators_assignment after insert or update of bd_id on public.aos_creators
  for each row execute function public.aos_log_assignment();

-- The rules the owner can change (one row). An empty churn penalty means not decided yet.
create table if not exists public.aos_settings (
  id boolean primary key default true check (id),
  commission_pct numeric(5, 2) not null default 10 check (commission_pct between 0 and 100),
  protection_days integer not null default 30 check (protection_days between 1 and 365),
  churn_penalty numeric(10, 2) check (churn_penalty >= 0),
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.aos_settings enable row level security;
insert into public.aos_settings (id) values (true) on conflict do nothing;
