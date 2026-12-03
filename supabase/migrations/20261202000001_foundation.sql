-- =============================================================================
-- Fyba OS — Phase 0 foundation
-- Labels (organizations), team roles, artists and who can work on them, tasks,
-- approvals, and an append-only, hash-chained audit log.
--
-- Security model (build plan, "Data model & security fixes"):
--   * Roles live in public.memberships and change ONLY through admin RPCs.
--   * Every table has row-level security; anon gets nothing.
--   * Clients write named columns only: they can't set status, approval,
--     authorship or "came from an agent" fields themselves.
--   * The audit log is written by triggers only and can never be edited, even
--     by the service role; a hash chain makes tampering detectable.
-- Postgres 15+ (Supabase) — uses ON DELETE SET NULL (column list).
-- Rule for later migrations: revoke from anon, grant named columns to
-- authenticated, and add the new table to supabase/tests.
-- =============================================================================

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 1. Types
-- -----------------------------------------------------------------------------
create type public.app_role as enum (
  'label_admin', 'artist_manager', 'signed_artist',
  'collaborator', 'street_team', 'compliance_legal'
);
create type public.artist_relationship as enum ('self', 'manager', 'team');
create type public.task_status as enum ('open', 'in_progress', 'waiting', 'done', 'cancelled');
create type public.task_priority as enum ('low', 'normal', 'high', 'urgent');
create type public.approval_status as enum ('pending', 'approved', 'rejected');

-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------
create table public.organizations (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 1 and 120),
  slug           text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  base_currency  char(3) not null default 'USD' check (base_currency ~ '^[A-Z]{3}$'),
  home_timezone  text not null default 'UTC',
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
comment on table public.organizations is 'A label or workspace. Fyba''s own work is one; signed acts and clients live inside it as artists.';

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text,
  display_name  text check (char_length(display_name) <= 120),
  stage_name    text check (char_length(stage_name) <= 120),
  phone         text check (char_length(phone) <= 40),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.memberships (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.app_role not null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

create table public.artists (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  name            text not null check (char_length(name) between 1 and 120),
  is_label_brand  boolean not null default false,
  home_country    text check (home_country ~ '^[A-Z]{2}$'),
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (id, org_id)
);
create unique index artists_org_name_key on public.artists (org_id, lower(name));

create table public.artist_members (
  artist_id     uuid not null references public.artists (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  relationship  public.artist_relationship not null,
  created_at    timestamptz not null default now(),
  primary key (artist_id, user_id)
);
create index artist_members_user_idx on public.artist_members (user_id);

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  artist_id     uuid,
  title         text not null check (char_length(title) between 1 and 200),
  details       text check (char_length(details) <= 4000),
  status        public.task_status not null default 'open',
  priority      public.task_priority not null default 'normal',
  due_at        timestamptz,
  assigned_to   uuid references auth.users (id) on delete set null,
  source        text not null default 'manual' check (source in ('manual', 'rule', 'agent')),
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  completed_at  timestamptz,
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete set null (artist_id)
);
create index tasks_org_status_due_idx on public.tasks (org_id, status, due_at);
create index tasks_assigned_idx on public.tasks (assigned_to);
create index tasks_artist_idx on public.tasks (artist_id);

create table public.approvals (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations (id) on delete cascade,
  artist_id           uuid,
  kind                text not null check (kind ~ '^[a-z][a-z0-9_]{1,40}$'),
  summary             text not null check (char_length(summary) between 1 and 500),
  payload             jsonb not null default '{}'::jsonb,
  status              public.approval_status not null default 'pending',
  requested_by        uuid default auth.uid() references auth.users (id) on delete set null,
  requested_by_agent  text,
  decided_by          uuid references auth.users (id) on delete set null,
  decided_at          timestamptz,
  decision_note       text check (char_length(decision_note) <= 1000),
  created_at          timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete set null (artist_id),
  check ((status = 'pending') = (decided_at is null))
);
create index approvals_org_status_idx on public.approvals (org_id, status);
create index approvals_artist_idx on public.approvals (artist_id);

-- Append-only and hash-chained. No ON DELETE action: a label with history
-- can't be deleted by accident.
create table public.audit_log (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations (id),
  actor_id    uuid,
  action      text not null check (action in ('insert', 'update', 'delete')),
  table_name  text not null,
  row_id      text,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null,
  prev_hash   text,
  hash        text not null
);
create index audit_log_org_idx on public.audit_log (org_id, id);

-- -----------------------------------------------------------------------------
-- 3. Access-check helpers (security definer, so policies never recurse)
-- -----------------------------------------------------------------------------
create or replace function private.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid()
  )
