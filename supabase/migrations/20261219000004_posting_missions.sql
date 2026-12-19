-- =============================================================================
-- Fyba OS — Phase 4: the posting queue, and Phase 9: street-team missions
--
-- Posting: posts are written, approved by a person, and scheduled. The
-- accounts they go to are listed here, but connecting them (official sign-in
-- with Meta, Google, X and a TikTok-approved scheduler) and the worker that
-- publishes happen later; until then approved posts wait. One switch pauses
-- all posting, and the crisis switch does too. No access tokens live in these
-- tables.
--
-- Missions: tasks for the street team (share the snippet, request the song on
-- radio, put up posters), with proof and points. They run in the app now;
-- Discord can mirror them later.
-- =============================================================================

alter table public.org_controls
  add column posting_paused boolean not null default false;

create or replace function public.set_posting_paused(p_org uuid, p_paused boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role(p_org, '{label_admin,artist_manager}') then
    raise exception 'Only a label admin or manager can pause posting';
  end if;
  insert into public.org_controls (org_id, posting_paused) values (p_org, p_paused)
  on conflict (org_id) do update set posting_paused = excluded.posting_paused, updated_at = now();
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Social accounts (no tokens here)
-- -----------------------------------------------------------------------------
create table public.social_accounts (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  artist_id     uuid,
  platform      text not null check (platform in ('instagram', 'facebook', 'youtube', 'x', 'tiktok', 'whatsapp_channel')),
  handle        text not null check (char_length(handle) between 1 and 80),
  owner_note    text check (char_length(owner_note) <= 200),
  connection    text not null default 'not_connected' check (connection in ('not_connected', 'connected', 'needs_attention')),
  connected_at  timestamptz,
  created_at    timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete cascade,
  unique (org_id, platform, handle),
  unique (id, org_id)
);
comment on table public.social_accounts is 'Accounts posts go to. Connecting one happens through the platform''s official sign-in; tokens are kept server-side, never here.';

-- -----------------------------------------------------------------------------
-- 2. Posts
-- -----------------------------------------------------------------------------
create table public.posts (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  artist_id     uuid,
  release_id    uuid,
  caption       text not null default '' check (char_length(caption) <= 5000),
  media_url     text check (media_url ~ '^https://[^[:space:]]+$' and char_length(media_url) <= 1000),
  account_ids   uuid[] not null default '{}',
  scheduled_at  timestamptz,
  status        text not null default 'draft'
                  check (status in ('draft', 'approved', 'publishing', 'posted', 'failed', 'cancelled')),
  approved_by   uuid references auth.users (id) on delete set null,
  approved_at   timestamptz,
  posted_at     timestamptz,
  results       jsonb not null default '{}'::jsonb,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete cascade,
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete set null (release_id),
  check ((status = 'draft' or status = 'cancelled') or approved_at is not null)
);
comment on table public.posts is 'A post written, approved by a person and scheduled. Only the publishing worker moves it past approved.';
create index posts_org_time_idx on public.posts (org_id, scheduled_at);

create or replace function private.post_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status in ('approved', 'publishing', 'posted') and
     (new.caption, new.media_url, new.account_ids, new.scheduled_at) is distinct from (old.caption, old.media_url, old.account_ids, old.scheduled_at) then
    raise exception 'An approved post can''t change. Send it back to draft first.';
  end if;
  return new;
end;
$$;

create trigger posts_guard before update on public.posts for each row execute function private.post_guard();
create trigger posts_touch before update on public.posts for each row execute function private.touch_updated_at();
create trigger posts_audit after insert or update or delete on public.posts for each row execute function private.audit_row();
create trigger social_accounts_audit after insert or update or delete on public.social_accounts for each row execute function private.audit_row();

create or replace function public.approve_post(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_post public.posts;
begin
  select * into v_post from public.posts where id = p_post for update;
  if not found or not (private.has_role(v_post.org_id, '{label_admin}')
                       or (v_post.artist_id is not null and private.can_manage_artist(v_post.artist_id))) then
    raise exception 'Only a label admin or the artist''s manager can approve posts';
  end if;
  if private.in_crisis(v_post.org_id) then
    raise exception 'Crisis mode is on. Nothing can be approved until it''s off.';
  end if;
  if v_post.status <> 'draft' then
    raise exception 'Only a draft can be approved';
  end if;
  if nullif(trim(v_post.caption), '') is null and v_post.media_url is null then
    raise exception 'Write the caption or add the video first';
  end if;
  if cardinality(v_post.account_ids) = 0 then
    raise exception 'Pick where it goes';
  end if;
  if v_post.scheduled_at is null or v_post.scheduled_at < now() - interval '5 minutes' then
    raise exception 'Pick a time in the future';
  end if;
  if exists (select 1 from unnest(v_post.account_ids) a(id)
             where not exists (select 1 from public.social_accounts s where s.id = a.id and s.org_id = v_post.org_id)) then
    raise exception 'One of those accounts isn''t on this label';
  end if;
  update public.posts set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_post;
end;
$$;

create or replace function public.unapprove_post(p_post uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_post public.posts;
begin
  select * into v_post from public.posts where id = p_post for update;
  if not found or not (private.has_role(v_post.org_id, '{label_admin}')
                       or (v_post.artist_id is not null and private.can_manage_artist(v_post.artist_id))) then
    raise exception 'Only a label admin or the artist''s manager can change approved posts';
  end if;
  if v_post.status <> 'approved' then
    raise exception 'Only an approved post that hasn''t gone out can go back to draft';
  end if;
  update public.posts set status = 'draft', approved_by = null, approved_at = null where id = p_post;
end;
$$;

-- What the publishing worker may send now: approved, due, and not paused.
create or replace view public.posts_due with (security_invoker = true) as
select p.*
from public.posts p
left join public.org_controls c on c.org_id = p.org_id
where p.status = 'approved' and p.scheduled_at <= now()
  and not coalesce(c.posting_paused, false) and not coalesce(c.crisis_on, false);

-- -----------------------------------------------------------------------------
-- 3. Missions
-- -----------------------------------------------------------------------------
create table public.missions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  artist_id   uuid,
  release_id  uuid,
  title       text not null check (char_length(title) between 1 and 160),
  details     text check (char_length(details) <= 2000),
  points      int not null default 10 check (points between 1 and 1000),
  due_at      timestamptz,
  open        boolean not null default true,
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete cascade,
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete set null (release_id),
  unique (id, org_id)
);
comment on table public.missions is 'A task for the street team, with points for proof that it was done.';

create table public.mission_entries (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  mission_id  uuid not null,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  proof_url   text check (proof_url ~ '^https://[^[:space:]]+$' and char_length(proof_url) <= 1000),
  proof_note  text check (char_length(proof_note) <= 1000),
  status      text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected')),
  points      int not null default 0,
  decided_by  uuid references auth.users (id) on delete set null,
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  foreign key (mission_id, org_id) references public.missions (id, org_id) on delete cascade,
  unique (mission_id, user_id),
  check (proof_url is not null or proof_note is not null)
);

create or replace function public.decide_mission_entry(p_entry uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_entry   public.mission_entries;
  v_points  int;
begin
  select * into v_entry from public.mission_entries where id = p_entry for update;
  if not found or not private.has_role(v_entry.org_id, '{label_admin,artist_manager}') then
    raise exception 'Only a label admin or manager can check missions';
  end if;
  if v_entry.user_id = auth.uid() then
    raise exception 'Someone else has to check your own entry';
  end if;
  select m.points into v_points from public.missions m where m.id = v_entry.mission_id;
  update public.mission_entries
  set status = case when p_approve then 'approved' else 'rejected' end,
      points = case when p_approve then v_points else 0 end,
      decided_by = auth.uid(), decided_at = now()
  where id = p_entry;
end;
$$;

create trigger missions_audit after insert or update or delete on public.missions for each row execute function private.audit_row();
create trigger mission_entries_audit after insert or update or delete on public.mission_entries for each row execute function private.audit_row();

-- -----------------------------------------------------------------------------
-- 4. Row-level security
-- -----------------------------------------------------------------------------
alter table public.social_accounts enable row level security;
alter table public.posts           enable row level security;
alter table public.missions        enable row level security;
alter table public.mission_entries enable row level security;

create policy social_accounts_select on public.social_accounts for select to authenticated
  using (private.has_role(org_id, '{label_admin,artist_manager,compliance_legal}') or (artist_id is not null and private.can_access_artist(artist_id)));
create policy social_accounts_write on public.social_accounts for all to authenticated
  using (private.has_role(org_id, '{label_admin}') or (artist_id is not null and private.can_manage_artist(artist_id)))
  with check (private.has_role(org_id, '{label_admin}') or (artist_id is not null and private.can_manage_artist(artist_id)));

create policy posts_select on public.posts for select to authenticated
  using (private.has_role(org_id, '{label_admin,compliance_legal}') or (artist_id is not null and private.can_access_artist(artist_id)
         and not private.has_role(org_id, '{street_team}')));
create policy posts_insert on public.posts for insert to authenticated
  with check (status = 'draft' and (private.has_role(org_id, '{label_admin}') or (artist_id is not null and private.can_manage_artist(artist_id))));
create policy posts_update on public.posts for update to authenticated
  using (private.has_role(org_id, '{label_admin}') or (artist_id is not null and private.can_manage_artist(artist_id)))
  with check (private.has_role(org_id, '{label_admin}') or (artist_id is not null and private.can_manage_artist(artist_id)));
create policy posts_delete on public.posts for delete to authenticated
  using (status in ('draft', 'cancelled') and (private.has_role(org_id, '{label_admin}') or (artist_id is not null and private.can_manage_artist(artist_id))));

create policy missions_select on public.missions for select to authenticated using (private.is_member(org_id));
create policy missions_write on public.missions for all to authenticated
  using (private.has_role(org_id, '{label_admin,artist_manager}')) with check (private.has_role(org_id, '{label_admin,artist_manager}'));

create policy mission_entries_select on public.mission_entries for select to authenticated
  using (user_id = (select auth.uid()) or private.has_role(org_id, '{label_admin,artist_manager,compliance_legal}'));
create policy mission_entries_insert on public.mission_entries for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_member(org_id)
              and exists (select 1 from public.missions m where m.id = mission_id and m.org_id = org_id and m.open
                          and (m.due_at is null or m.due_at > now())));
create policy mission_entries_update on public.mission_entries for update to authenticated
  using (user_id = (select auth.uid()) and status = 'submitted') with check (user_id = (select auth.uid()) and status = 'submitted');

revoke all on public.social_accounts, public.posts, public.posts_due, public.missions, public.mission_entries from anon, authenticated;

grant select, delete on public.social_accounts to authenticated;
grant insert (org_id, artist_id, platform, handle, owner_note) on public.social_accounts to authenticated;
grant update (handle, owner_note) on public.social_accounts to authenticated;

grant select, delete on public.posts to authenticated;
grant insert (org_id, artist_id, release_id, caption, media_url, account_ids, scheduled_at) on public.posts to authenticated;
grant update (artist_id, release_id, caption, media_url, account_ids, scheduled_at) on public.posts to authenticated;

grant select, delete on public.missions to authenticated;
grant insert (org_id, artist_id, release_id, title, details, points, due_at) on public.missions to authenticated;
grant update (title, details, points, due_at, open) on public.missions to authenticated;

grant select on public.mission_entries to authenticated;
grant insert (org_id, mission_id, proof_url, proof_note) on public.mission_entries to authenticated;
grant update (proof_url, proof_note) on public.mission_entries to authenticated;

-- The leaderboard: approved points per person this label.
create or replace function public.mission_leaderboard(p_org uuid) returns table (user_id uuid, points bigint, done bigint)
language sql stable security definer set search_path = '' as $$
  select e.user_id, sum(e.points)::bigint, count(*)::bigint
  from public.mission_entries e
  where e.org_id = p_org and e.status = 'approved' and private.is_member(p_org)
  group by e.user_id
  order by 2 desc
  limit 50
$$;

revoke execute on function private.post_guard() from public;
revoke execute on function
  public.set_posting_paused(uuid, boolean), public.approve_post(uuid), public.unapprove_post(uuid),
  public.decide_mission_entry(uuid, boolean), public.mission_leaderboard(uuid)
from public, anon;
grant execute on function
  public.set_posting_paused(uuid, boolean), public.approve_post(uuid), public.unapprove_post(uuid),
  public.decide_mission_entry(uuid, boolean), public.mission_leaderboard(uuid)
to authenticated;
