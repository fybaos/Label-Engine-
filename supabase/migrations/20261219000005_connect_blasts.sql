-- =============================================================================
-- Fyba OS — connecting accounts, and email to fans
--
-- Connecting: an account (Instagram, Facebook, YouTube, X, TikTok, Discord) is
-- linked through the platform's own sign-in. The app asks the database for a
-- one-time "state" (connect_begin), the platform sends the person back to the
-- worker with it, and the worker stores the access it was given
-- (connect_finish). Tokens arrive already encrypted by the worker with a key
-- the database never sees, and they live in the private schema, where no app
-- user can read them. Fyba OS never asks for or keeps a password.
--
-- Accounts also say what kind of page they are (yours, an artist's, a brand,
-- meme or fan page, one you only look after) and where monetization stands.
--
-- Email to fans: a blast is written in the app and sent by the worker through
-- the label's email provider, only to fans who agreed and haven't left. Every
-- email carries its fan's own unsubscribe link, which works without signing in.
-- The crisis switch stops blasts as it stops posting.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Accounts: Discord, kind of page, monetization, and who is connected
-- -----------------------------------------------------------------------------
alter table public.social_accounts drop constraint social_accounts_platform_check;
alter table public.social_accounts add constraint social_accounts_platform_check
  check (platform in ('instagram', 'facebook', 'youtube', 'x', 'tiktok', 'whatsapp_channel', 'discord'));

alter table public.social_accounts
  add column kind text not null default 'own'
    check (kind in ('own', 'artist', 'brand', 'meme', 'fan', 'managed')),
  add column monetization text not null default 'not_checked'
    check (monetization in ('not_checked', 'not_eligible', 'working_on_it', 'on')),
  add column external_name text check (char_length(external_name) <= 200),
  add column external_id text check (char_length(external_id) <= 200);
comment on column public.social_accounts.external_name is 'The name the platform gave when the account was connected.';

grant insert (kind, monetization) on public.social_accounts to authenticated;
grant update (kind, monetization) on public.social_accounts to authenticated;

-- Where the platform's sign-in left its access. Encrypted by the worker; only
-- the worker (with its key) can read it, and no app user can select it.
create table private.account_tokens (
  account_id     uuid primary key references public.social_accounts (id) on delete cascade,
  org_id         uuid not null,
  platform       text not null,
  token_enc      text not null check (char_length(token_enc) <= 8000),
  refresh_enc    text check (char_length(refresh_enc) <= 8000),
  scopes         text check (char_length(scopes) <= 2000),
  expires_at     timestamptz,
  updated_at     timestamptz not null default now()
);

create table private.connect_states (
  state_hash   text primary key,
  account_id   uuid not null references public.social_accounts (id) on delete cascade,
  platform     text not null,
  user_id      uuid not null,
  created_at   timestamptz not null default now(),
  used_at      timestamptz
);

revoke all on private.account_tokens, private.connect_states from public, anon, authenticated;

create or replace function private.can_manage_account(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.social_accounts s
    where s.id = p_account
      and (private.has_role(s.org_id, '{label_admin}')
           or (s.artist_id is not null and private.can_manage_artist(s.artist_id)))
  )
$$;

