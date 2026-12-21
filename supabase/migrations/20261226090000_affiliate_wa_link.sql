-- Affiliate OS WhatsApp (owner, 21 Dec 2026): a BD's number is linked by phone number and an 8-character code.
-- Rezekii only replies: warm-up and first contact happen on the phones themselves.
alter table public.aos_wa_numbers
  add column if not exists link_phone text,
  add column if not exists link_wanted_at timestamptz,
  add column if not exists pair_code text,
  add column if not exists link_error text;
-- The last message of this creator's chat that has been opened in Rezekii.
alter table public.aos_creators add column if not exists wa_read_id bigint;
