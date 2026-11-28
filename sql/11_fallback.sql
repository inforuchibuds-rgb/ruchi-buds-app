-- =====================================================================
-- RUCHI BUDS APP · Emergency workbook and fallback app
-- File: 11_fallback.sql · Version 1.0 · 28-Nov-2026
--
-- What this file sets up (all of it is used only by the Google Apps
-- Script, with the secret key; the app's screens cannot call it):
--   - the data for the emergency workbook ("Ruchi Buds Emergency"), a
--     Google Sheet refreshed every night with an Excel copy every Sunday:
--     balances owed, cash and bank, stock, customers, suppliers, items and
--     prices, open invoices and bills, shop orders, loans, the trial
--     balance, the chart of accounts, the last 3 months of journals, and
--     users and their rights (never passwords);
--   - the data the fallback app needs to keep trading when the app is
--     down: customers, packs and prices, stock, suppliers, cash and bank
--     accounts, expense categories, and who may do what;
--   - loading the fallback entries into the app once it is back. Each
--     entry is posted through the app's own rules, as the person who
--     entered it (their rights are checked), and keeps its fallback
--     number (FB-2026-0001 for an invoice) as its number in the app. An
--     entry is loaded once only: pressing "Load into app" again skips it.
--
-- Run 01 to 10 first. Then: Supabase -> SQL Editor -> New query -> paste
-- this whole file -> Run. It is safe to run again. If an earlier file is
-- ever run again, run the later files again straight after it, in order,
-- ending with this one.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. What was loaded from the fallback app
-- ---------------------------------------------------------------------

create table if not exists fallback_loads (
  entry_id     text primary key,
  kind         text not null,
  fb_no        text not null,
  entered_by   text,
  status       text not null check (status in ('loaded', 'failed')),
  app_ref      text,
  app_id       bigint,
  error        text,
  tries        int not null default 1,
  loaded_by    uuid,
  first_try_at timestamptz not null default now(),
  loaded_at    timestamptz
);

alter table fallback_loads drop constraint if exists fallback_loads_kind_check;
alter table fallback_loads add constraint fallback_loads_kind_check check (kind in ('sale', 'receipt', 'payment', 'expense', 'purchase',
  'production', 'wastage', 'transfer', 'sales_return', 'journal_note', 'shop_order'));

alter table backup_log drop constraint if exists backup_log_kind_check;
alter table backup_log add constraint backup_log_kind_check
  check (kind in ('nightly', 'manual', 'ping', 'restore', 'sheets', 'drill', 'emergency', 'fallback'));

-- ---------------------------------------------------------------------
-- 2. Document numbers: a fallback entry keeps its own number
-- ---------------------------------------------------------------------

-- As in module 1, plus: while a fallback entry is being loaded, the
-- number for its series (Inv, RCT, PAY, EXP, GRN, PRD, WO, CTR, CN or ORD) is its fallback
-- number, used once. The app's running numbers are not used up.
create or replace function rb_next_doc_no(p_series text, p_doc_date date)
returns text language plpgsql security definer set search_path = public as $$
declare v_no bigint; v_fb text := nullif(current_setting('rb.fallback_no', true), '');
begin
  if v_fb is not null and regexp_replace(p_series, '^(DEMO-|TRN-)', '') = current_setting('rb.fallback_series', true) then
    perform set_config('rb.fallback_no', '', true);
    return v_fb;
  end if;
  insert into doc_counters (series, last_no) values (p_series, 1)
  on conflict (series) do update set last_no = doc_counters.last_no + 1
  returning last_no into v_no;
  return p_series || '/' || to_char(p_doc_date, 'YYMM') || '/' || lpad(v_no::text, 5, '0');
end $$;

-- ---------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------

create or replace function rb_fb_service()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the Apps Script (with the secret key) can do this.';
  end if;
end $$;

-- The active app user with this email, signed in to the app at least once.
create or replace function rb_fb_user(p_email text)
returns app_users language plpgsql stable security definer set search_path = public as $$
declare u app_users;
begin
  select * into u from app_users where lower(email) = lower(trim(coalesce(p_email, '')));
  if u.id is null then raise exception '% is not a user of the app.', coalesce(p_email, '(no email)'); end if;
  if u.status <> 'active' or u.auth_id is null then
    raise exception '% (%) is not an active user of the app, so their entry cannot be posted. Switch them on in Users, or enter it by hand.',
      u.full_name, u.email;
  end if;
  return u;
end $$;

-- For the rest of this request, act as that user: the app's own checks
-- (rights, audit log, "entered by") then see them as the person signed in.
create or replace function rb_fb_act_as(p_user app_users)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('request.jwt.claim.sub', p_user.auth_id::text, true);
end $$;

-- Read the reports as the first active Director or FC (read only).
create or replace function rb_fb_as_admin()
returns void language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  select u.auth_id into v from app_users u join user_categories c on c.id = u.category_id
  where c.is_protected and u.status = 'active' and u.auth_id is not null
  order by c.id, u.created_at limit 1;
  if v is null then
    raise exception 'The emergency copy needs at least one active Director or FC who has signed in to the app.';
  end if;
  perform set_config('request.jwt.claim.sub', v::text, true);
end $$;

create or replace function rb_fb_rs(p bigint)
returns numeric language sql immutable as $$ select round(coalesce(p, 0) / 100.0, 2) $$;

-- ---------------------------------------------------------------------
-- 4. The emergency workbook's data
-- ---------------------------------------------------------------------

create or replace function rb_emergency_datasets()
returns setof text language plpgsql security definer set search_path = public as $$
begin
  perform rb_fb_service();
  return query select unnest(array['owed_customers', 'owed_suppliers', 'loans_due', 'cash_bank', 'stock', 'customers',
    'suppliers', 'items_prices', 'open_invoices', 'open_bills', 'shop_orders', 'loans', 'tb_month', 'tb_year', 'coa',
    'journals', 'users']);
end $$;

-- One page of a dataset: {cols: [...], rows: [[...], ...]}. Amounts in rupees.
create or replace function rb_emergency_rows(p_name text, p_offset int default 0, p_limit int default 1000)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cols jsonb; v_rows jsonb; v_lim int := least(greatest(p_limit, 1), 5000); v_off int := greatest(p_offset, 0);
        v_today date := (now() at time zone 'Asia/Kolkata')::date; v_fy date;
begin
  perform rb_fb_service();
  perform rb_fb_as_admin();
  v_fy := rb_fy_start(v_today);
  if p_name = 'owed_customers' then
    v_cols := '["Code","Customer","Type","Phone","Owed ₹","Not yet due ₹","1-30 days ₹","31-60 days ₹","61-90 days ₹","Over 90 days ₹","Oldest due","Credit limit ₹","Over limit","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(code, name, kind, phone, rb_fb_rs(balance_paise), rb_fb_rs(not_due_paise),
             rb_fb_rs(d1_30_paise), rb_fb_rs(d31_60_paise), rb_fb_rs(d61_90_paise), rb_fb_rs(over_90_paise), oldest_due,
             case when credit_limit_paise is not null then rb_fb_rs(credit_limit_paise) end,
             case when over_limit then 'Yes' else '' end, case when is_demo then 'DEMO' else '' end)
             order by oldest_due nulls last, balance_paise desc), '[]') into v_rows
    from (select * from rb_customer_balances(v_today) where balance_paise <> 0
          order by oldest_due nulls last, balance_paise desc limit v_lim offset v_off) b;
  elsif p_name = 'owed_suppliers' then
    v_cols := '["Code","Supplier","Type","We owe ₹","Open bills","Oldest bill","Days since","Overdue ₹","Credit days","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(code, name, kind, rb_fb_rs(balance_paise), open_bills, oldest_bill, oldest_days,
             rb_fb_rs(overdue_paise), credit_days, case when is_demo then 'DEMO' else '' end)
             order by oldest_bill nulls last, balance_paise desc), '[]') into v_rows
    from (select * from rb_supplier_balances(v_today) where balance_paise <> 0
          order by oldest_bill nulls last, balance_paise desc limit v_lim offset v_off) b;
  elsif p_name = 'loans_due' then
    v_cols := '["Due date","Loan or lease","Name","Lender","Instalment ₹","Interest ₹","Principal ₹","Overdue","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(s.due_date, l.loan_no, l.name, l.lender, rb_fb_rs(s.payment_paise),
             rb_fb_rs(s.interest_paise), rb_fb_rs(s.principal_paise), case when s.due_date < v_today then 'Yes' else '' end,
             case when l.is_demo then 'DEMO' else '' end) order by s.due_date, l.loan_no), '[]') into v_rows
    from (select * from loan_schedule where paid_entry_id is null and due_date <= v_today + 30
          order by due_date, loan_id limit v_lim offset v_off) s
    join loans l on l.id = s.loan_id and l.status = 'active';
  elsif p_name = 'cash_bank' then
    v_cols := '["Account","Kind","Bank","Last 4 digits","UPI ID","Ledger code","Balance ₹","Main account","Last entry"]';
    select coalesce(jsonb_agg(jsonb_build_array(m.name, m.kind, m.bank_name, m.account_last4, m.upi_id, m.account_code,
             rb_fb_rs(rb_cb_balance(m.account_code, v_today)), case when m.is_default then 'Yes' else '' end,
             (select max(jl.journal_date) from journal_lines jl join journals j on j.id = jl.journal_id
              where jl.account_code = m.account_code and j.status in ('posted', 'reversed')))
             order by m.kind, m.sort, m.name), '[]') into v_rows
    from (select * from money_accounts where is_active order by kind, sort, name limit v_lim offset v_off) m;
  elsif p_name = 'stock' then
    v_cols := '["Item code","Item","Kind","Pack","Packs","Quantity","Unit","Value ₹","Average cost ₹ per unit","Note"]';
    select coalesce(jsonb_agg(jsonb_build_array(i.code, i.name, i.kind, pt.name, case when s.pack_id is not null then trim_scale(s.packs) end,
             trim_scale(s.qty), i.base_unit, rb_fb_rs(s.val),
             case when s.qty > 0 then round(s.val / s.qty / 100.0, 4) end,
             case when s.qty <= 0 then 'Out of stock' else '' end)
             order by i.kind, i.name, pt.name nulls first), '[]') into v_rows
    from (select m.item_id, m.pack_id, sum(m.qty_base) qty, sum(coalesce(m.packs, 0)) packs, sum(m.value_paise)::bigint val
          from stock_moves m where m.move_date <= v_today group by 1, 2
          order by 1, 2 limit v_lim offset v_off) s
    join items i on i.id = s.item_id
    left join product_packs pp on pp.id = s.pack_id left join pack_types pt on pt.id = pp.pack_type_id;
  elsif p_name = 'customers' then
    v_cols := '["Code","Name","Type","Phone","Email","Address","GSTIN","State code","Contact person","Credit limit ₹","Credit days","Walk-in","Active","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(code, name, kind, phone, email, address, gstin, state_code, contact_person,
             case when credit_limit_paise is not null then rb_fb_rs(credit_limit_paise) end, credit_days,
             case when is_walk_in then 'Yes' else '' end, case when is_active then 'Yes' else 'No' end,
             case when is_demo then 'DEMO' else '' end) order by name), '[]') into v_rows
    from (select * from customers order by name limit v_lim offset v_off) c;
  elsif p_name = 'suppliers' then
    v_cols := '["Code","Name","Type","Phone","Email","Address","GSTIN","State code","Contact person","Credit days","Usually no bill","Active","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(code, name, kind, phone, email, address, gstin, state_code, contact_person, credit_days,
             case when usually_no_bill then 'Yes' else '' end, case when is_active then 'Yes' else 'No' end,
             case when is_demo then 'DEMO' else '' end) order by name), '[]') into v_rows
    from (select * from suppliers order by name limit v_lim offset v_off) s;
  elsif p_name = 'items_prices' then
    v_cols := '["Item code","Item","Kind","Pack","Net quantity","Unit","Retail ₹","Trader ₹","Online ₹","HSN","GST %","Active","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(code, item, kind, pack, net, unit, retail, trader, online, hsn, gst, active, demo)
             order by item, pack nulls first), '[]') into v_rows
    from (select * from (
            select i.code, i.name item, i.kind, pt.name pack, trim_scale(pp.net_qty) net, i.base_unit unit,
                   rb_fb_rs(pp.retail_price_paise) retail, rb_fb_rs(pp.trader_price_paise) trader, rb_fb_rs(pp.online_price_paise) online,
                   i.hsn_code hsn, i.gst_rate gst, case when pp.is_active and i.is_active then 'Yes' else 'No' end active,
                   case when pp.is_demo then 'DEMO' else '' end demo
            from product_packs pp join items i on i.id = pp.item_id join pack_types pt on pt.id = pp.pack_type_id
            union all
            select i.code, i.name, i.kind, 'Loose, per ' || case i.base_unit when 'g' then 'kg' when 'ml' then 'litre' else i.base_unit end,
                   null, i.base_unit, rb_fb_rs(i.loose_price_paise), null, null, i.hsn_code, i.gst_rate,
                   case when i.is_active then 'Yes' else 'No' end, case when i.is_demo then 'DEMO' else '' end
            from items i where i.loose_price_paise is not null) z
          order by item, pack nulls first limit v_lim offset v_off) x;
  elsif p_name = 'open_invoices' then
    v_cols := '["Invoice","Date","Due by","Customer","Phone","Total ₹","Paid ₹","Still owed ₹","Days overdue","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(s.invoice_no, s.invoice_date, s.due_date, s.bill_name, s.bill_phone, rb_fb_rs(s.total_paise),
             rb_fb_rs(s.total_paise - s.outstanding_paise), rb_fb_rs(s.outstanding_paise),
             greatest(v_today - coalesce(s.due_date, s.invoice_date), 0), case when s.is_demo then 'DEMO' else '' end)
             order by coalesce(s.due_date, s.invoice_date), s.invoice_no), '[]') into v_rows
    from (select * from sales where status = 'open' and outstanding_paise > 0
          order by coalesce(due_date, invoice_date), invoice_no limit v_lim offset v_off) s;
  elsif p_name = 'open_bills' then
    v_cols := '["Kind","Our ref","Supplier bill no.","Bill date","Supplier","Total ₹","Paid ₹","Still owed ₹","Days since bill","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(k, ref, bill_no, bill_date, supplier, rb_fb_rs(total), rb_fb_rs(total - owed), rb_fb_rs(owed),
             v_today - bill_date, case when demo then 'DEMO' else '' end) order by bill_date, ref), '[]') into v_rows
    from (select * from (
            select 'Purchase' k, coalesce(p.po_no, (select g.grn_no from purchase_grns g where g.purchase_id = p.id order by g.id limit 1)) ref,
                   p.bill_no, coalesce(p.bill_date, p.purchase_date) bill_date, s.name supplier, p.bill_total_paise total,
                   p.outstanding_paise owed, p.is_demo demo
            from purchases p join suppliers s on s.id = p.supplier_id
            where p.bill_posted_at is not null and p.outstanding_paise > 0 and p.status not in ('cancelled', 'refused')
            union all
            select 'Expense', e.expense_no, e.bill_no, coalesce(e.bill_date, e.expense_date), coalesce(s.name, e.payee), e.total_paise,
                   e.outstanding_paise, e.is_demo
            from expenses e left join suppliers s on s.id = e.supplier_id
            where e.status = 'posted' and e.payment_mode = 'credit' and e.outstanding_paise > 0) z
          order by bill_date, ref limit v_lim offset v_off) b;
  elsif p_name = 'shop_orders' then
    v_cols := '["Order","Placed","Customer","Phone","Address","PIN code","Delivery or pickup","Pay by","Status","Total ₹","UPI reference","Customer note","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(o.order_no, to_char(o.placed_at at time zone 'Asia/Kolkata', 'DD-Mon-YYYY HH24:MI'),
             o.cust_name, o.cust_phone, o.cust_address, o.pin_code, o.fulfil, o.pay_method,
             case o.status when 'placed' then 'Waiting for payment' when 'payment_check' then 'UPI to check' when 'cod' then 'Cash on delivery'
                           else initcap(o.status) end,
             rb_fb_rs(o.total_paise), o.upi_ref, o.cust_note, case when o.is_demo then 'DEMO' else '' end) order by o.placed_at), '[]') into v_rows
    from (select * from shop_orders where status in ('payment_check', 'paid', 'cod', 'packed', 'dispatched')
            or (status = 'placed' and hold_until > now())
          order by placed_at limit v_lim offset v_off) o;
  elsif p_name = 'loans' then
    v_cols := '["Loan or lease","Kind","Name","Lender","Status","Start date","Rate %","Still owed ₹","Interest accrued ₹","Next due","Next instalment ₹","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(l.loan_no, l.kind, l.name, l.lender, l.status, l.start_date, coalesce(l.effective_rate, l.annual_rate),
             rb_fb_rs(b.owed), rb_fb_rs(b.accrued), n.due_date, rb_fb_rs(n.payment_paise), case when l.is_demo then 'DEMO' else '' end)
             order by l.loan_no), '[]') into v_rows
    from (select * from loans where status not in ('draft', 'cancelled') order by loan_no limit v_lim offset v_off) l
    cross join lateral rb_ll_bal(l.id, null, v_today) b
    left join lateral (select due_date, payment_paise from loan_schedule s where s.loan_id = l.id and s.paid_entry_id is null
                       order by due_date limit 1) n on true;
  elsif p_name in ('tb_month', 'tb_year') then
    v_cols := '["Code","Account","Statement","Opening ₹ (debit +)","Debit ₹","Credit ₹","Closing ₹ (debit +)"]';
    select coalesce(jsonb_agg(jsonb_build_array(account_code, account_name, statement, rb_fb_rs(opening_paise), rb_fb_rs(debit_paise),
             rb_fb_rs(credit_paise), rb_fb_rs(closing_paise)) order by account_code), '[]') into v_rows
    from (select * from rb_trial_balance(case when p_name = 'tb_month' then date_trunc('month', v_today)::date else v_fy end, v_today)
          order by account_code limit v_lim offset v_off) t;
  elsif p_name = 'coa' then
    v_cols := '["Code","Account","Class","Statement","Normal balance","Level","Status","Sub-ledger","Cash flow","Used by Ruchi Buds"]';
    select coalesce(jsonb_agg(jsonb_build_array(code, coalesce(local_name, name), class, statement, normal_balance, level, status,
             subledger, cash_flow, case when e002_active then 'Yes' else '' end) order by code), '[]') into v_rows
    from (select * from accounts order by code limit v_lim offset v_off) a;
  elsif p_name = 'journals' then
    v_cols := '["Date","Journal","Source","Reference","Narration","Line","Account","Account name","Department","Debit ₹","Credit ₹","Customer or supplier","Line note","Status","DEMO"]';
    select coalesce(jsonb_agg(jsonb_build_array(j.journal_date, j.journal_no, j.source, j.source_ref, j.narration, jl.line_no, jl.account_code,
             coalesce(a.local_name, a.name), d.code, rb_fb_rs(jl.debit_paise), rb_fb_rs(jl.credit_paise),
             coalesce(c.name, s.name), jl.narration, j.status, case when jl.is_demo then 'DEMO' else '' end)
             order by j.journal_date, j.id, jl.line_no), '[]') into v_rows
    from (select jl.* from journal_lines jl join journals j on j.id = jl.journal_id
          where j.status in ('posted', 'reversed') and jl.journal_date >= (v_today - interval '3 months')::date
          order by jl.journal_date, jl.journal_id, jl.line_no limit v_lim offset v_off) jl
    join journals j on j.id = jl.journal_id join accounts a on a.code = jl.account_code
    left join departments d on d.id = jl.department_id
    left join customers c on c.id = jl.customer_id left join suppliers s on s.id = jl.supplier_id;
  elsif p_name = 'users' then
    v_cols := '["Name","Short name","Email","Phone","Role","Status","Last sign-in","Learning phase ends","Rights"]';
    select coalesce(jsonb_agg(jsonb_build_array(u.full_name, u.short_name, u.email, u.phone, c.name, u.status,
             to_char(u.last_login_at at time zone 'Asia/Kolkata', 'DD-Mon-YYYY HH24:MI'), u.learning_phase_end,
             case when c.is_protected then 'Everything (Director or FC)'
                  else (select string_agg(x, ', ' order by x) from rb_user_perms(u.id) x) end)
             order by c.id, u.full_name), '[]') into v_rows
    from (select * from app_users order by category_id, full_name limit v_lim offset v_off) u
    join user_categories c on c.id = u.category_id;
  else
    raise exception 'Unknown dataset %.', p_name;
  end if;
  return jsonb_build_object('cols', v_cols, 'rows', v_rows);
