-- Behaviour tests for 12_training.sql in the REAL project. Run against a
-- throwaway database only, after supabase_stub.sql, sql/01 to sql/10 and
-- sql/12, from the tests/ folder. Leaves users in place for the export
-- that test_training.sql then loads into a training database.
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

insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com');
set role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);

-- The real app is not the training copy, and nothing there changes.
select t_ok(not (rb_training_info()->>'is_training_copy')::boolean, 'The real app says it is not the training copy');
select t_err($$select rb_training_clear_mine()$$, 'This is the real app');
select t_err($$select rb_training_reset('RESET')$$, 'This is the real app');
select t_err($$select rb_training_save_clean('FRESH START')$$, 'This is the real app');
select t_err($$select rb_training_users_export()$$, 'permission denied');
select t_ok(not exists (select 1 from information_schema.columns where column_name = 'practice_by'), 'No practice_by columns in the real app');

-- People in the real app
select rb_invite_user('newstaff@example.com', 'New Staff', 'NS', '9800000001', (select id from user_categories where name = 'Staff' and not is_demo), null) as ns \gset
select rb_set_user_access(:'ns', 'stock.view', true);
select rb_invite_user('seller2@example.com', 'Second Seller', 'S2', null, (select id from user_categories where name = 'Sales' and not is_demo), null);
select rb_create_category('Packing team', 'Staff', 'Packs the jars') as pt \gset
select rb_invite_user('packer@example.com', 'Packer One', 'P1', null, :pt::smallint, null);
select rb_invite_user('gone@example.com', 'Gone Person', 'GP', null, (select id from user_categories where name = 'Staff' and not is_demo), null) as gp \gset
select rb_set_user_active(:'gp', false);

-- Marking the REAL project as the training copy is refused once someone has signed in.
reset role;
select t_err($$select rb_mark_training_copy()$$, 'already signed in');
select t_ok(not rb_is_training_copy(), 'The real app is still not the training copy');

select set_config('request.jwt.claim.role', 'service_role', false);
select rb_training_users_export() as ex \gset
select t_ok(jsonb_array_length(:'ex'::jsonb->'users') = 5, 'Export: the 5 real users (DS and four more), no DEMO users');
select t_ok(not exists (select 1 from jsonb_array_elements(:'ex'::jsonb->'categories') c where c->>'name' like '%DEMO%'), 'Export: no DEMO categories');
select t_ok(not (:'ex'::text ~* 'hash|encrypted|auth_id'), 'Export: no passwords or sign-in ids');

select 'ALL TRAINING (REAL APP) TESTS PASSED' as result;
