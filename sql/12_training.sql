-- =====================================================================
-- RUCHI BUDS APP · Training copy
-- File: 12_training.sql · Version 1.0 · 28-Nov-2026
--
-- What this file sets up:
--   A separate TRAINING COPY of the app, where anyone can practise at
--   any time, also after go-live, without touching the real books.
--   - The training copy is a second free Supabase project (the same one
--     the module 9 restore drill uses). It holds the DEMO data of every
--     module and stays in training mode for good.
--   - The app's Training button opens it; "Back to real books" returns.
--   - Clear my practice: each person deletes the entries they made
--     themselves. Other people's practice and the DEMO records stay.
--   - Reset training copy (Directors and the FC): everything goes back
--     to the fresh start, the DEMO data as it was set up.
--   - Make this the fresh start (Directors and the FC): the training
--     copy as it is now becomes the state that Reset goes back to.
--   - The Apps Script copies the real app's users and categories into
--     the training copy every hour, so new staff can practise at once.
--   - The restore drill still runs in the training copy: the Apps Script
--     puts the training data back straight after the check.
--
-- Run it in BOTH projects:
--   - the real (live) project: after 01 to 10 (and 11 if you have it).
--     Nothing changes in the real books; it only lets the app ask
--     "is this the training copy?";
--   - the training project: after 01 to 10 (and 11). Then run, once, in
--     that project's SQL Editor:  select rb_mark_training_copy();
-- It is safe to run again. If an earlier file is ever run again, run the
-- later files again straight after it, in order, ending with this one.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Right, and the two tables the training copy keeps for itself
-- ---------------------------------------------------------------------

-- New right: reset the training copy. Given to no category: Directors
-- and the FC always have every right.
insert into powers (code, name, description, sort) values
  ('training_reset', 'Reset the training copy', 'Put the training copy back to its fresh start, or make the training copy as it is now the fresh start', 125)
on conflict (code) do update set name = excluded.name, description = excluded.description, sort = excluded.sort;
insert into permissions (code, kind, power_code, sort) values ('power.training_reset', 'power', 'training_reset', 10125)
on conflict (code) do nothing;

-- One row, only in the training project. Empty in the real project.
create table if not exists training_copy (
  id              int primary key default 1 check (id = 1),
  marked_at       timestamptz not null default now(),
  clean_saved_at  timestamptz,
  clean_saved_by  uuid,
  users_synced_at timestamptz,
  users_synced    int
);
-- The fresh start: every table's rows, as Reset puts them back.
create table if not exists training_clean (
  tbl  text not null,
  seq  int not null,
  rows jsonb not null,
  primary key (tbl, seq)
);
alter table training_copy enable row level security;
alter table training_clean enable row level security;
revoke all on training_copy, training_clean from anon, authenticated;

-- Backups and restores leave these two tables alone, so the restore
-- drill and a restore never wipe the training copy's own record
-- (replaces the version in 09_backup.sql).
create or replace function rb_rs_internal(p_table text)
returns boolean language sql immutable as $$
  select p_table in ('restore_jobs', 'restore_chunks', 'training_copy', 'training_clean')
$$;

create or replace function rb_is_training_copy()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from training_copy)
$$;

-- People: kept as they are by Reset (the Apps Script keeps them in step
-- with the real app).
create or replace function rb_tr_people(p_table text)
returns boolean language sql immutable as $$
  select p_table in ('user_categories', 'category_access', 'app_users', 'user_access_overrides', 'password_reset_requests')
$$;

-- Tables whose rows "Clear my practice" never deletes: settings,
-- numbering, the chart's set-up, people, the catalogue and the logs.
create or replace function rb_tr_fixed(p_table text)
returns boolean language sql immutable as $$
  select rb_rs_internal(p_table) or rb_rs_keep(p_table) or rb_rs_append(p_table) or rb_tr_people(p_table)
      or p_table in ('app_settings', 'doc_counters', 'entities', 'posting_rules', 'periods')
$$;

