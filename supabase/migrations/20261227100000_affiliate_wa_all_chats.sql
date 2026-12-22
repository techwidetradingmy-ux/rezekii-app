-- Affiliate OS WhatsApp (owner, 22 Dec 2026): every chat of a connected number shows in Rezekii, not only creators:
-- other contacts, groups, broadcasts and status. Creator chats keep working as before (creator_id).
alter table public.aos_wa_log
  add column if not exists chat_key text,
  add column if not exists chat_kind text check (chat_kind in ('person', 'group', 'broadcast', 'status')),
  add column if not exists chat_name text,
  add column if not exists sender text;

do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.aos_wa_log'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%peer_bd_id%' loop
    execute format('alter table public.aos_wa_log drop constraint %I', c);
  end loop;
end $$;
alter table public.aos_wa_log add constraint aos_wa_log_who check (creator_id is not null or peer_bd_id is not null or chat_key is not null);
create index if not exists aos_wa_log_key on public.aos_wa_log (bd_id, chat_key, at desc) where chat_key is not null;

-- Read marker and hidden flag of chats that are not a creator (creators keep wa_read_id and wa_hidden_at).
create table if not exists public.aos_wa_chats (
  bd_id uuid not null references public.aos_bds (id) on delete cascade,
  chat_key text not null,
  read_id bigint,
  hidden_at timestamptz,
  primary key (bd_id, chat_key)
);
alter table public.aos_wa_chats enable row level security;
