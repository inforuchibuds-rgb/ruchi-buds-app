-- Behaviour tests for 12_training.sql, in a TRAINING database. Run against
-- a throwaway database only, after supabase_stub.sql and sql/01 to sql/10
-- and sql/12, from the tests/ folder. The real-project side is in
-- test_training_live.sql. Pass the real project's export as -v users='...'.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create or replace function public.t_err(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm not ilike '%'||p_like||'%' then raise exception 'FAIL: % -> wrong error: %', p_sql, sqlerrm; end if;
    raise notice 'ok (blocked): %', left(sqlerrm, 110); return;
  end;
  raise exception 'FAIL: expected error "%" from: %', p_like, p_sql;
end $$;
grant execute on function public.t_err(text, text) to anon, authenticated, service_role;
create or replace function public.t_ok(p boolean, p_what text) returns void language plpgsql as $$
begin if not coalesce(p, false) then raise exception 'FAIL: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
grant execute on function public.t_ok(boolean, text) to anon, authenticated, service_role;
-- A fingerprint of every table Reset puts back (practice_by left out).
create or replace function public.t_state() returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; h text; v jsonb := '{}'::jsonb;
begin
  for t in select x from rb_tr_tables() x where rb_tr_reloadable(x) loop
    execute format('select coalesce(md5(string_agg(x, ''|'' order by x)), ''empty'') from (select (to_jsonb(t) - ''practice_by'')::text x from %I t) s', t) into h;
    v := v || jsonb_build_object(t, h);
  end loop;
  return v;
end $$;
grant execute on function public.t_state() to authenticated, service_role;
create or replace function public.t_diff(a jsonb, b jsonb) returns text language sql as $$
  select coalesce(string_agg(k, ', '), '') from jsonb_object_keys(a) k where a->>k is distinct from b->>k $$;
grant execute on function public.t_diff(jsonb, jsonb) to authenticated, service_role;
create or replace function public.t_count(p_table text) returns bigint language plpgsql security definer set search_path = public as $$
declare n bigint; begin execute format('select count(*) from %I', p_table) into n; return n; end $$;
grant execute on function public.t_count(text) to authenticated, service_role;
create or replace function public.t_mine(p uuid) returns bigint language plpgsql security definer set search_path = public as $$
declare t text; n bigint; v bigint := 0;
begin
  for t in select table_name::text from information_schema.columns where table_schema = 'public' and column_name = 'practice_by' loop
    execute format('select count(*) from %I where practice_by = $1', t) into n using p; v := v + n;
  end loop;
  return v;
end $$;
grant execute on function public.t_mine(uuid) to authenticated, service_role;

-- 0. Before marking: nothing is a training copy
select t_ok(not rb_is_training_copy(), 'A fresh database is not a training copy');
select t_ok(not (rb_training_info()->>'is_training_copy')::boolean, 'The app hears "not the training copy"');
select t_ok(exists (select 1 from permissions where code = 'power.training_reset'), 'New right: reset the training copy');

-- 1. Marking the training copy (SQL Editor)
select t_ok(rb_mark_training_copy() like 'This database is now the training copy%', 'rb_mark_training_copy marks it and saves the fresh start');
select t_ok(rb_is_training_copy() and (select is_test_copy and training_mode from app_settings), 'Marked: training copy, test copy (for the drill), training mode');
select t_ok((select clean_saved_at is not null from training_copy), 'Fresh start saved');
select t_ok(exists (select 1 from information_schema.columns where table_name = 'sales' and column_name = 'practice_by')
        and exists (select 1 from information_schema.columns where table_name = 'customers' and column_name = 'practice_by')
        and not exists (select 1 from information_schema.columns where table_name = 'app_users' and column_name = 'practice_by')
        and not exists (select 1 from information_schema.columns where table_name = 'doc_counters' and column_name = 'practice_by'),
        'Entries and masters record who made them; people and numbering do not');
select t_ok(rb_mark_training_copy() like 'This database is now%', 'Marking again is harmless');
select t_state() as clean \gset

-- 2. Users copied from the real app (as the Apps Script does)
select t_err($$select rb_training_users_import('{}')$$, 'Only the Apps Script');
select set_config('request.jwt.claim.role', 'service_role', false);
select t_ok(not exists (select 1 from rb_backup_tables() x where x like 'training\_%'), 'Backups and restores leave the training tables alone');
select t_err($$select rb_training_users_export()$$, 'This is the training copy');
select rb_training_users_import(:'users'::jsonb) as imp \gset
select t_ok((:'imp'::jsonb->>'added')::int >= 3, 'New real users are added to the training copy: ' || :'imp');
select t_ok((select status from app_users where email = 'newstaff@example.com') = 'invited', 'A new staff member arrives as "invited" (sets a training password once)');
select t_ok(not exists (select 1 from app_users where email = 'gone@example.com'), 'Someone switched off in the real app is not added');
select t_ok((select c.name from app_users u join user_categories c on c.id = u.category_id where email = 'packer@example.com') = 'Packing team',
        'A category made in the real app comes across, with its ticks');