create or replace function rb_tr_tables()
returns setof text language sql stable security definer set search_path = public as $$
  select table_name::text from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE' and table_name not like 't\_%'
  order by 1
$$;

-- In the training copy, every row records who made it (practice_by), so
-- "Clear my practice" can find each person's own entries. Rows made by
-- the SQL files (the DEMO data) have none.
create or replace function rb_tr_add_owner_cols()
returns int language plpgsql security definer set search_path = public as $$
declare t text; n int := 0;
begin
  for t in select x from rb_tr_tables() x where not rb_tr_fixed(x) loop
    if not exists (select 1 from information_schema.columns
                   where table_schema = 'public' and table_name = t and column_name = 'practice_by') then
      execute format('alter table %I add column practice_by uuid default rb_current_user_id()', t);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 2. Guards: the training copy stays in training mode and keeps its DEMO people
-- ---------------------------------------------------------------------

create or replace function rb_tr_guard_settings()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if rb_is_training_copy() and old.training_mode and not new.training_mode then
    raise exception 'This is the training copy. It stays in training mode. Go live in the real app.';
  end if;
  return new;
end $$;
drop trigger if exists rb_tr_guard_settings on app_settings;
create trigger rb_tr_guard_settings before update on app_settings
  for each row execute function rb_tr_guard_settings();

create or replace function rb_tr_guard_users()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if rb_is_training_copy() and old.is_demo then
    raise exception 'This is the training copy: the DEMO records stay. To start again, use Training -> Reset training copy.';
  end if;
  return old;
end $$;
drop trigger if exists rb_tr_guard_users on app_users;
create trigger rb_tr_guard_users before delete on app_users
  for each row execute function rb_tr_guard_users();

-- ---------------------------------------------------------------------
-- 3. The fresh start: save it, and go back to it
-- ---------------------------------------------------------------------

-- Tables Reset reloads: everything except the people, the catalogue,
-- the logs and the restore's working tables.
create or replace function rb_tr_reloadable(p_table text)
returns boolean language sql immutable as $$
  select not (rb_rs_internal(p_table) or rb_rs_keep(p_table) or rb_rs_append(p_table) or rb_tr_people(p_table))
$$;

