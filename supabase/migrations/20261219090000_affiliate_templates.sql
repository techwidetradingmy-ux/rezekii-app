-- Affiliate OS, module 3 (owner, 17 Dec 2026): the message templates a manager has reworded. Empty means the built-in wording.
alter table public.aos_settings add column if not exists templates jsonb not null default '{}'::jsonb;