$$;

create or replace function private.has_role(p_org uuid, p_roles public.app_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.role = any (p_roles)
  )
$$;

create or replace function private.user_in_org(p_org uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m where m.org_id = p_org and m.user_id = p_user
  )
$$;

create or replace function private.shares_org_with(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships mine
    join public.memberships theirs on theirs.org_id = mine.org_id
    where mine.user_id = auth.uid() and theirs.user_id = p_user
  )
$$;

create or replace function private.artist_org(p_artist uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select a.org_id from public.artists a where a.id = p_artist
$$;

-- Admins and compliance see every artist on their label; everyone else needs
-- an artist_members row (self, manager or team).
create or replace function private.can_access_artist(p_artist uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.artists a
    join public.memberships m on m.org_id = a.org_id and m.user_id = auth.uid()
    where a.id = p_artist
      and (
        m.role in ('label_admin', 'compliance_legal')
        or exists (
          select 1 from public.artist_members am
          where am.artist_id = a.id and am.user_id = auth.uid()
        )
      )
  )
$$;

-- Admins, or artist managers assigned to this artist as its manager.
create or replace function private.can_manage_artist(p_artist uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.artists a
    join public.memberships m on m.org_id = a.org_id and m.user_id = auth.uid()
    where a.id = p_artist
      and (
        m.role = 'label_admin'
        or (
          m.role = 'artist_manager'
          and exists (
            select 1 from public.artist_members am
            where am.artist_id = a.id and am.user_id = auth.uid() and am.relationship = 'manager'
          )
        )
      )
  )
$$;

-- -----------------------------------------------------------------------------
-- 4. Trigger functions
-- -----------------------------------------------------------------------------
create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.check_timezone() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.home_timezone;  -- raises on an unknown zone
  return new;
end;
$$;

create or replace function private.task_completion() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'done' then
    if tg_op = 'INSERT' or old.status is distinct from 'done' then
      new.completed_at := now();
    end if;
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;

-- Assignees must be on the label; a task can only be moved to an artist the
-- person moving it can see. (Who may insert/update at all is RLS's job.)
create or replace function private.task_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and not exists (
       select 1 from public.memberships m
       where m.org_id = new.org_id and m.user_id = new.assigned_to
     ) then
    raise exception 'The assignee isn''t on this team' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE'
     and new.artist_id is not null
     and new.artist_id is distinct from old.artist_id
     and auth.uid() is not null
     and not private.can_access_artist(new.artist_id) then
    raise exception 'You can''t move a task to that artist' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

-- Backstop for every path (RPC, service role, cascades from auth.users):
-- a label always keeps at least one admin.
create or replace function private.keep_an_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.organizations o where o.id = old.org_id)
     and not exists (
       select 1 from public.memberships m
       where m.org_id = old.org_id and m.role = 'label_admin'
     ) then
    raise exception 'The label needs at least one admin' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

-- New sign-ups get a profile row; email changes follow.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p set email = new.email where p.id = new.id;
  return null;
end;
$$;

-- Audit hashing: sha256 over the previous hash and this row's fields.
create or replace function private.audit_hash(
  p_prev text, p_org uuid, p_action text, p_table text, p_row text,
  p_old jsonb, p_new jsonb, p_at timestamptz
) returns text
language sql immutable set search_path = '' as $$
  select encode(
    sha256(convert_to(concat_ws('|',
      coalesce(p_prev, ''), p_org::text, p_action, p_table, coalesce(p_row, ''),
      coalesce(p_old::text, ''), coalesce(p_new::text, ''),
      to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    ), 'UTF8')),
    'hex'
  )
$$;

-- One hash-chained row per change, serialized per label.
create or replace function private.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old   jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new   jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row   jsonb := coalesce(v_new, v_old);
  v_org   uuid;
  v_id    text;
  v_prev  text;
  v_at    timestamptz := clock_timestamp();
begin
  if tg_op = 'UPDATE' and v_old = v_new then
    return null;
  end if;

  if tg_table_name = 'organizations' then
    v_org := (v_row ->> 'id')::uuid;
  elsif tg_table_name = 'artist_members' then
    select a.org_id into v_org from public.artists a where a.id = (v_row ->> 'artist_id')::uuid;
  else
    v_org := (v_row ->> 'org_id')::uuid;
  end if;

  -- Rows removed by a cascade after their artist is gone have no label left;
  -- the parent row's own audit entry already records that deletion.
  if v_org is null or not exists (select 1 from public.organizations o where o.id = v_org) then
    return null;
  end if;

  v_id := coalesce(
    v_row ->> 'id',
    concat_ws(':', coalesce(v_row ->> 'artist_id', v_row ->> 'org_id'), v_row ->> 'user_id')
  );

  perform pg_advisory_xact_lock(hashtextextended('fyba_audit:' || v_org::text, 0));
  select l.hash into v_prev
  from public.audit_log l
  where l.org_id = v_org
  order by l.id desc
  limit 1;

  insert into public.audit_log
    (org_id, actor_id, action, table_name, row_id, old_data, new_data, created_at, prev_hash, hash)
  values (
    v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, v_old, v_new, v_at, v_prev,
    private.audit_hash(v_prev, v_org, lower(tg_op), tg_table_name, v_id, v_old, v_new, v_at)
  );
  return null;
end;
$$;

create or replace function private.audit_is_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_log is append-only: % is not allowed', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

-- Recompute one label's chain; returns the first broken row id, or null.
create or replace function private.verify_audit_chain(p_org uuid) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare
  r       record;
  v_prev  text := null;
begin
  for r in select * from public.audit_log where org_id = p_org order by id loop
    if r.prev_hash is distinct from v_prev
       or r.hash <> private.audit_hash(r.prev_hash, r.org_id, r.action, r.table_name, r.row_id,
                                       r.old_data, r.new_data, r.created_at) then
      return r.id;
    end if;
    v_prev := r.hash;
  end loop;
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Triggers
-- -----------------------------------------------------------------------------
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

create trigger organizations_timezone before insert or update of home_timezone on public.organizations
  for each row execute function private.check_timezone();

create trigger organizations_touch before update on public.organizations
  for each row execute function private.touch_updated_at();
create trigger profiles_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger memberships_touch before update on public.memberships
  for each row execute function private.touch_updated_at();
create trigger artists_touch before update on public.artists
  for each row execute function private.touch_updated_at();
create trigger tasks_touch before update on public.tasks
  for each row execute function private.touch_updated_at();

create trigger tasks_completion before insert or update of status on public.tasks
  for each row execute function private.task_completion();
create trigger tasks_guard before insert or update on public.tasks
  for each row execute function private.task_guard();

create trigger memberships_keep_admin after update or delete on public.memberships
  for each row execute function private.keep_an_admin();

create trigger organizations_audit after insert or update or delete on public.organizations
  for each row execute function private.audit_row();
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function private.audit_row();
create trigger artists_audit after insert or update or delete on public.artists
  for each row execute function private.audit_row();
create trigger artist_members_audit after insert or update or delete on public.artist_members
  for each row execute function private.audit_row();
create trigger tasks_audit after insert or update or delete on public.tasks
  for each row execute function private.audit_row();
create trigger approvals_audit after insert or update or delete on public.approvals
  for each row execute function private.audit_row();

create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function private.audit_is_append_only();
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function private.audit_is_append_only();

-- -----------------------------------------------------------------------------
-- 6. Row-level security
-- -----------------------------------------------------------------------------
alter table public.organizations  enable row level security;
alter table public.profiles       enable row level security;
alter table public.memberships    enable row level security;
alter table public.artists        enable row level security;
alter table public.artist_members enable row level security;
alter table public.tasks          enable row level security;
alter table public.approvals      enable row level security;
alter table public.audit_log      enable row level security;

-- organizations: members read; admins edit settings
create policy organizations_select on public.organizations
  for select to authenticated using (private.is_member(id));
create policy organizations_update on public.organizations
  for update to authenticated
  using (private.has_role(id, '{label_admin}'))
  with check (private.has_role(id, '{label_admin}'));

-- profiles: yourself and teammates; edit only your own
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_org_with(id));
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- memberships: read only (add_member / set_member_role / remove_member write)
create policy memberships_select on public.memberships
  for select to authenticated using (private.is_member(org_id));