create or replace function rb_tr_save_clean(p_by uuid)
returns int language plpgsql security definer set search_path = public as $$
declare t text; n int := 0; k int;
begin
  delete from training_clean where true;
  for t in select x from rb_tr_tables() x where rb_tr_reloadable(x) loop
    execute format('insert into training_clean (tbl, seq, rows)
                    select $1, g, jsonb_agg(r order by rn) from (
                      select to_jsonb(t) r, row_number() over () rn,
                             ((row_number() over ()) - 1) / 2000 g from %I t) s group by g', t) using t;
    execute format('select count(*) from %I', t) into k;
    -- An empty table still gets a (blank) entry, so Reset empties it too.
    if k = 0 then insert into training_clean (tbl, seq, rows) values (t, 0, '[]'::jsonb); end if;
    n := n + k;
  end loop;
  update training_copy set clean_saved_at = now(), clean_saved_by = p_by where id = 1;
  return n;
end $$;

-- Puts every reloadable table back as it was at the fresh start, in one
-- step: either everything is reloaded and every link checks out, or
-- nothing changes. Tables added since the fresh start lose their practice rows.
create or replace function rb_tr_reload()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t text; fk record; v_fks jsonb := '[]'::jsonb; v_list text[]; v_extra text[]; v_cols text; v_sel text;
  v_n bigint; v_total bigint := 0; s record; v_max bigint;
begin
  select array_agg(distinct c.tbl order by c.tbl) into v_list from training_clean c
  where rb_tr_reloadable(c.tbl) and c.tbl in (select x from rb_tr_tables() x);
  if v_list is null then raise exception 'The training copy has no fresh start saved. Run select rb_mark_training_copy(); in its SQL Editor.'; end if;
  select array_agg(x order by x) into v_extra from rb_tr_tables() x where rb_tr_reloadable(x) and x <> all (v_list);

  for fk in select conrelid::regclass::text tbl, conname, pg_get_constraintdef(oid) def
            from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace
              and not rb_rs_internal(conrelid::regclass::text) and not rb_rs_internal(confrelid::regclass::text) loop
    v_fks := v_fks || jsonb_build_object('tbl', fk.tbl, 'name', fk.conname, 'def', fk.def);
    execute format('alter table %s drop constraint %I', fk.tbl, fk.conname);
  end loop;
  foreach t in array v_list loop execute format('alter table %I disable trigger user', t); end loop;
  execute (select 'truncate table ' || string_agg(format('%I', x), ', ') from unnest(v_list) x);

  foreach t in array v_list loop
    select string_agg(format('%I', col), ', '), string_agg(format('x.%I', col), ', ') into v_cols, v_sel
    from rb_rs_columns(t) col
    where exists (select 1 from training_clean ch, jsonb_array_elements(ch.rows) r where ch.tbl = t and r ? col);
    v_n := 0;
    if v_cols is not null then
      execute format('insert into %I (%s) select %s from training_clean ch, jsonb_populate_recordset(null::%I, ch.rows) x where ch.tbl = $1',
                     t, v_cols, v_sel, t) using t;
      get diagnostics v_n = row_count;
    end if;
    v_total := v_total + v_n;
  end loop;

  -- Tables that came with a later update: only their practice rows go.
  if v_extra is not null then
    foreach t in array v_extra loop
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'is_training') then
        execute format('alter table %I disable trigger user', t);
        execute format('delete from %I where is_training', t);
        execute format('alter table %I enable trigger user', t);
      end if;
    end loop;
  end if;

  for fk in select x->>'tbl' tbl, x->>'name' conname, x->>'def' def from jsonb_array_elements(v_fks) x loop
    begin
      execute format('alter table %s add constraint %I %s', fk.tbl, fk.conname, fk.def);
    exception when foreign_key_violation then
      raise exception 'The training copy could not be reset: some rows in % point to rows that are not in the fresh start (%). Nothing was changed.',
        fk.tbl, fk.conname;
    end;
  end loop;
  foreach t in array v_list loop execute format('alter table %I enable trigger user', t); end loop;

  for s in select tc.relname tbl, a.attname col, pg_get_serial_sequence(format('%I', tc.relname), a.attname) seq
           from pg_class tc join pg_attribute a on a.attrelid = tc.oid
           where tc.relnamespace = 'public'::regnamespace and tc.relkind = 'r' and a.attnum > 0 and not a.attisdropped
             and pg_get_serial_sequence(format('%I', tc.relname), a.attname) is not null
             and tc.relname = any (v_list) loop
    execute format('select max(%I) from %I', s.col, s.tbl) into v_max;
    if v_max is null then perform setval(s.seq, 1, false); else perform setval(s.seq, v_max, true); end if;
  end loop;
  return jsonb_build_object('tables', array_length(v_list, 1), 'rows', v_total);
end $$;

-- ---------------------------------------------------------------------
-- 4. Setting up the training project (SQL Editor only, once)
-- ---------------------------------------------------------------------

-- Run once in the TRAINING project's SQL Editor:
--   select rb_mark_training_copy();
-- It refuses to run in a database that already has real entries.
create or replace function rb_mark_training_copy()
returns text language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not rb_is_training_copy() then
    if exists (select 1 from journals where not is_demo and not is_training) then
      raise exception 'This database has real entries in the books. Run this only in the new training project, never in the real one.';
    end if;
    if not (select training_mode from app_settings where id = 1) then
      raise exception 'This database has gone live. Run this only in the new training project, never in the real one.';
    end if;
    if exists (select 1 from app_users where not is_demo and auth_id is not null) then
      raise exception 'Someone has already signed in to this database. Run this only in the new training project, straight after its SQL files, never in the real one.';
    end if;
  end if;
  insert into training_copy (id) values (1) on conflict (id) do nothing;
  update app_settings set is_test_copy = true, training_mode = true, go_live_date = null where id = 1;
  perform rb_tr_add_owner_cols();
  n := rb_tr_save_clean(null);
  perform rb_audit_write('TRAINING_MARKED', 'training_copy', '1', null, null, 'Marked as the training copy; fresh start saved');
  return format('This database is now the training copy. Fresh start saved (%s rows). Next: put its address and key in config.js (see the setup guide).', n);