select t_ok((select count(*) from category_access a join user_categories c on c.id = a.category_id where c.name = 'Packing team')
        = (select jsonb_array_length(c->'perms') from jsonb_array_elements(:'users'::jsonb->'categories') c where c->>'name' = 'Packing team'), 'Its ticks came too');
select t_ok((select count(*) from user_access_overrides o join app_users u on u.id = o.user_id where u.email = 'newstaff@example.com') = 1, 'Per-user ticks come across');
select t_ok((select users_synced_at is not null from training_copy), 'The time of the copy is kept');
select t_ok((rb_training_users_import(:'users'::jsonb)->>'added')::int = 0, 'Copying again adds nobody twice');

-- They sign up in the training copy ("First time here?")
insert into auth.users(id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com'),
  ('00000000-0000-0000-0000-0000000000e1', 'newstaff@example.com'),
  ('00000000-0000-0000-0000-0000000000e2', 'seller2@example.com');
select t_ok((select status from app_users where email = 'newstaff@example.com') = 'active', 'Signing up in the training copy makes them active');
select t_ok((rb_training_users_import(:'users'::jsonb)->>'changed')::int = 0, 'A later copy keeps them active');
select id as ds from app_users where email = 'info.ruchibuds@gmail.com' \gset
select id as e1 from app_users where email = 'newstaff@example.com' \gset
select id as e2 from app_users where email = 'seller2@example.com' \gset

-- 3. Practising
set role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
select t_ok((rb_training_info()->>'is_training_copy')::boolean and (rb_training_info()->>'my_entries')::int = 0, 'The new staff member sees the training copy, no entries yet');
\set walk '(select id from customers where is_walk_in)'
\set fg '(select id from items where code = ''D-FG01'')'
\set jar '(select p.id from product_packs p join pack_types t on t.id = p.pack_type_id where p.item_id = (select id from items where code = ''D-FG01'') and t.code = ''D-PT1'')'
select rb_save_sale(jsonb_build_object('customer_id', :walk, 'invoice_date', current_date, 'payment_mode', 'cash',
  'lines', jsonb_build_array(jsonb_build_object('item_id', :fg, 'pack_id', :jar, 'packs', 1)))) as s1 \gset
select t_ok((:'s1'::jsonb->>'invoice_no') like 'TRN-Inv/%', 'Their practice sale is numbered TRN-…');
select t_ok(rb_save_customer('{"kind":"retail","name":"Practice Priya","phone":"9999900001"}') > 0, 'They add a practice customer');
select t_ok((rb_training_info()->>'my_entries')::int >= 4, 'The training copy counts their entries (sale, lines, stock, journal, customer)');
reset role;
select t_ok((select practice_by from sales where id = (:'s1'::jsonb->>'id')::bigint) = :'e1'::uuid
        and exists (select 1 from journals where source = 'sales' and practice_by = :'e1'::uuid)
        and exists (select 1 from stock_moves where practice_by = :'e1'::uuid), 'Each row records who made it, also the journal and stock it made');
set role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false);
select rb_save_sale(jsonb_build_object('customer_id', :walk, 'invoice_date', current_date, 'payment_mode', 'cash',
  'lines', jsonb_build_array(jsonb_build_object('item_id', :fg, 'pack_id', :jar, 'packs', 2)))) as s2 \gset
select t_count('sales') as sales_before \gset

-- 4. Clear my practice: only my own entries go
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
select rb_training_clear_mine() as cl \gset
reset role;
select t_ok((:'cl'::jsonb->>'removed')::int >= 4 and (:'cl'::jsonb->>'left')::int = 0, 'Clear my practice removes all my entries: ' || :'cl');
select t_ok(t_mine(:'e1') = 0, 'Nothing of mine is left');
select t_ok(t_count('sales') = :sales_before - 1, 'Only my sale went');
select t_ok(exists (select 1 from sales where id = (:'s2'::jsonb->>'id')::bigint), 'The other person''s practice sale stays');
select t_ok(t_mine(:'e2') > 0, 'The other person''s entries stay');
select t_ok(exists (select 1 from sales where is_demo), 'The DEMO records stay');
select t_ok(not exists (select 1 from customers where name = 'Practice Priya'), 'My practice customer went too');
select t_ok((select sum(debit_paise) = sum(credit_paise) from journal_lines), 'The training books still balance');
set role authenticated;
select t_err($$select rb_training_reset('RESET')$$, 'right to reset the training copy');

