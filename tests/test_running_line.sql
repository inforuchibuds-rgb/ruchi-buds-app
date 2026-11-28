-- Behaviour tests for 12_running_line.sql. Run against a throwaway database only,
-- after supabase_stub.sql and sql/01 to sql/12.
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
create or replace function public.t_count() returns bigint language sql security definer as $$ select count(*) from ticker_messages $$;
grant execute on function public.t_count() to authenticated;
set client_min_messages = notice;

-- Director DS signs in and invites an Accountant and a Staff member.
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select rb_login_ok() is not null;
select rb_invite_user('acc@example.com', 'Real Accountant', 'RA', null, (select id from user_categories where name='Accountant'), null);
select rb_invite_user('staff@example.com', 'Real Staff', 'RS', null, (select id from user_categories where name='Staff'), null);
reset role;
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000a1', 'acc@example.com'),
 ('00000000-0000-0000-0000-0000000000c1', 'staff@example.com');
update app_users set status = 'active' where email in ('acc@example.com', 'staff@example.com');

-- 1. Directors have the new right; the Accountant and Staff do not.
set role authenticated;
select t_ok(rb_has('power.running_line'), 'A Director has the Company messages right');

-- 2. The Director writes messages.
select t_err($$select rb_save_ticker_message('{"message":"   "}')$$, 'Write the message first');
select t_err($$select rb_save_ticker_message(jsonb_build_object('message', repeat('x', 201)))$$, '200 characters');
select t_err($$select rb_save_ticker_message('{"message":"Hi","link":"javascript:alert(1)"}')$$, 'must be a web address');
select t_err($$select rb_save_ticker_message('{"message":"Hi","starts_on":"2026-12-10","ends_on":"2026-12-01"}')$$, 'cannot be before');
select rb_save_ticker_message('{"message":"Diwali order book is open","link":"https://example.com/diwali"}') as m_all \gset
select rb_save_ticker_message(jsonb_build_object('message', 'Stock count on Saturday', 'must_show', true,
  'audience', jsonb_build_array((select id from user_categories where name = 'Staff')))) as m_staff \gset
select rb_save_ticker_message(jsonb_build_object('message', 'Month-end close this week', 'link', '#/cash_bank',
  'audience', jsonb_build_array((select id from user_categories where name = 'Accountant')))) as m_acc \gset
select rb_save_ticker_message(jsonb_build_object('message', 'Next week only', 'starts_on', rb_today_in() + 7)) as m_later \gset
select rb_save_ticker_message(jsonb_build_object('message', 'Old news', 'starts_on', rb_today_in() - 10, 'ends_on', rb_today_in() - 1)) as m_old \gset
select t_ok(t_count() = 5, 'Five messages saved');
select t_ok((select count(*) from ticker_messages) = 5, 'The Director sees the full list, planned and ended included');
select t_ok((select count(*) from rb_ticker_messages_now()) = 1, 'A Director sees only messages for everyone that run today');
select t_ok((select count(*) from audit_log where table_name = 'ticker_messages') = 5, 'Each new message is in the audit log');

-- 3. Staff see today's messages meant for them; they cannot read the full list or write.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select t_ok(not rb_has('power.running_line'), 'Staff do not have the Company messages right');
select t_ok((select string_agg(message, ' | ' order by must_show desc) from rb_ticker_messages_now()) = 'Stock count on Saturday | Diwali order book is open',
            'Staff see the staff message (must show first) and the one for everyone');
select t_ok((select must_show from rb_ticker_messages_now() where message like 'Stock%'), 'The staff message is marked must show');
select t_ok((select count(*) from ticker_messages) = 0, 'Staff cannot read the full list');
select t_err($$select rb_save_ticker_message('{"message":"Hello"}')$$, 'do not have the right');
select t_err(format('select rb_delete_ticker_message(%s)', :m_all), 'do not have the right');
select t_err($$insert into ticker_messages (message, starts_on) values ('sneaky', current_date)$$, 'permission denied');

-- 4. The Accountant sees their own message and the one for everyone.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
select t_ok((select count(*) from rb_ticker_messages_now()) = 2, 'The Accountant sees two messages');
select t_ok((select link from rb_ticker_messages_now() where message like 'Month-end%') = '#/cash_bank', 'Links to an app screen are kept');

-- 5. The Director changes, stops and removes messages.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select rb_save_ticker_message(jsonb_build_object('id', :m_all, 'message', 'Diwali orders close Friday', 'must_show', true));
select t_ok((select message = 'Diwali orders close Friday' and must_show and link is null and updated_by is not null from ticker_messages where id = :m_all), 'A message can be changed');
select rb_end_ticker_message(:m_all);
select t_ok((select count(*) from rb_ticker_messages_now()) = 0, 'A stopped message no longer runs');
select t_ok((select stopped_at is not null from ticker_messages where id = :m_all), 'A stopped message stays in the list as stopped');
select rb_save_ticker_message(jsonb_build_object('id', :m_all, 'message', 'Diwali orders close Friday'));
select t_ok((select count(*) from rb_ticker_messages_now()) = 1, 'Saving a stopped message again puts it back on the line');
select rb_end_ticker_message(:m_all);
select rb_delete_ticker_message(:m_old);
select t_ok(t_count() = 4, 'A removed message is gone');
select t_ok((select count(*) from audit_log where table_name = 'ticker_messages' and action = 'DELETE') = 1, 'The removal is in the audit log');
select t_err($$select rb_save_ticker_message('{"id":999999,"message":"x"}')$$, 'has been removed');
reset role;

-- 6. Running the file again keeps the messages.
\i ../sql/12_running_line.sql
select t_ok(t_count() = 4, 'A re-run of sql/12 keeps the messages');
\echo 'ALL RUNNING LINE TESTS PASSED'