end $$;

-- ---------------------------------------------------------------------
-- 5. What the screens call
-- ---------------------------------------------------------------------

-- Is this the training copy, and how many entries has this person made here?
create or replace function rb_training_info()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := rb_current_user_id(); t text; n bigint; v_mine bigint := 0; c training_copy;
begin
  if not rb_is_training_copy() then return jsonb_build_object('is_training_copy', false); end if;
  if v_me is not null then
    for t in select table_name::text from information_schema.columns
             where table_schema = 'public' and column_name = 'practice_by' loop
      execute format('select count(*) from %I where practice_by = $1', t) into n using v_me;
      v_mine := v_mine + n;
    end loop;
  end if;
  select * into c from training_copy where id = 1;
  return jsonb_build_object('is_training_copy', true, 'my_entries', v_mine,
    'clean_saved_at', c.clean_saved_at, 'users_synced_at', c.users_synced_at,
    'clean_saved_by', (select coalesce(short_name, full_name) from app_users where id = c.clean_saved_by));
end $$;

-- Clear my practice: deletes every row this person made in the training
-- copy. Other people's practice and the DEMO records stay. Rows that
-- someone else's practice still uses are left, and counted.
create or replace function rb_training_clear_mine()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := rb_current_user_id(); v_tables text[]; t text; n bigint; v_total bigint := 0;
  v_progress boolean; v_left int := 0; v_left_rows bigint := 0;
begin
  if v_me is null then raise exception 'You are not signed in, or your account is locked or switched off.'; end if;
  if not rb_is_training_copy() then raise exception 'This is the real app. Clear my practice works only in the training copy.'; end if;
  select array_agg(table_name::text) into v_tables from information_schema.columns
  where table_schema = 'public' and column_name = 'practice_by';
  if v_tables is null then return jsonb_build_object('removed', 0, 'left', 0); end if;
  -- Entries refer to each other, so keep going round until nothing more goes.
  for i in 1..12 loop
    v_progress := false; v_left := 0;
    foreach t in array v_tables loop
      begin
        execute format('delete from %I where practice_by = $1', t) using v_me;
        get diagnostics n = row_count;
        if n > 0 then v_progress := true; v_total := v_total + n; end if;
      exception when foreign_key_violation then
        v_left := v_left + 1;
      end;
    end loop;
    exit when v_left = 0 or not v_progress;
  end loop;
  if v_left > 0 then
    foreach t in array v_tables loop
      execute format('select count(*) from %I where practice_by = $1', t) into n using v_me;
      v_left_rows := v_left_rows + n;
    end loop;
  end if;
  perform rb_audit_write('TRAINING_CLEAR_MINE', null, null, null,
                         jsonb_build_object('removed', v_total, 'left', v_left_rows), v_total || ' practice rows removed');
  return jsonb_build_object('removed', v_total, 'left', v_left_rows);
end $$;

