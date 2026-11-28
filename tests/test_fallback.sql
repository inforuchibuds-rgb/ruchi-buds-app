-- Behaviour tests for 11_fallback.sql. Run against a throwaway database only,
-- after supabase_stub.sql and sql/01 to sql/11, from the tests/ folder.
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
set client_min_messages = notice;

-- People: the Director, a Sales person and a Staff member, each signed in once.
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select rb_login_ok() is not null;
select rb_invite_user('sales@example.com', 'Real Sales', 'RSL', null, (select id from user_categories where name='Sales'), null);
select rb_invite_user('staff@example.com', 'Real AP', 'RAP', null, (select id from user_categories where name='AP'), null);
reset role;
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000b1', 'sales@example.com'),
 ('00000000-0000-0000-0000-0000000000c1', 'staff@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false); select rb_login_ok() is not null;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); select rb_login_ok() is not null;

-- 1. The app's screens cannot call any of it
select t_err($$select rb_emergency_datasets()$$, 'permission denied');
select t_err($$select rb_fallback_pack()$$, 'permission denied');
select t_err($$select rb_fallback_load('{}', 'info.ruchibuds@gmail.com')$$, 'permission denied');
select t_err($$select rb_next_doc_no('Inv', current_date)$$, 'permission denied');
select t_ok((select count(*) from fallback_loads) = 0, 'Directors may read fallback_loads; nothing there yet');
reset role;

-- 2. The emergency workbook's data, as the Apps Script (service key)
set role service_role;
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', 'service_role', false);
select t_ok((select count(*) from rb_emergency_datasets()) = 17, 'Seventeen datasets for the workbook');
do $$
declare n text; r jsonb;
begin
  for n in select * from rb_emergency_datasets() loop
    r := rb_emergency_rows(n, 0, 5000);
    if jsonb_array_length(r->'cols') = 0 then raise exception 'FAIL: % has no columns', n; end if;
    if jsonb_array_length(r->'rows') > 0 and jsonb_array_length(r->'rows'->0) <> jsonb_array_length(r->'cols') then
      raise exception 'FAIL: % rows do not match its columns', n;
    end if;
    raise notice 'ok: % (% rows)', n, jsonb_array_length(r->'rows');
  end loop;
end $$;
select t_ok(jsonb_array_length(rb_emergency_rows('owed_customers')->'rows') >= 3, 'DEMO customers who owe money (or have money on account)');
select t_ok(jsonb_array_length(rb_emergency_rows('coa', 0, 2)->'rows') = 2, 'Datasets come in pages');
select t_ok((select sum((r->>7)::numeric) from jsonb_array_elements(rb_emergency_rows('open_invoices')->'rows') r) = 6520,
            'Open invoices: ₹6,520 still owed, as in the app');
select t_ok((select sum((r->>4)::numeric) - sum((r->>5)::numeric) from jsonb_array_elements(rb_emergency_rows('tb_year')->'rows') r) is not null,
            'The trial balance comes out');
select t_ok((select bool_and((r->>8) = 'Everything (Director or FC)') from jsonb_array_elements(rb_emergency_rows('users')->'rows') r
             where r->>4 in ('Director', 'Financial Controller')), 'Users tab: Directors and the FC have everything; no passwords');
select t_ok(position('password' in rb_emergency_rows('users')::text) = 0, 'No password data in the users tab');
select t_err($$select rb_emergency_rows('nope')$$, 'Unknown dataset');

-- 3. The fallback app's data
select rb_fallback_pack() as fbp \gset
select t_ok(jsonb_array_length((:'fbp'::jsonb)->'users') = 3, 'The fallback app knows the 3 active users who have signed in');
select t_ok((select bool_and((u->'rights') ? 'sales.add') from jsonb_array_elements((:'fbp'::jsonb)->'users') u where u->>'email' = 'sales@example.com'),
            'Sales can make sales in the fallback app');
select t_ok((select not bool_or((u->'rights') ? 'sales.add') from jsonb_array_elements((:'fbp'::jsonb)->'users') u where u->>'email' = 'staff@example.com'),
            'AP cannot');
select t_ok(jsonb_array_length((:'fbp'::jsonb)->'products') >= 7, 'Packs and loose items to sell, with prices and stock');
select t_ok(jsonb_array_length((:'fbp'::jsonb)->'customers') >= 10 and jsonb_array_length((:'fbp'::jsonb)->'suppliers') > 0
            and jsonb_array_length((:'fbp'::jsonb)->'money') > 0 and jsonb_array_length((:'fbp'::jsonb)->'expense_categories') > 0,
            'Customers, suppliers, cash and bank accounts and expense categories');

-- 4. Loading entries
select (p->>'item_id')::int as item, (p->>'pack_id')::int as pack, (p->>'retail_paise')::bigint as price, (p->>'stock')::numeric as stock
from jsonb_array_elements((:'fbp'::jsonb)->'products') p where p->>'pack_id' is not null and (p->>'stock')::numeric >= 5 order by p->>'key' limit 1 \gset
select (c->>'id')::int as walk from jsonb_array_elements((:'fbp'::jsonb)->'customers') c where (c->>'walk_in')::boolean limit 1 \gset
select id as cust from customers where not is_walk_in and kind = 'retail' and credit_limit_paise is null and is_active order by id limit 1 \gset
select id as sup from suppliers where is_active order by id limit 1 \gset
select (select count(*) from doc_counters where series like '%Inv') as inv_counters, coalesce((select last_no from doc_counters where series = 'DEMO-Inv'), 0) as before_no \gset

-- A sale at a price different from Masters (the invoice already given keeps it), on part credit.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-sale-1', 'kind', 'sale', 'fb_no', 'FB-2026-0001', 'entered_by', 'SALES@example.com',
  'data', jsonb_build_object('customer_id', :cust, 'invoice_date', current_date, 'channel', 'retail', 'payment_mode', 'cash', 'paid_paise', 10000,
    'lines', jsonb_build_array(jsonb_build_object('item_id', :item, 'pack_id', :pack, 'packs', 2, 'rate_paise', :price + 500)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded' and (:'r'::jsonb)->>'app_ref' = 'FB-2026-0001', 'A fallback sale is loaded as invoice FB-2026-0001');
select t_ok((select total_paise = 2 * (:price + 500) and outstanding_paise = 2 * (:price + 500) - 10000 and paid_at_sale_paise = 10000
                    and entered_by = (select id from app_users where email = 'sales@example.com') and note like '%FB-2026-0001%'
             from sales where invoice_no = 'FB-2026-0001'), 'It keeps the price on the invoice, the part paid, and who entered it');
select t_ok((select count(*) from journals where source_ref = 'FB-2026-0001' and status = 'posted') = 1, 'Its journal is posted under the FB number');
select t_ok((select count(*) from stock_moves where doc_no = 'FB-2026-0001') = 1, 'The stock leaves finished goods');
select t_ok(coalesce((select last_no from doc_counters where series = 'Inv'), 0) = 0, 'The app''s own invoice numbers are not used up');

-- Again: nothing doubles.
select t_ok(rb_fallback_load(jsonb_build_object('entry_id', 'e-sale-1', 'kind', 'sale', 'fb_no', 'FB-2026-0001', 'entered_by', 'sales@example.com',
  'data', '{}'::jsonb), 'info.ruchibuds@gmail.com')->>'status' = 'already', 'Loading the same entry again posts nothing');
select t_ok((select count(*) from sales where invoice_no = 'FB-2026-0001') = 1, 'Still one invoice');
select t_ok(rb_fallback_load(jsonb_build_object('entry_id', 'e-other', 'kind', 'sale', 'fb_no', 'FB-2026-0001', 'entered_by', 'sales@example.com',
  'data', '{}'::jsonb), 'info.ruchibuds@gmail.com')->>'status' = 'already', 'A number already in the app is not posted twice');

-- A receipt is set against the oldest unpaid invoices.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-rct-1', 'kind', 'receipt', 'fb_no', 'FB-RCT-2026-0001', 'entered_by', 'info.ruchibuds@gmail.com',
  'data', jsonb_build_object('customer_id', :cust, 'receipt_date', current_date, 'mode', 'upi', 'amount_paise', 5000, 'reference', 'UTR123')),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded', 'Receipt loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select t_ok((select outstanding_paise from sales where invoice_no = 'FB-2026-0001') = 2 * (:price + 500) - 15000
            or exists (select 1 from ar_allocations a join customer_receipts r on r.id = a.receipt_id where r.receipt_no = 'FB-RCT-2026-0001'),
            'It settles the oldest unpaid invoice');

-- Rights: AP cannot make sales, so their entry fails and nothing is posted.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-sale-2', 'kind', 'sale', 'fb_no', 'FB-2026-0002', 'entered_by', 'staff@example.com',
  'data', jsonb_build_object('customer_id', :walk, 'invoice_date', current_date, 'payment_mode', 'cash',
    'lines', jsonb_build_array(jsonb_build_object('item_id', :item, 'pack_id', :pack, 'packs', 1, 'rate_paise', :price)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'failed' and (:'r'::jsonb)->>'error' like '%right to make sales%', 'AP''s sale fails: ' || ((:'r'::jsonb)->>'error'));
select t_ok(not exists (select 1 from sales where invoice_no = 'FB-2026-0002'), 'Nothing of it was posted');
select t_ok((select status = 'failed' and error like '%right%' from fallback_loads where entry_id = 'e-sale-2'), 'The failure is noted');

-- More than the stock: fails, rest still loads.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-sale-3', 'kind', 'sale', 'fb_no', 'FB-2026-0003', 'entered_by', 'sales@example.com',
  'data', jsonb_build_object('customer_id', :walk, 'invoice_date', current_date, 'payment_mode', 'cash',
    'lines', jsonb_build_array(jsonb_build_object('item_id', :item, 'pack_id', :pack, 'packs', 100000, 'rate_paise', :price)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'failed', 'Selling more than the stock fails: ' || left((:'r'::jsonb)->>'error', 80));

-- A supplier payment, an expense and a direct purchase.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-pur-1', 'kind', 'purchase', 'fb_no', 'FB-PUR-2026-0001', 'entered_by', 'info.ruchibuds@gmail.com',
  'data', jsonb_build_object('supplier_id', :sup, 'purchase_date', current_date, 'payment_mode', 'credit', 'no_supplier_bill', false, 'bill_no', 'S-77',
    'lines', jsonb_build_array(jsonb_build_object('item_id', (select id from items where kind = 'raw' and is_active order by id limit 1),
      'unit_code', (select rb_pur_default_unit(id) from items where kind = 'raw' and is_active order by id limit 1), 'qty', 2, 'rate_paise', 15000)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded' and (:'r'::jsonb)->>'app_ref' like 'FB-PUR-2026-0001%', 'Direct purchase loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select rb_fallback_load(jsonb_build_object('entry_id', 'e-pay-1', 'kind', 'payment', 'fb_no', 'FB-PAY-2026-0001', 'entered_by', 'info.ruchibuds@gmail.com',
  'data', jsonb_build_object('supplier_id', :sup, 'pay_date', current_date, 'mode', 'cash', 'amount_paise', 30000)),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded', 'Supplier payment loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select t_ok(exists (select 1 from payment_allocations a join supplier_payments p on p.id = a.payment_id where p.payment_no = 'FB-PAY-2026-0001'),
            'It is set against the oldest unpaid bill');
select rb_fallback_load(jsonb_build_object('entry_id', 'e-exp-1', 'kind', 'expense', 'fb_no', 'FB-EXP-2026-0001', 'entered_by', 'info.ruchibuds@gmail.com',
  'data', jsonb_build_object('category_id', (select id from expense_categories where direction = 'out' and is_active order by sort limit 1),
    'expense_date', current_date, 'description', 'Gas cylinder', 'amount_paise', 95000, 'payment_mode', 'cash')),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded' and (:'r'::jsonb)->>'app_ref' like 'FB-EXP-2026-0001%', 'Expense loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));

-- Stock moves: production, wastage, and cash moved to the bank.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-prd-1', 'kind', 'production', 'fb_no', 'FB-PRD-2026-0001', 'entered_by', 'info.ruchibuds@gmail.com',
  'data', jsonb_build_object('batch_date', current_date, 'output_item_id', 20,
    'inputs', jsonb_build_array(jsonb_build_object('item_id', 16, 'qty', 1, 'unit', 'kg')),
    'outputs', jsonb_build_array(jsonb_build_object('pack_id', 6, 'packs', 5)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded' and (:'r'::jsonb)->>'app_ref' = 'FB-PRD-2026-0001', 'Production loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select rb_fallback_load(jsonb_build_object('entry_id', 'e-wo-1', 'kind', 'wastage', 'fb_no', 'FB-WO-2026-0001', 'entered_by', 'info.ruchibuds@gmail.com',
  'data', jsonb_build_object('adj_date', current_date, 'item_id', 16, 'qty', 100, 'unit', 'g', 'reason', 'Spilt')),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded', 'Wastage loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select rb_fallback_load(jsonb_build_object('entry_id', 'e-ctr-1', 'kind', 'transfer', 'fb_no', 'FB-CTR-2026-0001', 'entered_by', 'info.ruchibuds@gmail.com',
  'data', jsonb_build_object('transfer_date', current_date, 'from_account_id', (select id from money_accounts where kind = 'cash' limit 1),
    'to_account_id', (select id from money_accounts where kind = 'bank' limit 1), 'amount_paise', 1000)),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded' and (:'r'::jsonb)->>'app_ref' = 'FB-CTR-2026-0001', 'Cash to bank loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));

-- A return against the fallback invoice: approved by the Director loading it, credit note FB-CN-2026-0001.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-cn-1', 'kind', 'sales_return', 'fb_no', 'FB-CN-2026-0001', 'entered_by', 'sales@example.com',
  'data', jsonb_build_object('invoice_no', 'FB-2026-0001', 'return_date', current_date, 'reason', 'Seal broken', 'condition', 'discard',
    'lines', jsonb_build_array(jsonb_build_object('line_no', 1, 'packs', 1)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded' and (:'r'::jsonb)->>'app_ref' = 'FB-CN-2026-0001', 'Return loaded as credit note: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select t_ok((select status = 'posted' and entered_by = (select id from app_users where email = 'sales@example.com')
             and approved_by = (select id from app_users where email = 'info.ruchibuds@gmail.com') from sales_returns where return_no = 'FB-CN-2026-0001'),
            'Entered as Sales, approved by the Director as the second person');

-- A journal note: a draft for the FC.
select rb_fallback_load(jsonb_build_object('entry_id', 'e-jn-1', 'kind', 'journal_note', 'fb_no', 'FB-JN-2026-0001', 'entered_by', 'sales@example.com',
  'data', jsonb_build_object('note_date', current_date, 'text', 'Paid the electrician from my own pocket', 'amount_paise', 50000)),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded', 'Journal note loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select t_ok((select status = 'draft' and narration like 'Fallback note FB-JN-2026-0001 from Real Sales: Paid the electrician%' from journals
             where id = ((:'r'::jsonb)->>'app_id')::bigint), 'It is a draft journal with the note');
select t_ok(rb_fallback_load(jsonb_build_object('entry_id', 'e-jn-x', 'kind', 'journal_note', 'fb_no', 'FB-JN-2026-0001', 'entered_by', 'sales@example.com',
  'data', '{}'::jsonb), 'info.ruchibuds@gmail.com')->>'status' = 'already', 'A journal note is not made twice');

-- A phone order while the shop was down: placed in the app's shop orders (the shop must be open).
select rb_fallback_load(jsonb_build_object('entry_id', 'e-ord-1', 'kind', 'shop_order', 'fb_no', 'FB-ORD-2026-0001', 'entered_by', 'sales@example.com',
  'data', jsonb_build_object('name', 'Asha', 'phone', '9876543210', 'fulfil', 'pickup', 'pay_method', 'cod',
    'lines', jsonb_build_array(jsonb_build_object('pack_id', 7, 'packs', 1)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'failed' and (:'r'::jsonb)->>'error' like '%shop is closed%', 'With the shop switched off, the order is listed to place by hand');
reset role;
update app_settings set shop_open = true where id = 1;
set role service_role;
select rb_fallback_load(jsonb_build_object('entry_id', 'e-ord-1', 'kind', 'shop_order', 'fb_no', 'FB-ORD-2026-0001', 'entered_by', 'sales@example.com',
  'data', jsonb_build_object('name', 'Asha', 'phone', '9876543210', 'fulfil', 'pickup', 'pay_method', 'cod',
    'lines', jsonb_build_array(jsonb_build_object('pack_id', 7, 'packs', 1)))),
  'info.ruchibuds@gmail.com') as r \gset
select t_ok((:'r'::jsonb)->>'status' = 'loaded' and (:'r'::jsonb)->>'app_ref' = 'FB-ORD-2026-0001', 'Shop order loaded: ' || coalesce((:'r'::jsonb)->>'app_ref', (:'r'::jsonb)->>'error'));
select t_ok((select tries from fallback_loads where entry_id = 'e-ord-1') = 2, 'The second try is counted');

-- Only a Director or the FC can load.
select t_err($$select rb_fallback_load('{"entry_id":"x","kind":"sale","fb_no":"FB-2026-0009","entered_by":"sales@example.com"}', 'sales@example.com')$$,
             'Only a Director or the FC');
select t_err($$select rb_fallback_load('{"entry_id":"x","kind":"sale","fb_no":"FB-2026-0009","entered_by":"sales@example.com"}', 'nobody@example.com')$$,
             'not a user of the app');
select t_ok((select count(*) from fallback_loads where status = 'loaded') = 13 and (select count(*) from fallback_loads where status = 'failed') = 2,
            'Thirteen entries loaded, two failed');

-- After a load the normal numbers carry on.
reset role;
select t_ok(rb_next_doc_no('Inv', current_date) like 'Inv/%/00001', 'The next app invoice is Inv/YYMM/00001 as usual');
select 'ALL FALLBACK TESTS PASSED';
