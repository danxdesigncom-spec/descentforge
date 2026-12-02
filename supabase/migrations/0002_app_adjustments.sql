-- DescentForge V1 app adjustments on top of 0001_schema.sql.

-- Family Code is encrypted in the app server (AES-256-GCM with FAMILY_CODE_KEY)
-- and stored as text ("v1:" + base64), so the key never travels to Postgres.
alter table public.access_codes alter column code_encrypted type text using encode(code_encrypted, 'base64');

-- "Who are you?" is shown once per session (skippable).
alter table public.guest_sessions add column if not exists asked_who_are_you boolean not null default false;

-- Corrections are rate-limited per device (10/day).
alter table public.change_requests add column if not exists device_id text;
create index if not exists change_requests_device_idx on public.change_requests(tree_id, device_id, created_at desc);

-- Lockout counts failures per device and per IP for the tree.
create index if not exists gate_attempts_tree_ip_idx on public.gate_attempts(tree_id, ip, created_at desc);
create index if not exists gate_attempts_tree_device_idx on public.gate_attempts(tree_id, device_id, created_at desc);

-- Rotate (or first create) the Family Code and revoke every guest session in
-- one transaction. The row is updated in place so session_days is kept.
create or replace function public.df_rotate_access_code(p_tree uuid, p_encrypted text, p_lookup text)
returns setof public.access_codes
language plpgsql security definer set search_path = public as $$
begin
  update public.guest_sessions set revoked_at = now() where tree_id = p_tree and revoked_at is null;
  if exists (select 1 from public.access_codes where tree_id = p_tree) then
    return query
      update public.access_codes
         set code_encrypted = p_encrypted, code_lookup = p_lookup, rotated_at = now()
       where tree_id = p_tree
      returning *;
  else
    return query
      insert into public.access_codes (tree_id, code_encrypted, code_lookup)
      values (p_tree, p_encrypted, p_lookup)
      returning *;
  end if;
end;
$$;
revoke all on function public.df_rotate_access_code(uuid, text, text) from public, anon, authenticated;