-- Reset training copy (Directors and the FC): back to the fresh start.
create or replace function rb_training_reset(p_confirm text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me uuid := rb_require('power.training_reset', 'reset the training copy'); r jsonb;
begin
  if not rb_is_training_copy() then raise exception 'This is the real app. Reset works only in the training copy.'; end if;
  if upper(trim(coalesce(p_confirm, ''))) <> 'RESET' then raise exception 'Type RESET in capitals to confirm.'; end if;
  r := rb_tr_reload();
  perform rb_audit_write('TRAINING_RESET', null, null, null, r, 'Training copy put back to its fresh start');
  return r;
end $$;

-- Make this the fresh start (Directors and the FC).
create or replace function rb_training_save_clean(p_confirm text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me uuid := rb_require('power.training_reset', 'change the training copy''s fresh start'); n int;
begin
  if not rb_is_training_copy() then raise exception 'This is the real app. This works only in the training copy.'; end if;
  if upper(trim(coalesce(p_confirm, ''))) <> 'FRESH START' then raise exception 'Type FRESH START in capitals to confirm.'; end if;
  n := rb_tr_save_clean(v_me);
  perform rb_audit_write('TRAINING_FRESH_START', null, null, null, jsonb_build_object('rows', n), 'Training copy as it is now saved as the fresh start');
  return jsonb_build_object('rows', n);
end $$;

-- After the restore drill (Apps Script): put the training copy back as
-- it was just before the drill. The drill's restore kept that as an undo
-- copy. The drill loaded the real app's settings, which say "not a test
-- copy", so the usual confirmation cannot be used here.
create or replace function rb_training_put_back(p_undo bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j restore_jobs;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the Apps Script can do this.'; end if;
  if not rb_is_training_copy() then raise exception 'This is not the training copy.'; end if;
  select * into j from restore_jobs where id = p_undo;
  if j.id is null or j.source <> 'undo' or j.status <> 'ready' then
    raise exception 'Undo copy % not found or already used.', p_undo;
  end if;
  update restore_jobs set approved_at = now(), approved_by = null, reason = 'Training copy put back after the restore drill'
  where id = p_undo;
  return rb_restore_apply(p_undo);
end $$;

-- ---------------------------------------------------------------------
-- 6. Users and categories, copied from the real app (the Apps Script)
-- ---------------------------------------------------------------------

-- In the REAL project: the users and categories (no DEMO ones, no passwords).
create or replace function rb_training_users_export()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the Apps Script can do this.'; end if;
  if rb_is_training_copy() then raise exception 'This is the training copy. Read the users from the real project.'; end if;
  return jsonb_build_object(
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'template', c.template,
        'is_protected', c.is_protected, 'description', c.description,
        'perms', coalesce((select jsonb_agg(a.perm order by a.perm) from category_access a where a.category_id = c.id), '[]'::jsonb))
        order by c.id) from user_categories c where not c.is_demo), '[]'::jsonb),
    'users', coalesce((select jsonb_agg(jsonb_build_object('email', lower(u.email), 'full_name', u.full_name,
        'short_name', u.short_name, 'phone', u.phone, 'category', c.name, 'status', u.status,
        'learning_phase_end', u.learning_phase_end,
        'overrides', coalesce((select jsonb_agg(jsonb_build_object('perm', o.perm, 'allowed', o.allowed)) from user_access_overrides o where o.user_id = u.id), '[]'::jsonb))
        order by u.created_at) from app_users u join user_categories c on c.id = u.category_id where not u.is_demo), '[]'::jsonb));
end $$;