end $$;

-- ---------------------------------------------------------------------
-- 5. What the fallback app needs (one JSON file in Drive, made nightly)
-- ---------------------------------------------------------------------

create or replace function rb_fallback_pack()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date; v jsonb;
begin
  perform rb_fb_service();
  perform rb_fb_as_admin();
  select jsonb_build_object(
    'taken_at', now(),
    'as_of', v_today,
    'firm', (select jsonb_build_object('firm_name', firm_name, 'legal_form', legal_form, 'address', address, 'phone', phone, 'email', email,
               'fssai_no', fssai_no, 'firm_reg_no', firm_reg_no, 'llpin', llpin, 'gstin', gstin, 'invoice_footer', invoice_footer,
               'wordmark_url', case when wordmark_url like 'data:image/%' then wordmark_url end, 'training_mode', training_mode)
             from app_settings where id = 1),
    'users', coalesce((select jsonb_agg(jsonb_build_object('email', lower(u.email), 'name', u.full_name, 'short_name', u.short_name,
               'role', c.name, 'protected', c.is_protected,
               'rights', (select coalesce(jsonb_agg(x), '[]') from rb_user_perms(u.id) x
                          where x in ('sales.add', 'sales.edit', 'receipts.add', 'purchases.add', 'cash_bank.add', 'power.restore',
                                      'stock.add', 'production.add', 'sales.approve', 'shop.edit', 'accounts.add',
                                      'power.see_totals', 'customers.view', 'sales.view', 'stock.view', 'cash_bank.view', 'purchases.view'))))
               from app_users u join user_categories c on c.id = u.category_id
               where u.status = 'active' and u.auth_id is not null), '[]'),
    'customers', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'name', c.name, 'kind', c.kind, 'phone', c.phone,
               'email', c.email, 'address', c.address, 'walk_in', c.is_walk_in, 'credit_limit_paise', c.credit_limit_paise,
               'credit_days', c.credit_days, 'balance_paise', coalesce(b.balance_paise, 0), 'is_demo', c.is_demo) order by c.is_walk_in desc, c.name)
               from customers c left join rb_customer_balances(v_today) b on b.customer_id = c.id where c.is_active), '[]'),
    'products', coalesce((select jsonb_agg(p order by p->>'name') from (
               select jsonb_build_object('key', 'p' || pp.id, 'item_id', i.id, 'pack_id', pp.id, 'name', i.name || ', ' || pt.name,
                 'retail_paise', pp.retail_price_paise, 'trader_paise', pp.trader_price_paise, 'online_paise', pp.online_price_paise,
                 'stock', coalesce((select sum(m.packs) from stock_moves m where m.item_id = i.id and m.pack_id = pp.id), 0),
                 'unit', 'pack', 'kind', i.kind,
                 'in_shop', exists (select 1 from shop_products sp where sp.pack_id = pp.id and sp.visible),
                 'cod_allowed', coalesce((select sp.cod_allowed from shop_products sp where sp.pack_id = pp.id), false),
                 'is_demo', pp.is_demo) p
               from product_packs pp join items i on i.id = pp.item_id join pack_types pt on pt.id = pp.pack_type_id
               where pp.is_active and i.is_active and (i.kind = 'finished' or (i.kind = 'byproduct' and i.byproduct_use = 'sellable'))
               union all
               select jsonb_build_object('key', 'i' || i.id, 'item_id', i.id, 'pack_id', null, 'name', i.name || ' (loose)',
                 'retail_paise', i.loose_price_paise, 'trader_paise', i.loose_price_paise, 'online_paise', i.loose_price_paise,
                 'stock', coalesce((select sum(m.qty_base) from stock_moves m where m.item_id = i.id and m.pack_id is null), 0)
                          / case when i.base_unit in ('g', 'ml') then 1000 else 1 end,
                 'unit', case i.base_unit when 'g' then 'kg' when 'ml' then 'l' else i.base_unit end, 'base_unit', i.base_unit,
                 'kind', i.kind, 'is_demo', i.is_demo)
               from items i where i.is_active and i.sells_by <> 'pack' and i.loose_price_paise is not null
                 and (i.kind = 'finished' or (i.kind = 'byproduct' and i.byproduct_use = 'sellable'))) z), '[]'),
    'buy_items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'code', i.code, 'name', i.name, 'kind', i.kind,
               'base_unit', i.base_unit, 'unit', rb_pur_default_unit(i.id),
               'units', (select jsonb_agg(u2.code order by u2.to_base) from units u2 join units b on b.code = i.base_unit
                         where u2.dimension = b.dimension),
               'stock', coalesce((select sum(m.qty_base) from stock_moves m where m.item_id = i.id), 0), 'is_demo', i.is_demo) order by i.name)
               from items i where i.is_active and i.kind in ('raw', 'packaging')), '[]'),
    -- Every stock item (for production inputs and wastage).
    'stock_items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'kind', i.kind, 'base_unit', i.base_unit,
               'unit', rb_pur_default_unit(i.id), 'sells_by', i.sells_by,
               'units', (select jsonb_agg(u2.code order by u2.to_base) from units u2 join units b on b.code = i.base_unit
                         where u2.dimension = b.dimension),
               'stock', coalesce((select sum(m.qty_base) from stock_moves m where m.item_id = i.id and m.pack_id is null), 0),
               'is_demo', i.is_demo) order by i.kind, i.name)
               from items i where i.is_active), '[]'),
    -- Invoices of the last 120 days, for returns.
    'invoices', coalesce((select jsonb_agg(jsonb_build_object('invoice_no', s.invoice_no, 'date', s.invoice_date, 'customer_id', s.customer_id,
               'customer', s.bill_name, 'phone', s.bill_phone,
               'lines', (select jsonb_agg(jsonb_build_object('line_no', l.line_no, 'name', l.description, 'packs', l.packs,
                           'item_id', l.item_id, 'pack_id', l.pack_id,
                           'qty', case when l.packs is null then round(l.qty_base / case when i.base_unit in ('g', 'ml') then 1000 else 1 end, 3) end,
                           'unit', case when l.packs is null then case i.base_unit when 'g' then 'kg' when 'ml' then 'l' else i.base_unit end end,
                           'total_paise', l.total_paise,
                           'returned', coalesce((select sum(coalesce(x.packs, round(x.qty_base / case when i.base_unit in ('g', 'ml') then 1000 else 1 end, 3)))
                                                 from sales_return_lines x join sales_returns r on r.id = x.return_id
                                                 where x.sale_line_id = l.id and r.status in ('posted', 'awaiting_approval')), 0))
                         order by l.line_no) from sale_lines l join items i on i.id = l.item_id where l.sale_id = s.id),
               'is_demo', s.is_demo) order by s.invoice_date desc, s.id desc)
               from sales s where s.status <> 'cancelled' and s.invoice_date >= v_today - 120), '[]'),
    'suppliers', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'phone', s.phone,
               'usually_no_bill', s.usually_no_bill, 'balance_paise', coalesce(b.balance_paise, 0), 'is_demo', s.is_demo) order by s.name)
               from suppliers s left join rb_supplier_balances(v_today) b on b.supplier_id = s.id where s.is_active), '[]'),
    'money', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'kind', m.kind, 'is_default', m.is_default,
               'upi_id', m.upi_id, 'balance_paise', rb_cb_balance(m.account_code, v_today)) order by m.kind, m.is_default desc, m.sort)
               from money_accounts m where m.is_active), '[]'),
    'expense_categories', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'hint', e.hint) order by e.sort, e.name)
               from expense_categories e where e.is_active and e.direction = 'out'), '[]'),
    'loaded', coalesce((select jsonb_agg(entry_id) from fallback_loads where status = 'loaded'), '[]'))
  into v;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 6. Loading one fallback entry into the app
