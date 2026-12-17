-- Affiliate OS, module 2 (owner, 17 Dec 2026): each creator's stage, the contact log and the next follow-up.
-- Nothing here sends anything to a creator: it records what a BD did. Read and written by the server only.

alter table public.aos_creators
  add column if not exists stage text not null default 'new'
    check (stage in ('new', 'contacted', 'replied', 'sample', 'showcase', 'video', 'sale')),
  add column if not exists last_contact_at timestamptz,
  add column if not exists next_follow_on date;

create table if not exists public.aos_contacts (
  id bigint generated always as identity primary key,
  creator_id uuid not null references public.aos_creators (id) on delete cascade,
  bd_id uuid references public.aos_bds (id),
  channel text check (channel in ('whatsapp', 'tiktok', 'other')), -- empty: a stage or date change only
  stage text check (stage in ('new', 'contacted', 'replied', 'sample', 'showcase', 'video', 'sale')),
  note text,
  next_follow_on date,
  logged_by text,
  at timestamptz not null default now()
);
create index if not exists aos_contacts_creator on public.aos_contacts (creator_id, at desc);
alter table public.aos_contacts enable row level security;

-- The log entry and the creator's row change together, so they can't come apart.
create or replace function public.aos_apply_contact() returns trigger language plpgsql as $$
begin
  select bd_id into new.bd_id from public.aos_creators where id = new.creator_id;
  update public.aos_creators set
    stage = coalesce(new.stage, stage),
    last_contact_at = case when new.channel is null then last_contact_at else new.at end,
    next_follow_on = new.next_follow_on
  where id = new.creator_id;
  return new;
end $$;
drop trigger if exists aos_contacts_apply on public.aos_contacts;
create trigger aos_contacts_apply before insert on public.aos_contacts
  for each row execute function public.aos_apply_contact();
