-- Rights of the muscletimer schema. Run inside "begin; … rollback;": nothing stays in the project.
create function pg_temp.login(who uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.fails(command text, expected text) returns void language plpgsql as $$
begin
  begin execute command;
  exception when others then
    if sqlstate = expected then return; end if;
    raise exception 'expected %, got % (%) for: %', expected, sqlstate, sqlerrm, command;
  end;
  raise exception 'accepted, but should fail with %: %', expected, command;
end $$;

do $$
declare
  coach constant uuid := '00000000-0000-4000-8000-00000000000a';
  athlete constant uuid := '00000000-0000-4000-8000-00000000000b';
  other constant uuid := '00000000-0000-4000-8000-00000000000c';
  first_code text;
  used_code text;
begin
  insert into auth.users (id, email) values (coach, 'a@example.com'), (athlete, 'b@example.com'), (other, 'c@example.com');

  -- the athlete writes their own rows; the newest version wins
  perform pg_temp.login(athlete);
  insert into muscletimer.profiles values (athlete, 'Alex');
  insert into muscletimer.documents values
    (athlete, 'session', '2026-01-01T10:00:00.000Z', 100, '{"exercises": []}'),
    (athlete, 'session', '2026-01-02T10:00:00.000Z', 100, null),
    (athlete, 'weight', '2026-01-01', 100, '{"kg": 82.4}');
  update muscletimer.documents set at = 100, data = '{"kg": 1}' where kind = 'weight';
  assert (select data->>'kg' from muscletimer.documents where kind = 'weight') = '82.4', 'a version of the same age must be ignored';
  update muscletimer.documents set at = 101, data = '{"kg": 82}' where kind = 'weight';
  assert (select data->>'kg' from muscletimer.documents where kind = 'weight') = '82', 'a newer version must win';
  perform pg_temp.fails(format('insert into muscletimer.documents values (%L, ''session'', ''big'', 1, jsonb_build_object(''notes'', repeat(''x'', 65536)))', athlete), '23514');
  perform pg_temp.fails('delete from muscletimer.documents where true', '42501');

  -- a code links two accounts, once
  perform pg_temp.login(coach);
  insert into muscletimer.profiles values (coach, 'Sam');
  assert (select count(*) from muscletimer.documents) = 0, 'no link yet: the coach sees nothing';
  first_code := muscletimer.create_code();
  used_code := muscletimer.create_code();
  assert used_code ~ '^[2-9A-HJ-NP-Z]{8}$', 'code format';
  perform pg_temp.fails(format('select muscletimer.accept_code(%L)', used_code), '22023'); -- own code
  perform pg_temp.fails('select * from muscletimer.codes', '42501');
  perform pg_temp.fails(format('insert into muscletimer.links (coach_id, athlete_id) values (%L, %L)', coach, athlete), '42501');

  perform pg_temp.login(athlete);
  perform pg_temp.fails(format('select muscletimer.accept_code(%L)', first_code), '22023'); -- replaced
  perform muscletimer.accept_code(lower(left(used_code, 4)) || '-' || right(used_code, 4));
  assert (select name from muscletimer.profiles where user_id = coach) = 'Sam', 'the athlete reads the first name of the coach';

  perform pg_temp.login(other);
  perform pg_temp.fails(format('select muscletimer.accept_code(%L)', used_code), '22023'); -- already used
  assert (select count(*) from muscletimer.documents) + (select count(*) from muscletimer.profiles) + (select count(*) from muscletimer.links) = 0, 'a third account sees nothing';

  -- the coach reads what is not deleted, and writes nothing
  perform pg_temp.login(coach);
  assert (select count(*) from muscletimer.documents) = 2, 'one session and one weight, not the deleted session';
  assert (select name from muscletimer.profiles where user_id = athlete) = 'Alex', 'the coach reads the first name of the athlete';
  perform pg_temp.fails(format('insert into muscletimer.documents values (%L, ''session'', ''x'', 1, ''{}'')', athlete), '42501');
  update muscletimer.documents set at = 999, data = null where user_id = athlete;
  update muscletimer.profiles set name = 'Pirate' where user_id = athlete;

  reset role;
  assert (select max(at) from muscletimer.documents) = 101, 'the coach changed nothing';
  assert (select name from muscletimer.profiles where user_id = athlete) = 'Alex', 'the coach renamed nobody';
  alter table muscletimer.documents drop constraint documents_kind_check;
  insert into muscletimer.documents values (athlete, 'note', 'x', 1, '{}');
  insert into muscletimer.codes values ('EXPIRED2', coach, now() - interval '1 second');

  perform pg_temp.login(coach);
  assert (select count(*) from muscletimer.documents) = 2, 'a future kind of document stays private';
  perform pg_temp.login(athlete);
  perform pg_temp.fails('select muscletimer.accept_code(''EXPIRED2'')', '22023');

  -- the athlete stops sharing: the very next request of the coach is empty
  delete from muscletimer.links where coach_id = coach;
  perform pg_temp.login(coach);
  assert (select count(*) from muscletimer.documents) + (select count(*) from muscletimer.links) = 0, 'sharing stopped';
  assert (select count(*) from muscletimer.profiles) = 1, 'the first name is hidden too';

  -- without a login: an error, not an empty list
  perform set_config('role', 'anon', true), set_config('request.jwt.claims', '', true);
  perform pg_temp.fails('select * from muscletimer.documents', '42501');
  perform pg_temp.fails('select * from muscletimer.profiles', '42501');
  perform pg_temp.fails('select * from muscletimer.links', '42501');
  perform pg_temp.fails('select muscletimer.create_code()', '42501');
  perform pg_temp.fails('select muscletimer.accept_code(''EXPIRED2'')', '42501');
  reset role;
  assert not has_schema_privilege('anon', 'muscletimer', 'usage')
     and not has_function_privilege('anon', 'muscletimer.create_code()', 'execute')
     and not has_function_privilege('anon', 'muscletimer.accept_code(text)', 'execute'), 'nothing is granted to anon';

  -- deleting an account deletes its rows
  insert into muscletimer.links values (coach, athlete);
  delete from auth.users where id in (coach, athlete, other);
  assert (select count(*) from muscletimer.documents) + (select count(*) from muscletimer.profiles)
       + (select count(*) from muscletimer.links) + (select count(*) from muscletimer.codes) = 0, 'an account leaves nothing behind';
end $$;