-- artists: created through create_artist(); managers edit their own artists
create policy artists_select on public.artists
  for select to authenticated using (private.can_access_artist(id));
create policy artists_update on public.artists
  for update to authenticated
  using (private.can_manage_artist(id))
  with check (private.can_manage_artist(id));
create policy artists_delete on public.artists
  for delete to authenticated using (private.has_role(org_id, '{label_admin}'));

-- artist_members: read only (grant_artist_access / revoke_artist_access write)
create policy artist_members_select on public.artist_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_role(private.artist_org(artist_id), '{label_admin,compliance_legal}')
    or private.can_manage_artist(artist_id)
  );

-- tasks
create policy tasks_select on public.tasks
  for select to authenticated
  using (
    private.is_member(org_id)
    and (
      private.has_role(org_id, '{label_admin,compliance_legal}')
      or assigned_to = (select auth.uid())
      or created_by = (select auth.uid())
      or (artist_id is not null and private.can_access_artist(artist_id))
    )
  );
create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (
    private.is_member(org_id)
    and created_by = (select auth.uid())
    and source = 'manual'
    and (artist_id is null or private.can_access_artist(artist_id))
  );
create policy tasks_update on public.tasks
  for update to authenticated
  using (
    private.is_member(org_id)
    and (
      private.has_role(org_id, '{label_admin}')
      or assigned_to = (select auth.uid())
      or created_by = (select auth.uid())
      or (artist_id is not null and private.can_manage_artist(artist_id))
    )
  )
  with check (private.is_member(org_id));