-- In the TRAINING project: brings the users and categories in step.
-- New people come in as "invited": they set their training password once
-- with "First time here?". People switched off in the real app are
-- switched off here too. DEMO users and categories are not touched.
create or replace function rb_training_users_import(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c jsonb; u jsonb; v_cat smallint; v_id uuid; v_new int := 0; v_upd int := 0; v_off int := 0; v_emails text[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Only the Apps Script can do this.'; end if;
  if not rb_is_training_copy() then raise exception 'This is not the training copy. Check TEST_SUPABASE_URL in the Apps Script.'; end if;
  for c in select x from jsonb_array_elements(coalesce(p->'categories', '[]'::jsonb)) x loop
    select id into v_cat from user_categories where name = c->>'name';
    if v_cat is null then
      insert into user_categories (name, template, is_protected, description)
      values (c->>'name', c->>'template', coalesce((c->>'is_protected')::boolean, false), c->>'description')
      returning id into v_cat;
    else
      update user_categories set template = c->>'template', is_protected = coalesce((c->>'is_protected')::boolean, false),
             description = c->>'description', updated_at = now()
      where id = v_cat and not is_demo
        and (template, is_protected, coalesce(description, '')) is distinct from
            (c->>'template', coalesce((c->>'is_protected')::boolean, false), coalesce(c->>'description', ''));
    end if;
    if not (select is_demo from user_categories where id = v_cat) then
      delete from category_access where category_id = v_cat
        and perm not in (select jsonb_array_elements_text(c->'perms'));
      insert into category_access (category_id, perm)
      select v_cat, x from jsonb_array_elements_text(c->'perms') x where x in (select code from permissions)
      on conflict do nothing;
    end if;
  end loop;

  for u in select x from jsonb_array_elements(coalesce(p->'users', '[]'::jsonb)) x loop
    select id into v_cat from user_categories where name = u->>'category';
    if v_cat is null then continue; end if;
    select id into v_id from app_users where lower(email) = lower(u->>'email') and not is_demo;
    if v_id is null then
      if u->>'status' = 'inactive' then continue; end if;
      insert into app_users (email, full_name, short_name, phone, category_id, learning_phase_end, status)
      values (lower(u->>'email'), u->>'full_name', u->>'short_name', u->>'phone', v_cat, (u->>'learning_phase_end')::date, 'invited')
      returning id into v_id;
      v_new := v_new + 1;
    else
      update app_users set full_name = u->>'full_name', short_name = u->>'short_name', phone = u->>'phone',
             category_id = v_cat, learning_phase_end = (u->>'learning_phase_end')::date,
             status = case when u->>'status' = 'inactive' then 'inactive'
                           when status = 'locked' then 'locked'
                           when auth_id is not null then 'active' else 'invited' end,
             updated_at = now()
      where id = v_id
        and (full_name, coalesce(short_name, ''), coalesce(phone, ''), category_id, learning_phase_end, status) is distinct from
            (u->>'full_name', coalesce(u->>'short_name', ''), coalesce(u->>'phone', ''), v_cat, (u->>'learning_phase_end')::date,
             case when u->>'status' = 'inactive' then 'inactive' when status = 'locked' then 'locked'
                  when auth_id is not null then 'active' else 'invited' end);
      if found then v_upd := v_upd + 1; end if;
    end if;
    delete from user_access_overrides where user_id = v_id
      and perm not in (select o->>'perm' from jsonb_array_elements(u->'overrides') o);
    insert into user_access_overrides (user_id, perm, allowed)
    select v_id, o->>'perm', (o->>'allowed')::boolean from jsonb_array_elements(u->'overrides') o
    where o->>'perm' in (select code from permissions)
    on conflict (user_id, perm) do update set allowed = excluded.allowed;
  end loop;

  -- People no longer in the real app cannot sign in to the training copy either.
  select array_agg(lower(x->>'email')) into v_emails from jsonb_array_elements(coalesce(p->'users', '[]'::jsonb)) x;
  update app_users set status = 'inactive', updated_at = now()
  where not is_demo and status <> 'inactive' and lower(email) <> all (coalesce(v_emails, '{}'::text[]));
  get diagnostics v_off = row_count;

  update training_copy set users_synced_at = now(), users_synced = jsonb_array_length(coalesce(p->'users', '[]'::jsonb)) where id = 1;
  return jsonb_build_object('added', v_new, 'changed', v_upd, 'switched_off', v_off);
end $$;

-- ---------------------------------------------------------------------
-- 7. On every re-run in the training project: new tables get practice_by too
-- ---------------------------------------------------------------------

do $$ begin
  if rb_is_training_copy() then perform rb_tr_add_owner_cols(); end if;
end $$;

-- ---------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------

do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and (p.proname like 'rb\_tr\_%' or p.proname like 'rb\_training\_%'
                  or p.proname in ('rb_is_training_copy', 'rb_mark_training_copy')) loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
-- Only the SQL Editor may mark a training copy.
revoke execute on function rb_mark_training_copy() from service_role;
grant execute on function rb_training_info(), rb_training_clear_mine(), rb_training_reset(text),
  rb_training_save_clean(text) to authenticated;

-- End of 12_training.sql
