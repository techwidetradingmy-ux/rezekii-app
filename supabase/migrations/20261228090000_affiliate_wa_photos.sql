-- Affiliate OS WhatsApp (owner, 22 Dec 2026): profile photos show in Rezekii like in WhatsApp.
-- contact is a phone number or chat id; 'me' is the connected number's own photo. url is the link WhatsApp gave.
create table if not exists public.aos_wa_photos (
  bd_id uuid not null references public.aos_bds (id) on delete cascade,
  contact text not null,
  url text not null,
  updated_at timestamptz not null default now(),
  primary key (bd_id, contact)
);
alter table public.aos_wa_photos enable row level security;