create policy tasks_delete on public.tasks
  for delete to authenticated
  using (
    private.is_member(org_id)
    and (private.has_role(org_id, '{label_admin}') or created_by = (select auth.uid()))
  );

-- approvals: anyone on the label can ask; decide_approval() decides
create policy approvals_select on public.approvals
  for select to authenticated
  using (
    private.is_member(org_id)
    and (
      private.has_role(org_id, '{label_admin,compliance_legal}')
      or requested_by = (select auth.uid())
      or (artist_id is not null and private.can_manage_artist(artist_id))
    )
  );
create policy approvals_insert on public.approvals
  for insert to authenticated
  with check (
    private.is_member(org_id)
    and requested_by = (select auth.uid())
    and status = 'pending'
    and (artist_id is null or private.can_access_artist(artist_id))
  );

-- audit_log: admins and compliance read; triggers write
create policy audit_log_select on public.audit_log
  for select to authenticated
  using (private.has_role(org_id, '{label_admin,compliance_legal}'));

-- -----------------------------------------------------------------------------
-- 7. Table grants: nothing for anon; named columns for authenticated
-- -----------------------------------------------------------------------------
revoke all on public.organizations, public.profiles, public.memberships, public.artists,
              public.artist_members, public.tasks, public.approvals, public.audit_log
  from anon, authenticated;

grant select on public.organizations to authenticated;
grant update (name, base_currency, home_timezone) on public.organizations to authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, stage_name, phone) on public.profiles to authenticated;

grant select on public.memberships to authenticated;

grant select, delete on public.artists to authenticated;
grant update (name, is_label_brand, home_country) on public.artists to authenticated;

grant select on public.artist_members to authenticated;

grant select, delete on public.tasks to authenticated;
grant insert (org_id, artist_id, title, details, status, priority, due_at, assigned_to)
  on public.tasks to authenticated;
