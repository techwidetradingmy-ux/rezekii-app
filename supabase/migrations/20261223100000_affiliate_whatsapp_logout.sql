-- Affiliate OS WhatsApp: Log out from Rezekii (owner, 19 Dec 2026). The office computer's program does the unlinking.
alter table public.aos_wa_numbers add column if not exists logout_wanted_at timestamptz;
