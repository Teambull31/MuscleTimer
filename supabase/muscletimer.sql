-- MuscleTimer: accounts, sync and coach sharing. Only this schema belongs to MuscleTimer.
create schema muscletimer;

-- One row per session or weigh-in. Empty data means "deleted": the row stays so that other devices learn it.
create table muscletimer.documents (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('session', 'weight')),
  key text not null check (char_length(key) between 1 and 40),
  at bigint not null check (at > 0),
  data jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 65536),
  primary key (user_id, kind, key)
);

create table muscletimer.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40)
);

create table muscletimer.links (
  coach_id uuid not null references auth.users (id) on delete cascade,
  athlete_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (coach_id, athlete_id),
  check (coach_id <> athlete_id)
);
create index links_athlete on muscletimer.links (athlete_id);

create table muscletimer.codes (
  code text primary key,
  coach_id uuid not null unique references auth.users (id) on delete cascade,
  expires_at timestamptz not null
);

alter table muscletimer.documents enable row level security;
alter table muscletimer.profiles enable row level security;
alter table muscletimer.links enable row level security;
alter table muscletimer.codes enable row level security; -- no policy: only the functions below read it

create policy "documents: read own" on muscletimer.documents for select to authenticated
  using (user_id = (select auth.uid()));
create policy "documents: coach reads" on muscletimer.documents for select to authenticated
  using (kind in ('session', 'weight') and data is not null
    and user_id in (select l.athlete_id from muscletimer.links l where l.coach_id = (select auth.uid())));
create policy "documents: add own" on muscletimer.documents for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "documents: change own" on muscletimer.documents for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "profiles: read own and linked" on muscletimer.profiles for select to authenticated
  using (user_id = (select auth.uid()) or exists (
    select 1 from muscletimer.links l
    where (l.coach_id = (select auth.uid()) and l.athlete_id = profiles.user_id)
       or (l.athlete_id = (select auth.uid()) and l.coach_id = profiles.user_id)));
create policy "profiles: add own" on muscletimer.profiles for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "profiles: change own" on muscletimer.profiles for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "links: read" on muscletimer.links for select to authenticated
  using ((select auth.uid()) in (coach_id, athlete_id));
create policy "links: stop" on muscletimer.links for delete to authenticated
  using ((select auth.uid()) in (coach_id, athlete_id));

-- The newest version wins, whatever the order in which phones send theirs.
create function muscletimer.keep_newest() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.at <= old.at then return null; end if;
  return new;
end $$;
create trigger keep_newest before update on muscletimer.documents
  for each row execute function muscletimer.keep_newest();

-- Coach side: a new code replaces the previous one. 32 symbols, so 5 bits per random byte, without bias.
create function muscletimer.create_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  random bytea := extensions.gen_random_bytes(8);
  result text := '';
begin
  if me is null then raise exception 'login required' using errcode = '42501'; end if;
  for i in 0..7 loop
    result := result || substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', (get_byte(random, i) & 31) + 1, 1);
  end loop;
  insert into muscletimer.codes (code, coach_id, expires_at) values (result, me, now() + interval '24 hours')
    on conflict (coach_id) do update set code = excluded.code, expires_at = excluded.expires_at;
  return result;
end $$;

-- Coached side: this call is the consent. Unknown, expired, used or own code: same error, and the code is kept.
create function muscletimer.accept_code(code text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  coach uuid;
begin
  if me is null then raise exception 'login required' using errcode = '42501'; end if;
  delete from muscletimer.codes c
    where c.code = upper(regexp_replace(accept_code.code, '[^0-9A-Za-z]', '', 'g')) and c.expires_at > now()
    returning c.coach_id into coach;
  if coach is null or coach = me then raise exception 'invalid code' using errcode = '22023'; end if;
  insert into muscletimer.links (coach_id, athlete_id) values (coach, me) on conflict do nothing;
end $$;

-- Nothing for "anon": without a login the API answers with an error, never with an empty list.
revoke all on all functions in schema muscletimer from public;
grant usage on schema muscletimer to authenticated;
grant select, insert, update on muscletimer.documents, muscletimer.profiles to authenticated;
grant select, delete on muscletimer.links to authenticated;
grant execute on function muscletimer.create_code(), muscletimer.accept_code(text) to authenticated;