-- ---------------------------------------------------------------------

-- p: entry_id, kind ('sale' | 'receipt' | 'payment' | 'expense' | 'purchase'), fb_no,
--    entered_by (email), data (what the app's own function takes: see each kind below).
-- p_loader: the email of the Director or FC who pressed "Load into app".
-- Returns {status: 'loaded' | 'already' | 'failed', app_ref, error}.
create or replace function rb_fallback_load(p jsonb, p_loader text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id text := nullif(trim(p->>'entry_id'), ''); v_kind text := p->>'kind'; v_fb text := nullif(trim(p->>'fb_no'), '');
        d jsonb := coalesce(p->'data', '{}'); v_loader app_users; v_u app_users; v_prev fallback_loads; v_ref text; v_app bigint;
        v_err text; v_series text; r jsonb; v_left bigint; v_alloc jsonb; x record; v_note text;
begin
  perform rb_fb_service();
  if v_id is null or v_fb is null then raise exception 'A fallback entry needs its entry id and its FB number.'; end if;
  if v_kind is null or v_kind not in ('sale', 'receipt', 'payment', 'expense', 'purchase', 'production', 'wastage', 'transfer',
                                       'sales_return', 'journal_note', 'shop_order') then
    raise exception 'Unknown kind of fallback entry: %.', coalesce(v_kind, '(none)');
  end if;
  v_loader := rb_fb_user(p_loader);
  if not rb_user_has(v_loader.id, 'power.restore') then
    raise exception 'Only a Director or the FC can load fallback entries into the app.';
  end if;

  -- Loaded before? Then nothing is posted again.
  select * into v_prev from fallback_loads where entry_id = v_id;
  if v_prev.status = 'loaded' then
    return jsonb_build_object('status', 'already', 'app_ref', v_prev.app_ref, 'app_id', v_prev.app_id);
  end if;
  v_series := case v_kind when 'sale' then 'Inv' when 'receipt' then 'RCT' when 'payment' then 'PAY' when 'expense' then 'EXP'
                when 'purchase' then 'GRN' when 'production' then 'PRD' when 'wastage' then 'WO' when 'transfer' then 'CTR'
                when 'sales_return' then 'CN' when 'shop_order' then 'ORD' else '-' end;
  -- Its number already in the app (entered by hand with the same number)? Then it is there already.
  v_ref := case v_kind
    when 'sale' then (select invoice_no from sales where invoice_no = v_fb)
    when 'receipt' then (select receipt_no from customer_receipts where receipt_no = v_fb)
    when 'payment' then (select payment_no from supplier_payments where payment_no = v_fb)
    when 'expense' then (select expense_no from expenses where expense_no = v_fb)
    when 'purchase' then (select grn_no from purchase_grns where grn_no = v_fb)
    when 'production' then (select batch_no from production_batches where batch_no = v_fb)
    when 'wastage' then (select adj_no from stock_adjustments where adj_no = v_fb)
    when 'transfer' then (select transfer_no from money_transfers where transfer_no = v_fb)
    when 'sales_return' then (select return_no from sales_returns where return_no = v_fb or reason like '%' || v_fb || '%' limit 1)
    when 'shop_order' then (select order_no from shop_orders where order_no = v_fb)
    else (select 'Draft journal ' || id from journals where narration like 'Fallback note ' || v_fb || '%' limit 1) end;
  if v_ref is not null then
    insert into fallback_loads (entry_id, kind, fb_no, entered_by, status, app_ref, loaded_by, loaded_at)
    values (v_id, v_kind, v_fb, p->>'entered_by', 'loaded', v_ref, v_loader.id, now())
    on conflict (entry_id) do update set status = 'loaded', app_ref = excluded.app_ref, error = null, loaded_by = excluded.loaded_by,
      loaded_at = now(), tries = fallback_loads.tries + 1;
    return jsonb_build_object('status', 'already', 'app_ref', v_ref);
  end if;

  begin
    v_u := rb_fb_user(p->>'entered_by');
    perform rb_fb_act_as(v_u);
    v_note := 'Fallback entry ' || v_fb || ' (app was down)';
    perform set_config('rb.fallback_series', v_series, true);
    perform set_config('rb.fallback_no', v_fb, true);

    if v_kind = 'sale' then
      -- d: customer_id, invoice_date, channel, payment_mode, paid_paise, payment_ref, note,
      --    lines [{item_id, pack_id, packs} or {item_id, qty, unit}, rate_paise, discount_paise]
      if not rb_user_has(v_u.id, 'sales.add') then raise exception '% does not have the right to make sales in the app.', v_u.full_name; end if;
      -- The invoice was already given to the customer: it keeps the prices on it.
      perform set_config('rb.shop_order', '0', true);
      r := rb_sal_save(d || jsonb_build_object('doc_type', 'invoice', 'note', concat_ws('. ', nullif(d->>'note', ''), v_note)), v_u.id, false);
      perform set_config('rb.shop_order', '', true);
      v_app := (r->>'id')::bigint; v_ref := r->>'invoice_no';

    elsif v_kind = 'receipt' then
      -- d: customer_id, receipt_date, mode, amount_paise, reference, note. Set against the oldest unpaid invoices.
      if not rb_user_has(v_u.id, 'receipts.add') then raise exception '% does not have the right to record customer receipts in the app.', v_u.full_name; end if;
      v_left := coalesce(rb_int(d, 'amount_paise'), 0); v_alloc := '[]';
      for x in select id, outstanding_paise from sales where customer_id = rb_int(d, 'customer_id') and status = 'open' and outstanding_paise > 0
               order by coalesce(due_date, invoice_date), id loop
        exit when v_left <= 0;
        v_alloc := v_alloc || jsonb_build_array(jsonb_build_object('sale_id', x.id, 'amount_paise', least(v_left, x.outstanding_paise)));
        v_left := v_left - least(v_left, x.outstanding_paise);
      end loop;
      v_app := rb_sal_receive(d || jsonb_build_object('note', concat_ws('. ', nullif(d->>'note', ''), v_note), 'allocations', v_alloc), v_u.id, false);
      select receipt_no into v_ref from customer_receipts where id = v_app;

    elsif v_kind = 'payment' then
      -- d: supplier_id, pay_date, mode, amount_paise, reference, note. Set against the oldest unpaid bills.
      if not (rb_user_has(v_u.id, 'purchases.add') or rb_user_has(v_u.id, 'cash_bank.add')) then
        raise exception '% does not have the right to pay suppliers in the app.', v_u.full_name;
      end if;
      v_left := coalesce(rb_int(d, 'amount_paise'), 0); v_alloc := '[]';
      for x in select * from (
                 select 'purchase_id' k, id, outstanding_paise o, coalesce(bill_date, purchase_date) dt from purchases
                 where supplier_id = rb_int(d, 'supplier_id') and bill_posted_at is not null and open_discrepancies = 0
                   and outstanding_paise > 0 and status not in ('cancelled', 'refused')
                 union all
                 select 'expense_id', id, outstanding_paise, coalesce(bill_date, expense_date) from expenses
                 where supplier_id = rb_int(d, 'supplier_id') and status = 'posted' and payment_mode = 'credit' and outstanding_paise > 0) z
               order by dt, id loop
        exit when v_left <= 0;
        v_alloc := v_alloc || jsonb_build_array(jsonb_build_object(x.k, x.id, 'amount_paise', least(v_left, x.o)));
        v_left := v_left - least(v_left, x.o);
      end loop;
      v_app := rb_pur_pay(d || jsonb_build_object('note', concat_ws('. ', nullif(d->>'note', ''), v_note), 'allocations', v_alloc), v_u.id, false);
      select payment_no into v_ref from supplier_payments where id = v_app;

    elsif v_kind = 'expense' then
      -- d: category_id, expense_date, payee, description, amount_paise, payment_mode, reference, bill_no
      if not rb_user_has(v_u.id, 'cash_bank.add') then raise exception '% does not have the right to enter expenses in the app.', v_u.full_name; end if;
      v_app := rb_cb_save_expense(d - 'id' || jsonb_build_object('description', concat_ws(' · ', nullif(d->>'description', ''), v_fb)), v_u.id, false);
      select expense_no || case when status = 'awaiting_approval' then ' (waiting for approval in the app)' else '' end
        into v_ref from expenses where id = v_app;

    elsif v_kind = 'production' then
      -- d: as the Production screen: batch_date, output_item_id, inputs [{item_id, qty, unit}], outputs [{pack_id, packs} or {qty, unit}], note
      if not rb_user_has(v_u.id, 'production.add') then raise exception '% does not have the right to enter production in the app.', v_u.full_name; end if;
      v_app := rb_stk_save_production(d || jsonb_build_object('note', concat_ws('. ', nullif(d->>'note', ''), v_note)), v_u.id, false);
      select batch_no into v_ref from production_batches where id = v_app;

    elsif v_kind = 'wastage' then
      -- d: adj_date, item_id, pack_id, packs or qty + unit, reason
      if not rb_user_has(v_u.id, 'stock.add') then raise exception '% does not have the right to write stock off in the app.', v_u.full_name; end if;
      v_app := rb_stk_save_adjustment(d || jsonb_build_object('kind', 'write_off', 'reason', concat_ws(' · ', nullif(d->>'reason', ''), v_fb)), v_u.id, false);
      select adj_no || case when status = 'awaiting_approval' then ' (waiting for approval in the app)' else '' end
        into v_ref from stock_adjustments where id = v_app;

    elsif v_kind = 'transfer' then
      -- d: transfer_date, from_account_id, to_account_id, amount_paise, reference, note
      if not rb_user_has(v_u.id, 'cash_bank.add') then raise exception '% does not have the right to move money between cash and bank.', v_u.full_name; end if;
      v_app := rb_cb_transfer(d || jsonb_build_object('note', concat_ws('. ', nullif(d->>'note', ''), v_note)), v_u.id, false);
      select transfer_no into v_ref from money_transfers where id = v_app;

    elsif v_kind = 'sales_return' then
      -- d: invoice_no, return_date, reason, condition, lines [{line_no, packs} or {line_no, qty, unit}].
      -- Entered as that person; the Director or FC loading it approves it as the second person,
      -- so the credit note keeps its FB-CN number.
      if not rb_user_has(v_u.id, 'sales.add') then raise exception '% does not have the right to enter returns in the app.', v_u.full_name; end if;
      select id into v_app from sales where invoice_no = d->>'invoice_no';
      if v_app is null then raise exception 'Invoice % is not in the app (load it first, or it was deleted).', d->>'invoice_no'; end if;
      select coalesce(jsonb_agg(l - 'line_no' || jsonb_build_object('sale_line_id',
               (select id from sale_lines where sale_id = v_app and line_no = (l->>'line_no')::int))), '[]')
        into v_alloc from jsonb_array_elements(coalesce(d->'lines', '[]')) l;
      v_app := rb_sal_save_return(jsonb_build_object('sale_id', v_app, 'return_date', d->>'return_date',
                 'reason', concat_ws(' · ', nullif(d->>'reason', ''), v_fb), 'condition', coalesce(d->>'condition', 'restock'), 'lines', v_alloc),
                 v_u.id, false);
      if rb_user_has(v_loader.id, 'sales.approve') and (v_loader.id <> v_u.id or rb_user_has(v_loader.id, 'power.approve_own')) then
        perform rb_fb_act_as(v_loader);
        perform rb_sal_post_return(v_app, v_loader.id);
      end if;
      select coalesce(return_no, 'Return waiting for approval in the app') into v_ref from sales_returns where id = v_app;

    elsif v_kind = 'journal_note' then
      -- d: note_date, text, amount_paise. A draft journal for the FC to finish and post.
      perform rb_fb_act_as(v_loader);
      v_app := rb_save_journal(jsonb_build_object('journal_date', d->>'note_date',
                 'narration', 'Fallback note ' || v_fb || ' from ' || v_u.full_name || ': ' || coalesce(d->>'text', '') ||
                   case when rb_int(d, 'amount_paise') is not null then ' (amount ' || rb_pur_fmt(rb_int(d, 'amount_paise')) || ')' else '' end));
      v_ref := 'Draft journal ' || v_app;

    elsif v_kind = 'shop_order' then
      -- d: as the shop page: name, phone, fulfil, address, pin_code, note, pay_method, lines [{pack_id, packs}]
      if not (rb_user_has(v_u.id, 'shop.edit') or rb_user_has(v_u.id, 'sales.add')) then
        raise exception '% does not have the right to take shop orders.', v_u.full_name;
      end if;
      r := rb_shop_place(d || jsonb_build_object('note', concat_ws('. ', nullif(d->>'note', ''), v_note)));
      v_ref := r->>'order_no';
      select id into v_app from shop_orders where order_no = v_ref;

    else
      -- d: supplier_id, purchase_date, payment_mode, no_supplier_bill, bill_no, bill_date, note,
      --    lines [{item_id, unit_code, qty, rate_paise}]
      if not rb_user_has(v_u.id, 'purchases.add') then raise exception '% does not have the right to enter purchases in the app.', v_u.full_name; end if;
      v_app := rb_pur_save_direct(d - 'id' || jsonb_build_object('reason', coalesce(nullif(d->>'reason', ''), 'Bought while the app was down'),
                 'note', concat_ws('. ', nullif(d->>'note', ''), v_note)), v_u.id, false,
                 rb_user_has(v_u.id, 'power.purchase_values') and rb_user_has(v_u.id, 'power.approve_own'));
      select g.grn_no || case when p2.status = 'awaiting_approval' then ' (waiting for approval in the app)' else '' end into v_ref
      from purchases p2 join purchase_grns g on g.purchase_id = p2.id where p2.id = v_app order by g.id limit 1;
    end if;

    perform set_config('rb.fallback_no', '', true);
    insert into fallback_loads (entry_id, kind, fb_no, entered_by, status, app_ref, app_id, loaded_by, loaded_at)
    values (v_id, v_kind, v_fb, v_u.email, 'loaded', v_ref, v_app, v_loader.id, now())
    on conflict (entry_id) do update set status = 'loaded', app_ref = excluded.app_ref, app_id = excluded.app_id, error = null,
      loaded_by = excluded.loaded_by, loaded_at = now(), tries = fallback_loads.tries + 1;
    return jsonb_build_object('status', 'loaded', 'app_ref', v_ref, 'app_id', v_app);
  exception when others then
    v_err := sqlerrm;
  end;
  -- Nothing of the entry was posted (the block above was undone). Note why.
  insert into fallback_loads (entry_id, kind, fb_no, entered_by, status, error)
  values (v_id, v_kind, v_fb, p->>'entered_by', 'failed', left(v_err, 1000))
  on conflict (entry_id) do update set status = 'failed', error = excluded.error, tries = fallback_loads.tries + 1;
  return jsonb_build_object('status', 'failed', 'error', v_err);
end $$;

-- ---------------------------------------------------------------------
-- 7. Who may call what
-- ---------------------------------------------------------------------

alter table fallback_loads enable row level security;
revoke all on fallback_loads from anon, authenticated;
grant all on fallback_loads to service_role;
drop policy if exists rb_read on fallback_loads;
-- Directors and the FC can see what was loaded (Settings and the Excel backup).
grant select on fallback_loads to authenticated;
create policy rb_read on fallback_loads for select to authenticated using (rb_has('power.restore'));

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and (p.proname like 'rb\_fb\_%' or p.proname like 'rb\_emergency\_%' or p.proname like 'rb\_fallback\_%') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
revoke execute on function rb_next_doc_no(text, date) from public, anon, authenticated;
grant execute on function rb_next_doc_no(text, date) to service_role;
