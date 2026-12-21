-- Affiliate WhatsApp: an optional IP (proxy) for each BD's number (owner, 21 Dec 2026). Empty means the office network.
-- The password is stored encrypted. proxy_ip is filled only after the office computer has tested the settings.
alter table public.aos_wa_numbers
  add column if not exists proxy_type text check (proxy_type in ('socks5', 'http')),
  add column if not exists proxy_host text,
  add column if not exists proxy_port int check (proxy_port between 1 and 65535),
  add column if not exists proxy_user text,
  add column if not exists proxy_pass text,
  add column if not exists proxy_wanted_at timestamptz,
  add column if not exists proxy_ip text,
  add column if not exists proxy_country text,
  add column if not exists proxy_error text;
