-- AI Connections (owner, 16 Dec 2026): Claude, Codex, Grok and other AI apps post through Rezekii's connector (/api/mcp), for
-- admins only for now. An app connects with Rezekii's sign-in (OAuth: Connect, then Allow) or an Access Key made in Admin ›
-- System › Settings. Only scrambled copies (sha256) of keys, codes and tokens are kept. Read and written by the server only.

-- The AI apps that registered with Rezekii's sign-in (their own registration, or their published details when the app's id is
-- a web address). An app with a secret keeps only its scrambled copy.
create table if not exists public.ai_clients (
  id text primary key,
  name text not null,
  redirect_uris text[] not null,
  secret_hash text,
  created_at timestamptz not null default now()
);
alter table public.ai_clients enable row level security;

-- One-time codes from Allow, swapped for a connection within 10 minutes.
create table if not exists public.ai_codes (
  code_hash text primary key,
  client_id text not null references public.ai_clients (id) on delete cascade,
  user_id uuid not null references public.app_users (id) on delete cascade,
  redirect_uri text not null,
  challenge text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table public.ai_codes enable row level security;

-- Each connected app (kind 'app': an hour-long token plus a refresh token) and each Access Key (kind 'key', until revoked).
create table if not exists public.ai_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users (id) on delete cascade,
  kind text not null check (kind in ('app', 'key')),
  name text not null,
  client_id text references public.ai_clients (id) on delete set null,
  token_hash text not null unique,
  token_expires_at timestamptz,
  refresh_hash text unique,
  refresh_expires_at timestamptz,
  hint text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists ai_grants_user on public.ai_grants (user_id, created_at desc);
alter table public.ai_grants enable row level security;

-- What each connection did: every action an AI app takes is written here.
create table if not exists public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid references public.ai_grants (id) on delete set null,
  user_id uuid not null references public.app_users (id) on delete cascade,
  tool text not null,
  ok boolean not null,
  note text,
  at timestamptz not null default now()
);
create index if not exists ai_actions_user on public.ai_actions (user_id, at desc);
alter table public.ai_actions enable row level security;
