-- =====================================================================
-- Free Tree Family — Supabase schema, access rules and pilot seed
-- Version: 2026-11-29 (pilot build, launch target Fri 2026-12-04)
-- Source of truth for behavior: Free Tree Family — Requirements (Claude Docs)
--
-- Run order: 1) schema  2) RLS  3) seed  4) owner membership (after David signs up)
-- Code viewers (Family Code, no account) NEVER touch these tables directly.
-- All their reads/writes go through server route handlers that use the
-- service-role key, check the guest session, and apply the under-18 rules.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Enums ----------------------------------------------------
create type sex_t            as enum ('male', 'female', 'unknown');
create type parent_link_t    as enum ('biological', 'adopted', 'step', 'foster', 'guardian', 'unknown');
create type partnership_t    as enum ('married', 'partners', 'engaged', 'divorced', 'separated', 'widowed');
create type member_role_t    as enum ('owner', 'editor');
create type date_precision_t as enum ('day', 'month', 'year', 'about', 'before', 'after', 'between');
create type change_kind_t    as enum ('correction', 'add_self', 'missing_person');
create type change_status_t  as enum ('pending', 'approved', 'edited', 'declined', 'superseded');

-- ---------- Trees ----------------------------------------------------
create table public.trees (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique,              -- random, unguessable (>= 10 chars); used in /t/[slug]
  name                text not null check (char_length(name) between 1 and 80),
  root_mode           text not null default 'auto' check (root_mode in ('auto', 'manual')),
  root_person_a       uuid,                               -- FK added after people exists
  root_person_b       uuid,
  default_view        text not null default 'family' check (default_view in ('family', 'ancestors', 'bloodline', 'generation')),
  storage_cap_bytes   bigint not null default 1073741824, -- 1 GB pilot cap
  storage_used_bytes  bigint not null default 0,
  created_at          timestamptz not null default now(),
  deleted_at          timestamptz
);

-- ---------- People ---------------------------------------------------
create table public.people (
  id                   uuid primary key default gen_random_uuid(),
  tree_id              uuid not null references public.trees(id) on delete cascade,
  first_name           text not null,
  middle_name          text,
  last_name            text,
  birth_surname        text,
  nickname             text,
  suffix               text,
  sex                  sex_t not null default 'unknown',
  birth_date           date,
  birth_precision      date_precision_t,          -- null when birth_date is null
  birth_place          text,
  death_date           date,
  death_precision      date_precision_t,
  death_place          text,
  is_living_override   boolean,                   -- null = calculate (see rules in the build brief)
  last_known_location  text,                      -- city, state/region, country; shown as approximate
  hide_adopted_label   boolean not null default false,
  bio                  text check (bio is null or char_length(bio) <= 10000),
  profile_photo_path   text,                      -- private bucket path; served by signed URL only
  created_by           uuid references auth.users(id),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz                -- soft delete, restorable 30 days
);
create index people_tree_idx on public.people(tree_id) where deleted_at is null;

alter table public.trees
  add constraint trees_root_a_fk foreign key (root_person_a) references public.people(id) on delete set null,
  add constraint trees_root_b_fk foreign key (root_person_b) references public.people(id) on delete set null;

-- ---------- Relationships -------------------------------------------
create table public.parent_child (
  id          uuid primary key default gen_random_uuid(),
  tree_id     uuid not null references public.trees(id) on delete cascade,
  parent_id   uuid not null references public.people(id) on delete cascade,
  child_id    uuid not null references public.people(id) on delete cascade,
  link_type   parent_link_t not null default 'biological',
  is_primary  boolean not null default true,      -- primary set drives the default layout
  created_at  timestamptz not null default now(),
  unique (parent_id, child_id),
  check (parent_id <> child_id)
);
create index parent_child_tree_idx on public.parent_child(tree_id);