grant update (artist_id, title, details, status, priority, due_at, assigned_to)
  on public.tasks to authenticated;

grant select on public.approvals to authenticated;
grant insert (org_id, artist_id, kind, summary, payload) on public.approvals to authenticated;

grant select on public.audit_log to authenticated;

-- -----------------------------------------------------------------------------
-- 8. RPCs: the only way to change roles, artist access and approvals
-- -----------------------------------------------------------------------------
create or replace function public.create_organization(
  p_name text,
  p_slug text,
  p_base_currency text default 'USD',
  p_home_timezone text default 'UTC'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  insert into public.organizations (name, slug, base_currency, home_timezone, created_by)
  values (trim(p_name), lower(trim(p_slug)), upper(trim(p_base_currency)), trim(p_home_timezone), auth.uid())
  returning id into v_org;
  insert into public.memberships (org_id, user_id, role, created_by)
  values (v_org, auth.uid(), 'label_admin', auth.uid());
  return v_org;
exception
  when unique_violation then
    raise exception 'That short name is taken: pick another' using errcode = 'unique_violation';
end;
$$;

create or replace function public.add_member(p_org uuid, p_email text, p_role public.app_role)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  if not private.has_role(p_org, '{label_admin}') then
    raise exception 'Only a label admin can add people';
  end if;
  select u.id into v_user from auth.users u where lower(u.email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'No account with that email yet: ask them to open the app and sign in once';
  end if;
  if exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = v_user) then
    raise exception 'That person is already on the team';
  end if;
  insert into public.memberships (org_id, user_id, role, created_by)
  values (p_org, v_user, p_role, auth.uid());
  return v_user;
end;
$$;

create or replace function public.set_member_role(p_org uuid, p_user uuid, p_role public.app_role)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role(p_org, '{label_admin}') then
    raise exception 'Only a label admin can change roles';
  end if;
  perform 1 from public.memberships m where m.org_id = p_org for update;
  if p_role <> 'label_admin'
     and exists (select 1 from public.memberships m
                 where m.org_id = p_org and m.user_id = p_user and m.role = 'label_admin')
     and (select count(*) from public.memberships m
          where m.org_id = p_org and m.role = 'label_admin') = 1 then
    raise exception 'The label needs at least one admin';
  end if;
  update public.memberships m set role = p_role
  where m.org_id = p_org and m.user_id = p_user;
  if not found then
    raise exception 'That person is not on the team';
  end if;
end;
$$;

create or replace function public.remove_member(p_org uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role(p_org, '{label_admin}') then
    raise exception 'Only a label admin can remove people';
  end if;
  perform 1 from public.memberships m where m.org_id = p_org for update;
  if exists (select 1 from public.memberships m
             where m.org_id = p_org and m.user_id = p_user and m.role = 'label_admin')
     and (select count(*) from public.memberships m
          where m.org_id = p_org and m.role = 'label_admin') = 1 then
    raise exception 'The label needs at least one admin';
  end if;
  delete from public.memberships m where m.org_id = p_org and m.user_id = p_user;
  if not found then
    raise exception 'That person is not on the team';
  end if;
  delete from public.artist_members am
  using public.artists a
  where am.artist_id = a.id and a.org_id = p_org and am.user_id = p_user;
  update public.tasks t set assigned_to = null
  where t.org_id = p_org and t.assigned_to = p_user and t.status not in ('done', 'cancelled');
end;
$$;

create or replace function public.create_artist(
  p_org uuid,
  p_name text,
  p_is_label_brand boolean default false,
  p_home_country text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_artist uuid;
begin
  if not private.has_role(p_org, '{label_admin,artist_manager}') then
    raise exception 'Only label admins and artist managers can add artists';
  end if;
  begin
    insert into public.artists (org_id, name, is_label_brand, home_country, created_by)
    values (p_org, trim(p_name), coalesce(p_is_label_brand, false),
            nullif(upper(trim(p_home_country)), ''), auth.uid())
    returning id into v_artist;
  exception
    when unique_violation then
      raise exception 'An artist with that name is already on this label' using errcode = 'unique_violation';
  end;
  -- A manager who adds an artist manages them; admins already see everyone.
  if private.has_role(p_org, '{artist_manager}') then
    insert into public.artist_members (artist_id, user_id, relationship)
    values (v_artist, auth.uid(), 'manager');
  end if;
  return v_artist;
end;
$$;

create or replace function public.grant_artist_access(
  p_artist uuid, p_user uuid, p_relationship public.artist_relationship
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.artist_org(p_artist);
begin
  if v_org is null then
    raise exception 'Artist not found';
  end if;
  -- Admins grant any access; an artist's manager can add team members only.
  if not (private.has_role(v_org, '{label_admin}')
          or (p_relationship = 'team' and private.can_manage_artist(p_artist))) then
    raise exception 'You can''t give access to this artist';
  end if;
  if not private.user_in_org(v_org, p_user) then
    raise exception 'Add that person to the team first';
  end if;
  insert into public.artist_members (artist_id, user_id, relationship)
  values (p_artist, p_user, p_relationship)
  on conflict (artist_id, user_id) do update set relationship = excluded.relationship;
end;
$$;

create or replace function public.revoke_artist_access(p_artist uuid, p_user uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.artist_org(p_artist);
  v_rel public.artist_relationship;
begin
  select am.relationship into v_rel
  from public.artist_members am where am.artist_id = p_artist and am.user_id = p_user;
  if v_rel is null then
    raise exception 'That person has no access to this artist';
  end if;
  if not (private.has_role(v_org, '{label_admin}')
          or (v_rel = 'team' and private.can_manage_artist(p_artist))) then
    raise exception 'You can''t remove this access';
  end if;
  delete from public.artist_members am where am.artist_id = p_artist and am.user_id = p_user;
end;
$$;

create or replace function public.decide_approval(p_approval uuid, p_approve boolean, p_note text default null)
returns public.approval_status
language plpgsql security definer set search_path = '' as $$
declare
  v_row     public.approvals;
  v_status  public.approval_status :=
    case when p_approve then 'approved'::public.approval_status
         else 'rejected'::public.approval_status end;
begin
  select * into v_row from public.approvals a where a.id = p_approval for update;
  if not found then
    raise exception 'Approval not found';
  end if;
  if not (private.has_role(v_row.org_id, '{label_admin}')
          or (v_row.artist_id is not null and private.can_manage_artist(v_row.artist_id))) then
    raise exception 'You can''t decide this approval';
  end if;
  if v_row.status <> 'pending' then
    raise exception 'This approval was already decided';
  end if;
  update public.approvals a
  set status = v_status, decided_by = auth.uid(), decided_at = now(),
      decision_note = nullif(trim(p_note), '')
  where a.id = p_approval;
  return v_status;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Function privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public;
grant execute on function
  private.is_member(uuid),
  private.has_role(uuid, public.app_role[]),
  private.user_in_org(uuid, uuid),
  private.shares_org_with(uuid),
  private.artist_org(uuid),
  private.can_access_artist(uuid),
  private.can_manage_artist(uuid)
to authenticated, service_role;
grant execute on function private.verify_audit_chain(uuid) to service_role;

revoke execute on function
  public.create_organization(text, text, text, text),
  public.add_member(uuid, text, public.app_role),
  public.set_member_role(uuid, uuid, public.app_role),
  public.remove_member(uuid, uuid),
  public.create_artist(uuid, text, boolean, text),
  public.grant_artist_access(uuid, uuid, public.artist_relationship),
  public.revoke_artist_access(uuid, uuid),
  public.decide_approval(uuid, boolean, text)
from public, anon;
grant execute on function
  public.create_organization(text, text, text, text),
  public.add_member(uuid, text, public.app_role),
  public.set_member_role(uuid, uuid, public.app_role),
  public.remove_member(uuid, uuid),
  public.create_artist(uuid, text, boolean, text),
  public.grant_artist_access(uuid, uuid, public.artist_relationship),
  public.revoke_artist_access(uuid, uuid),
  public.decide_approval(uuid, boolean, text)
to authenticated;