-- 5. Guards: the training copy never goes live and keeps its DEMO people
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select t_err($$select rb_go_live(current_date, 'GO LIVE')$$, 'This is the training copy');
reset role;
select t_err($$update app_settings set training_mode = false where id = 1$$, 'stays in training mode');
set role authenticated;
select t_ok((select training_mode from app_settings), 'Still in training mode after the try');
select t_err($$select rb_remove_demo_data('REMOVE DEMO')$$, 'the DEMO records stay');
select t_ok(exists (select 1 from items where is_demo), 'DEMO items still there after the try');

-- 6. Reset (Directors and the FC)
select t_err($$select rb_training_reset('reset me')$$, 'Type RESET');
select rb_training_reset('RESET') as rs \gset
select t_ok((:'rs'::jsonb->>'rows')::int > 1000, 'Reset reloads the fresh start: ' || :'rs');
reset role;
select t_ok(t_diff(:'clean'::jsonb, t_state()) = '', 'After Reset every table is as at the fresh start: ' || t_diff(:'clean'::jsonb, t_state()));
select t_ok(exists (select 1 from app_users where email = 'newstaff@example.com' and status = 'active'), 'People stay after Reset, with their training sign-in');
select t_ok(t_mine(:'e2') = 0, 'Everyone''s practice is gone');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
select rb_save_sale(jsonb_build_object('customer_id', :walk, 'invoice_date', current_date, 'payment_mode', 'cash',
  'lines', jsonb_build_array(jsonb_build_object('item_id', :fg, 'pack_id', :jar, 'packs', 1)))) as s3 \gset
select t_ok((:'s3'::jsonb->>'invoice_no') = (:'s1'::jsonb->>'invoice_no'), 'Numbering starts again after Reset: ' || (:'s3'::jsonb->>'invoice_no'));

-- 7. Make this the fresh start
select t_err($$select rb_training_save_clean('FRESH START')$$, 'right to change the training copy');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select t_err($$select rb_training_save_clean('yes')$$, 'Type FRESH START');
select t_ok((rb_training_save_clean('FRESH START')->>'rows')::int > 1000, 'A Director saves the training copy as it is now as the fresh start');
select t_count('sales') as sales_fresh \gset
select rb_training_reset('RESET');
select t_ok(t_count('sales') = :sales_fresh, 'Reset now goes back to the new fresh start (the practice sale is kept)');
select t_ok((rb_training_info()->>'clean_saved_by') is not null, 'The training copy shows who saved the fresh start');
reset role;

-- 8. Running the file again in the training copy
\i ../sql/12_training.sql
\set ON_ERROR_STOP 1
select t_ok(true, '12_training.sql runs again in the training copy');
select t_ok(rb_is_training_copy() and (select clean_saved_at is not null from training_copy), 'A re-run keeps the training copy and its fresh start');

-- 9. The restore drill in the training copy, then putting it back
reset role;
select t_state() as before_drill \gset
select firm_name as firm from app_settings \gset
select set_config('request.jwt.claim.role', 'service_role', false);
update app_settings set is_test_copy = false, firm_name = 'REAL FIRM' where id = 1;   -- what a real backup holds
select rb_rs_snapshot('Real backup (stand-in)', 0) as live \gset
update restore_jobs set status = 'ready' where id = :live;
update app_settings set is_test_copy = true, firm_name = :'firm' where id = 1;
select t_ok(t_diff(:'before_drill'::jsonb, t_state()) = '', 'Stand-in ready, training copy unchanged');
select rb_restore_approve(:live, 'RESTORE', 'Restore drill');
select rb_restore_apply(:live)->>'undo_job' as undo \gset
select t_ok((select firm_name = 'REAL FIRM' and not is_test_copy from app_settings), 'The drill loaded the real backup into the training copy');
select t_ok(rb_is_training_copy(), 'It still knows it is the training copy (that record is never restored)');
select t_err($$select rb_restore_approve($$ || :undo || $$, 'RESTORE', 'x')$$, 'must be confirmed in the app');
select t_ok((rb_training_put_back(:undo)->>'rows')::int > 1000, 'rb_training_put_back puts the training data back');
select t_ok(t_diff(:'before_drill'::jsonb, t_state()) = '', 'After the drill the training copy is exactly as before: ' || t_diff(:'before_drill'::jsonb, t_state()));
select t_err($$select rb_training_put_back($$ || :undo || $$)$$, 'already used');
select set_config('request.jwt.claim.role', '', false);

-- 10. Rights
select t_ok(not has_function_privilege('authenticated', 'rb_mark_training_copy()', 'execute')
        and not has_function_privilege('service_role', 'rb_mark_training_copy()', 'execute'), 'Only the SQL Editor can mark a training copy');
select t_ok(not has_function_privilege('authenticated', 'rb_training_users_import(jsonb)', 'execute')
        and not has_function_privilege('anon', 'rb_training_info()', 'execute'), 'Staff cannot copy users; the public cannot ask');
select t_ok(not has_table_privilege('authenticated', 'training_clean', 'select'), 'Staff cannot read the fresh start directly');

select 'ALL TRAINING TESTS PASSED' as result;
