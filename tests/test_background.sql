-- Behaviour tests for 13_background.sql. Run against a throwaway database only,
-- after tests/supabase_stub.sql and sql/01 to sql/13.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
create or replace function public.t_err(p_sql text, p_like text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm not ilike '%'||p_like||'%' then raise exception 'FAIL: % -> wrong error: %', p_sql, sqlerrm; end if;
    raise notice 'ok (blocked): %', left(sqlerrm, 90); return;
  end;
  raise exception 'FAIL: expected error "%" from: %', p_like, p_sql;
end $$;
grant execute on function public.t_err(text, text) to anon, authenticated;
create or replace function public.t_ok(p boolean, p_what text) returns void language plpgsql as $$
begin if not coalesce(p, false) then raise exception 'FAIL: %', p_what; end if; raise notice 'ok: %', p_what; end $$;
grant execute on function public.t_ok(boolean, text) to anon, authenticated;
set client_min_messages = notice;

-- People: DS (Director), an FC, an Accountant (has Settings view only) and a Staff member.
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com') on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select rb_login_ok() is not null;
select rb_invite_user('bgacc@example.com', 'Bg Accountant', 'BA', null, (select id from user_categories where name='Accountant'), null) is not null;
select rb_invite_user('bgstaff@example.com', 'Bg Staff', 'BS', null, (select id from user_categories where name='Staff'), null) is not null;
select rb_invite_user('bgfc@example.com', 'Bg FC', 'BF', null, (select id from user_categories where name='Financial Controller'), null) is not null;
reset role;
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000b0a1', 'bgacc@example.com'),
 ('00000000-0000-0000-0000-00000000b0c1', 'bgstaff@example.com'),
 ('00000000-0000-0000-0000-00000000b0f1', 'bgfc@example.com');

-- 1. Before sign-in: no company background yet, and the table itself is closed.
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', 'anon', false);
select t_ok(rb_public_background() is null, 'no company background to start with');
select t_err($$select * from bg_prefs$$, 'permission denied');
select t_err($$select rb_save_my_background('{"type":"colour","colour":"#4F6B45"}')$$, 'permission denied');

-- 2. Staff: can choose their own, cannot change the company one or read the table.
set role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000b0c1', false);
select rb_login_ok() is not null;
select t_ok(rb_my_background() = '{"company":null,"mine":null,"can_company":false}'::jsonb, 'staff sees no backgrounds and may not set the company one');
select t_ok(rb_save_my_background('{"type":"colour","colour":"#4f6b45","junk":1}') = '{"type":"colour","colour":"#4F6B45"}'::jsonb, 'staff saves Leaf Green (unknown parts dropped, upper case)');
select t_ok(rb_my_background()->'mine'->>'colour' = '#4F6B45', 'staff sees their own background');
select t_err($$select rb_save_company_background('{"type":"colour","colour":"#FCB315"}')$$, 'change the company background');
select t_err($$select * from bg_prefs$$, 'permission denied');
select t_err($$select rb_save_my_background('{"type":"colour","colour":"red"}')$$, 'Pick a colour');
select t_err($$select rb_save_my_background('{"type":"image","image":"https://example.com/x.jpg"}')$$, 'JPEG, PNG or WebP');
select t_err($$select rb_save_my_background('{"type":"image","image":"data:image/svg+xml;base64,AAAA"}')$$, 'JPEG, PNG or WebP');
select t_err($$select rb_save_my_background(jsonb_build_object('type','image','image','data:image/jpeg;base64,' || repeat('A', 1600000)))$$, 'too large');
select t_err($$select rb_save_my_background('{"type":"video"}')$$, 'Unknown background type');
select t_ok((rb_save_my_background('{"type":"image","image":"data:image/jpeg;base64,QUJD","fit":"weird","strength":500,"lum":7}')
            = '{"type":"image","image":"data:image/jpeg;base64,QUJD","fit":"cover","strength":100,"lum":1}'::jsonb), 'picture saved with fit and strength kept in range');

-- 3. Accountant has Settings view but is not a Director or FC.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000b0a1', false);
select rb_login_ok() is not null;
select t_err($$select rb_save_company_background('{"type":"colour","colour":"#FCB315"}')$$, 'change the company background');

-- 4. FC sets the company background; everyone sees it, including before sign-in.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000b0f1', false);
select rb_login_ok() is not null;
select t_ok((rb_my_background()->>'can_company')::boolean, 'FC may set the company background');
select t_ok(rb_save_company_background('{"type":"colour","colour":"#FCB315"}')->>'colour' = '#FCB315', 'FC sets Ruchi Yellow for everyone');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000b0c1', false);
select t_ok(rb_my_background()->'company'->>'colour' = '#FCB315' and rb_my_background()->'mine'->>'type' = 'image', 'staff sees the company one and keeps their own');
select t_ok(rb_save_my_background('{"type":"default"}') is null, 'staff picks company default');
select t_ok(rb_my_background()->'mine' = 'null'::jsonb, 'staff now has no background of their own');
select t_ok(rb_save_my_background(null) is null, 'saving nothing is the same as company default');
set role anon;
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', 'anon', false);
select t_ok(rb_public_background()->>'colour' = '#FCB315', 'sign-in page gets the company background');

-- 5. Director changes it to a picture; the audit log keeps a fingerprint, not the picture.
set role authenticated;
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select rb_save_company_background('{"type":"image","image":"data:image/png;base64,QUJDRA==","fit":"tile","strength":40,"lum":0.2}') is not null;
reset role;
select t_ok((select new_data->>'image' like 'image %' and new_data->>'fit' = 'tile' and old_data->>'colour' = '#FCB315'
             from audit_log where action = 'BACKGROUND' order by id desc limit 1), 'audit log has the change without the picture');
set role authenticated;
select t_ok(rb_save_company_background('{"type":"default"}') is null, 'Director resets to the original look');
select t_ok(rb_public_background() is null, 'no company background after the reset');
reset role;
select t_ok((select note like '%original%' from audit_log where action = 'BACKGROUND' order by id desc limit 1), 'reset is logged');
select t_ok((select count(*) = 0 from bg_prefs where owner = 'company'), 'no company row left after reset');
select t_ok(exists (select 1 from rb_backup_tables() t where t = 'bg_prefs'), 'backgrounds are included in backups');
\echo 'ALL BACKGROUND TESTS PASSED'