-- Start a sign-in: a fresh one-time state, good for 15 minutes.
create or replace function public.connect_begin(p_account uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_account public.social_accounts;
  v_state   text;
begin
  select * into v_account from public.social_accounts where id = p_account;
  if not found or not private.can_manage_account(p_account) then
    raise exception 'Only a label admin or the artist''s manager can connect this account';
  end if;
  if v_account.platform = 'whatsapp_channel' then
    raise exception 'WhatsApp Channels have no sign-in for apps. Post to them from your phone.';
  end if;
  delete from private.connect_states where created_at < now() - interval '1 day';
  v_state := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into private.connect_states (state_hash, account_id, platform, user_id)
  values (encode(sha256(convert_to(v_state, 'UTF8')), 'hex'), p_account, v_account.platform, auth.uid());
  return v_state;
end;
$$;

-- Finish a sign-in. Called by the worker (signed out) with the state the
-- platform sent back; the state is the key, and it works once.
create or replace function public.connect_finish(
  p_state text, p_platform text, p_external_id text, p_external_name text,
  p_token_enc text, p_refresh_enc text, p_expires_at timestamptz, p_scopes text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_row private.connect_states;
  v_org uuid;
begin
  if p_state is null or char_length(p_state) > 200 or nullif(p_token_enc, '') is null then
    raise exception 'That sign-in can''t be finished';
  end if;
  select * into v_row from private.connect_states
  where state_hash = encode(sha256(convert_to(p_state, 'UTF8')), 'hex')
  for update;
  if not found or v_row.used_at is not null or v_row.created_at < now() - interval '15 minutes'
     or v_row.platform <> p_platform then
    raise exception 'That sign-in has expired. Start it again from the app.';
  end if;
  update private.connect_states set used_at = now() where state_hash = v_row.state_hash;

  update public.social_accounts
  set connection = 'connected', connected_at = now(),
      external_id = left(p_external_id, 200), external_name = left(p_external_name, 200)
  where id = v_row.account_id
  returning org_id into v_org;

  insert into private.account_tokens (account_id, org_id, platform, token_enc, refresh_enc, scopes, expires_at)
  values (v_row.account_id, v_org, v_row.platform, p_token_enc, p_refresh_enc, left(p_scopes, 2000), p_expires_at)
  on conflict (account_id) do update
    set token_enc = excluded.token_enc, refresh_enc = excluded.refresh_enc, scopes = excluded.scopes,
        expires_at = excluded.expires_at, updated_at = now();
  return v_row.account_id;
end;
$$;

create or replace function public.disconnect_account(p_account uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_manage_account(p_account) then
    raise exception 'Only a label admin or the artist''s manager can disconnect this account';
  end if;
  delete from private.account_tokens where account_id = p_account;
  update public.social_accounts
  set connection = 'not_connected', connected_at = null, external_id = null, external_name = null
  where id = p_account;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Email to fans
-- -----------------------------------------------------------------------------
alter table public.fans add column unsub_token uuid not null default gen_random_uuid();
create unique index fans_unsub_token_idx on public.fans (unsub_token);

create table public.fan_blasts (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  artist_id    uuid not null,
  release_id   uuid,
  subject      text not null check (char_length(subject) between 1 and 150),
  body         text not null check (char_length(body) between 1 and 10000),
  countries    text[] not null default '{}' check (cardinality(countries) <= 60),
  status       text not null default 'draft' check (status in ('draft', 'sending', 'sent', 'failed')),
  sent_count   int not null default 0,
  failed_count int not null default 0,
  error        text check (char_length(error) <= 500),
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  sent_at      timestamptz,
  foreign key (artist_id, org_id) references public.artists (id, org_id) on delete cascade,
  foreign key (release_id, org_id) references public.releases (id, org_id) on delete set null (release_id)
);
comment on table public.fan_blasts is 'An email to an artist''s fans. Only fans who agreed and haven''t unsubscribed get it.';
create index fan_blasts_org_idx on public.fan_blasts (org_id, created_at desc);

create or replace function private.blast_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'draft' and (new.subject, new.body, new.countries, new.artist_id)
                              is distinct from (old.subject, old.body, old.countries, old.artist_id) then
    raise exception 'A blast that has gone out can''t change. Write a new one.';
  end if;
  return new;
end;
$$;
create trigger fan_blasts_guard before update on public.fan_blasts for each row execute function private.blast_guard();
create trigger fan_blasts_touch before update on public.fan_blasts for each row execute function private.touch_updated_at();
create trigger fan_blasts_audit after insert or update or delete on public.fan_blasts for each row execute function private.audit_row();

alter table public.fan_blasts enable row level security;
create policy fan_blasts_select on public.fan_blasts for select to authenticated
  using (private.has_role(org_id, '{label_admin,compliance_legal}') or private.can_manage_artist(artist_id));
create policy fan_blasts_insert on public.fan_blasts for insert to authenticated
  with check (status = 'draft' and private.can_manage_artist(artist_id));
create policy fan_blasts_update on public.fan_blasts for update to authenticated
  using (status = 'draft' and private.can_manage_artist(artist_id))
  with check (status = 'draft' and private.can_manage_artist(artist_id));
create policy fan_blasts_delete on public.fan_blasts for delete to authenticated
  using (status = 'draft' and private.can_manage_artist(artist_id));

revoke all on public.fan_blasts from anon, authenticated;
grant select, delete on public.fan_blasts to authenticated;
grant insert (org_id, artist_id, release_id, subject, body, countries) on public.fan_blasts to authenticated;
grant update (artist_id, release_id, subject, body, countries) on public.fan_blasts to authenticated;

-- How many fans a blast would reach right now.
create or replace function public.blast_audience(p_artist uuid, p_countries text[]) returns int
language sql stable security definer set search_path = '' as $$
  select case when private.can_manage_artist(p_artist) then
    (select count(*)::int from public.fans f
     where f.artist_id = p_artist and f.unsubscribed_at is null
       and (cardinality(coalesce(p_countries, '{}')) = 0 or f.country = any (p_countries)))
  else 0 end
$$;

-- The worker sends a blast as the person who pressed Send: this hands it the
-- list once and marks the blast as going out, so it can't be sent twice.
create or replace function public.blast_claim(p_blast uuid)
returns table (email text, name text, unsub_token uuid, artist_name text)
language plpgsql security definer set search_path = '' as $$
declare
  v_blast public.fan_blasts;
begin
  select * into v_blast from public.fan_blasts where id = p_blast for update;
  if not found or not private.can_manage_artist(v_blast.artist_id) then
    raise exception 'Only a label admin or the artist''s manager can send this';
  end if;
  if private.in_crisis(v_blast.org_id) then
    raise exception 'Crisis mode is on. Nothing goes out until it''s off.';
  end if;
  if v_blast.status <> 'draft' then
    raise exception 'This blast has already gone out';
  end if;
  update public.fan_blasts set status = 'sending' where id = p_blast;
  return query
    select f.email, f.name, f.unsub_token, a.name
    from public.fans f
    join public.artists a on a.id = f.artist_id
    where f.artist_id = v_blast.artist_id and f.unsubscribed_at is null
      and (cardinality(v_blast.countries) = 0 or f.country = any (v_blast.countries))
    order by f.created_at
    limit 20000;
end;
$$;

create or replace function public.blast_finish(p_blast uuid, p_sent int, p_failed int, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_blast public.fan_blasts;
begin
  select * into v_blast from public.fan_blasts where id = p_blast for update;
  if not found or not private.can_manage_artist(v_blast.artist_id) then
    raise exception 'Only a label admin or the artist''s manager can update this';
  end if;
  if v_blast.status <> 'sending' then
    raise exception 'This blast isn''t going out';
  end if;
  update public.fan_blasts
  set status = case when greatest(p_sent, 0) = 0 and greatest(p_failed, 0) > 0 then 'failed' else 'sent' end,
      sent_count = greatest(p_sent, 0), failed_count = greatest(p_failed, 0),
      error = left(p_error, 500), sent_at = now()
  where id = p_blast;
end;
$$;

-- The fan's own link: no sign-in, the token is the key.
create or replace function public.fan_unsubscribe(p_token uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_artist text;
begin
  update public.fans f set unsubscribed_at = coalesce(f.unsubscribed_at, now())
  where f.unsub_token = p_token
  returning (select a.name from public.artists a where a.id = f.artist_id) into v_artist;
  return v_artist;
end;
$$;

revoke execute on function
  private.can_manage_account(uuid), private.blast_guard(),
  public.connect_begin(uuid), public.connect_finish(text, text, text, text, text, text, timestamptz, text),
  public.disconnect_account(uuid), public.blast_audience(uuid, text[]), public.blast_claim(uuid),
  public.blast_finish(uuid, int, int, text), public.fan_unsubscribe(uuid)
from public, anon, authenticated;

grant execute on function private.can_manage_account(uuid) to authenticated;
grant execute on function
  public.connect_begin(uuid), public.disconnect_account(uuid), public.blast_audience(uuid, text[]),
  public.blast_claim(uuid), public.blast_finish(uuid, int, int, text)
to authenticated;
grant execute on function
  public.connect_finish(text, text, text, text, text, text, timestamptz, text), public.fan_unsubscribe(uuid)
to anon, authenticated;