create table public.partnerships (
  id           uuid primary key default gen_random_uuid(),
  tree_id      uuid not null references public.trees(id) on delete cascade,
  person_a     uuid not null references public.people(id) on delete cascade,
  person_b     uuid not null references public.people(id) on delete cascade,
  type         partnership_t not null default 'married',
  start_date   date,
  end_date     date,
  sort_order   int not null default 0,
  created_at   timestamptz not null default now(),
  check (person_a <> person_b)
);
create index partnerships_tree_idx on public.partnerships(tree_id);

-- ---------- Members (signed-in Owner and Editors only) --------------
create table public.tree_members (
  tree_id           uuid not null references public.trees(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  role              member_role_t not null,
  linked_person_id  uuid references public.people(id) on delete set null,
  created_at        timestamptz not null default now(),
  primary key (tree_id, user_id)
);
create unique index one_owner_per_tree on public.tree_members(tree_id) where role = 'owner';

create table public.editor_invites (
  id           uuid primary key default gen_random_uuid(),
  tree_id      uuid not null references public.trees(id) on delete cascade,
  email        text not null,
  person_id    uuid references public.people(id),  -- card the invitee will be linked to
  token_hash   text not null unique,
  expires_at   timestamptz not null default now() + interval '14 days',
  accepted_at  timestamptz,
  revoked_at   timestamptz,
  created_by   uuid not null references auth.users(id),
  created_at   timestamptz not null default now()
);

-- ---------- Tree Access Gate (one Family Code per tree in MVP) -------
create table public.access_codes (
  id              uuid primary key default gen_random_uuid(),
  tree_id         uuid not null unique references public.trees(id) on delete cascade,
  code_encrypted  bytea not null,   -- pgp_sym_encrypt(normalized_code, FAMILY_CODE_KEY); Owner/Editors can view & copy
  code_lookup     text not null unique, -- hex sha256 of the normalized code (uppercase, no spaces or dashes)
  session_days    int not null default 30 check (session_days in (0, 1, 7, 30, 90)), -- 0 = every visit
  rotated_at      timestamptz,
  created_at      timestamptz not null default now()
);

create table public.guest_sessions (
  id              uuid primary key default gen_random_uuid(),
  tree_id         uuid not null references public.trees(id) on delete cascade,
  access_code_id  uuid not null references public.access_codes(id) on delete cascade,
  token_hash      text not null unique,          -- hash of the httpOnly cookie value
  device_id       text not null,
  name_entered    text,
  self_person_id  uuid references public.people(id) on delete set null, -- "Who are you?"
  created_at      timestamptz not null default now(),
  expires_at      timestamptz,
  revoked_at      timestamptz                    -- set for all sessions when the code rotates
);
create index guest_sessions_tree_idx on public.guest_sessions(tree_id);

create table public.gate_attempts (
  id          bigserial primary key,
  tree_id     uuid references public.trees(id) on delete cascade,
  device_id   text,
  ip          inet,
  succeeded   boolean not null,
  created_at  timestamptz not null default now()
);
create index gate_attempts_lookup_idx on public.gate_attempts(device_id, created_at desc);

-- ---------- Send a Correction + review list -------------------------
create table public.change_requests (
  id                uuid primary key default gen_random_uuid(),
  tree_id           uuid not null references public.trees(id) on delete cascade,
  kind              change_kind_t not null,
  guest_session_id  uuid references public.guest_sessions(id) on delete set null,
  sender_name       text not null check (char_length(sender_name) between 1 and 80),
  sender_email      text,
  person_id         uuid references public.people(id) on delete set null, -- null for add_self / missing_person
  field             text,             -- name | birth_year | living | sex | last_known_location | relationship | other
  current_value     jsonb,
  proposed_value    jsonb not null,   -- for add_self: {first_name, nickname, sex, birth_year, parents:[ids], siblings:[ids]}
  note              text check (note is null or char_length(note) <= 2000),
  status            change_status_t not null default 'pending',
  reviewed_by       uuid references auth.users(id),
  reviewed_at       timestamptz,
  review_note       text,
  created_at        timestamptz not null default now()
);
create index change_requests_pending_idx on public.change_requests(tree_id) where status = 'pending';

-- ---------- Activity log (audit + undo source) ----------------------
create table public.activity_log (
  id                 bigserial primary key,
  tree_id            uuid not null references public.trees(id) on delete cascade,
  actor_user_id      uuid references auth.users(id),
  actor_label        text,             -- e.g., sender name credited for an approved correction
  action             text not null,    -- create | update | delete | restore | approve | decline | role_change | code_rotate
  target_table       text not null,
  target_id          uuid,
  before             jsonb,
  after              jsonb,
  change_request_id  uuid references public.change_requests(id) on delete set null,
  created_at         timestamptz not null default now()
);
create index activity_log_tree_idx on public.activity_log(tree_id, created_at desc);

-- =====================================================================
-- RLS: members only. No anon policies anywhere.
-- Guests are served by server code with the service-role key.
-- =====================================================================
create or replace function public.is_tree_member(p_tree uuid, p_roles member_role_t[] default array['owner','editor']::member_role_t[])
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tree_members m
    where m.tree_id = p_tree and m.user_id = auth.uid() and m.role = any(p_roles)
  );
