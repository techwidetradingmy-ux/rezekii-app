-- A WhatsApp chat deleted from the list (owner, 19 Dec 2026). The creator stays; a new message brings the chat back.
alter table public.aos_creators add column if not exists wa_hidden_at timestamptz;