$$;

alter table public.trees            enable row level security;
alter table public.people           enable row level security;
alter table public.parent_child     enable row level security;
alter table public.partnerships     enable row level security;
alter table public.tree_members     enable row level security;
alter table public.editor_invites   enable row level security;
alter table public.access_codes     enable row level security;
alter table public.guest_sessions   enable row level security;
alter table public.gate_attempts    enable row level security;
alter table public.change_requests  enable row level security;
alter table public.activity_log     enable row level security;

-- trees
create policy trees_select on public.trees for select using (public.is_tree_member(id));
create policy trees_update on public.trees for update using (public.is_tree_member(id, array['owner']::member_role_t[]));

-- people / parent_child / partnerships: Owner and Editors read and write
create policy people_rw on public.people for all
  using (public.is_tree_member(tree_id)) with check (public.is_tree_member(tree_id));
create policy parent_child_rw on public.parent_child for all
  using (public.is_tree_member(tree_id)) with check (public.is_tree_member(tree_id));
create policy partnerships_rw on public.partnerships for all
  using (public.is_tree_member(tree_id)) with check (public.is_tree_member(tree_id));

-- members: everyone in the tree can see who's a member; only the Owner changes it
create policy members_select on public.tree_members for select using (public.is_tree_member(tree_id));
create policy members_owner_write on public.tree_members for all
  using (public.is_tree_member(tree_id, array['owner']::member_role_t[]))
  with check (public.is_tree_member(tree_id, array['owner']::member_role_t[]));

create policy invites_owner on public.editor_invites for all
  using (public.is_tree_member(tree_id, array['owner']::member_role_t[]))
  with check (public.is_tree_member(tree_id, array['owner']::member_role_t[]));

-- Family Code: Owner and Editors can read (decrypt happens server-side); only the Owner rotates
create policy codes_select on public.access_codes for select using (public.is_tree_member(tree_id));
create policy codes_owner_write on public.access_codes for all
  using (public.is_tree_member(tree_id, array['owner']::member_role_t[]))
  with check (public.is_tree_member(tree_id, array['owner']::member_role_t[]));

-- guest_sessions, gate_attempts: no client policies (service role only)

-- corrections: members review; inserts come from server code (guests) or members
create policy changes_select on public.change_requests for select using (public.is_tree_member(tree_id));
create policy changes_update on public.change_requests for update using (public.is_tree_member(tree_id));

-- activity log: members read; writes from server code / triggers
create policy activity_select on public.activity_log for select using (public.is_tree_member(tree_id));

-- Storage (create in dashboard or CLI): bucket 'person-photos', PRIVATE.
-- Serve only via short-lived signed URLs from server code, after the same
-- member/guest + under-18 checks as person data. Strip GPS EXIF on upload.
