-- =====================================================================
-- RUCHI BUDS APP · Google Sheets books
-- File: 15_books.sql · Version 1.0 · 12-Dec-2026
--
-- What this file sets up (used only by the Google Apps Script, with the
-- secret key; the app's screens cannot call it):
--   - the data for "Ruchi Buds Books", a Google Sheet refreshed every
--     night for accounts work: day book, balances brought forward for the
--     ledger tab, trial balance with debit and credit columns, sales,
--     purchase and expense registers, cash and bank books with a running
--     balance, and the financial statements (Schedule III, Division I,
--     and the AS 3 cash flow statement), all read-only;
--   - "Ruchi Buds Data copy", every table of the app in Google Sheets,
--     uses the nightly backup's own functions (09_backup.sql) and needs
--     nothing new here.
--
-- Run 01 to 14 first (11 is needed: this file uses its helpers). Then:
-- Supabase -> SQL Editor -> New query -> paste this whole file -> Run.
-- It is safe to run again. If an earlier file is ever run again, run
-- this one again straight after the others.
-- =====================================================================

-- The datasets, in the order the workbook shows them.
create or replace function rb_books_datasets()
returns setof text language plpgsql security definer set search_path = public as $$
begin
  perform rb_fb_service();
  return query select unnest(array['daybook', 'opening', 'ledger_accounts', 'tb_year', 'tb_month', 'sales_register', 'purchase_register',
    'expense_register', 'cash_bank_book']);
end $$;

-- p_from: the first day the day book and registers cover (the Apps Script
-- sends the start of last financial year). p_to: today. p_demo: include
-- DEMO entries (only for trying the workbook out before go-live).
-- Returns {cols: [...], rows: [[...], ...]}, amounts in rupees.
create or replace function rb_books_rows(p_name text, p_from date default null, p_to date default null, p_demo boolean default false,
                                         p_offset int default 0, p_limit int default 1000)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_cols jsonb; v_rows jsonb; v_lim int := least(greatest(p_limit, 1), 5000); v_off int := greatest(p_offset, 0);
        v_to date := coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date); v_from date; v_fy date;
begin
  perform rb_fb_service();
  perform rb_fb_as_admin();
  v_fy := rb_fy_start(v_to);
  v_from := coalesce(p_from, (v_fy - interval '1 year')::date);
  if v_from > v_to then raise exception 'Please choose a From date on or before the To date.'; end if;

  if p_name = 'daybook' then
    v_cols := '["Date","Voucher no.","Type","Reference","Narration","Line","Account code","Account","Department","Customer or supplier","Debit ₹","Credit ₹","Line note","Status"]';
    select coalesce(jsonb_agg(jsonb_build_array(jl.journal_date, j.journal_no, initcap(replace(j.source, '_', ' ')), j.source_ref, j.narration,
             jl.line_no, jl.account_code, coalesce(a.local_name, a.name), d.name, coalesce(c.name, s.name),
             rb_fb_rs(jl.debit_paise), rb_fb_rs(jl.credit_paise), jl.narration,
             case when j.status = 'reversed' then 'Reversed' else 'Posted' end)
             order by jl.journal_date, j.id, jl.line_no), '[]') into v_rows
    from (select jl.* from journal_lines jl join journals j on j.id = jl.journal_id
          where j.status in ('posted', 'reversed') and jl.journal_date between v_from and v_to and (p_demo or not jl.is_demo)
          order by jl.journal_date, jl.journal_id, jl.line_no limit v_lim offset v_off) jl
    join journals j on j.id = jl.journal_id join accounts a on a.code = jl.account_code
    left join departments d on d.id = jl.department_id
    left join customers c on c.id = jl.customer_id left join suppliers s on s.id = jl.supplier_id;

  elsif p_name = 'opening' then
    -- Balance of each account on the day before the day book starts (debit +).
    -- Profit and loss accounts start each financial year at nil.
    v_cols := '["Account code","Account","Balance b/f ₹ (debit +)"]';
    select coalesce(jsonb_agg(jsonb_build_array(code, name, rb_fb_rs(bal)) order by code), '[]') into v_rows
    from (select a.code, coalesce(a.local_name, a.name) name, sum(jl.debit_paise - jl.credit_paise)::bigint bal
          from journal_lines jl join journals j on j.id = jl.journal_id join accounts a on a.code = jl.account_code
          where j.status in ('posted', 'reversed') and jl.journal_date < v_from and (p_demo or not jl.is_demo)
            and (a.statement <> 'PL' or jl.journal_date >= rb_fy_start(v_from))
          group by 1, 2 having sum(jl.debit_paise - jl.credit_paise) <> 0
          order by 1 limit v_lim offset v_off) b;

  elsif p_name = 'ledger_accounts' then
    -- The posting accounts, as "code · name", for the Ledger tab's drop-down.
    v_cols := '["Account","Code","Name","Class","Statement","Normal balance"]';
    select coalesce(jsonb_agg(jsonb_build_array(code || ' · ' || coalesce(local_name, name), code, coalesce(local_name, name), class,
             statement, normal_balance) order by code), '[]') into v_rows
    from (select * from accounts where level = 'posting' and (e002_active or exists (select 1 from journal_lines jl where jl.account_code = accounts.code))
          order by code limit v_lim offset v_off) a;

  elsif p_name in ('tb_year', 'tb_month') then
    v_cols := '["Account code","Account","Class","Statement","Opening debit ₹","Opening credit ₹","Debit ₹","Credit ₹","Closing debit ₹","Closing credit ₹"]';
    select coalesce(jsonb_agg(jsonb_build_array(account_code, account_name, (select a.class from accounts a where a.code = t.account_code), statement,
             rb_fb_rs(greatest(opening_paise, 0)), rb_fb_rs(greatest(-opening_paise, 0)), rb_fb_rs(debit_paise), rb_fb_rs(credit_paise),
             rb_fb_rs(greatest(closing_paise, 0)), rb_fb_rs(greatest(-closing_paise, 0))) order by account_code), '[]') into v_rows
    from (select * from rb_trial_balance(case when p_name = 'tb_month' then date_trunc('month', v_to)::date else v_fy end, v_to, null, p_demo)
          order by account_code limit v_lim offset v_off) t;

  elsif p_name = 'sales_register' then
    v_cols := '["Date","Invoice or credit note","Kind","Customer","Customer GSTIN","Place of supply","Channel","Taxable value ₹","CGST ₹","SGST ₹","IGST ₹","Total ₹","Received or adjusted ₹","Still owed ₹","Status","Against invoice"]';
    select coalesce(jsonb_agg(jsonb_build_array(d, no, kind, cust, gstin, pos, channel, rb_fb_rs(tx), rb_fb_rs(cg), rb_fb_rs(sg), rb_fb_rs(ig),
             rb_fb_rs(tot), rb_fb_rs(tot - owed), rb_fb_rs(owed), st, against) order by d, no), '[]') into v_rows
    from (select * from (
            select s.invoice_date d, s.invoice_no no, 'Invoice' kind, s.bill_name cust, s.bill_gstin gstin, s.place_of_supply pos, initcap(s.channel) channel,
                   s.taxable_paise + coalesce(s.delivery_paise, 0) tx, s.cgst_paise cg, s.sgst_paise sg, s.igst_paise ig, s.total_paise tot,
                   coalesce(s.outstanding_paise, 0) owed, initcap(s.status) st, null::text against
            from sales s where s.invoice_no is not null and s.status <> 'draft' and s.invoice_date between v_from and v_to and (p_demo or not s.is_demo)
            union all
            select r.return_date, coalesce(r.return_no, 'Return ' || r.id), 'Credit note', c.name, c.gstin, null, initcap(s.channel),
                   -r.taxable_paise, -r.cgst_paise, -r.sgst_paise, -r.igst_paise, -r.total_paise, 0, initcap(replace(r.status, '_', ' ')), s.invoice_no
            from sales_returns r join sales s on s.id = r.sale_id join customers c on c.id = r.customer_id
            where r.status = 'posted' and r.return_date between v_from and v_to and (p_demo or not r.is_demo)) z
          order by d, no limit v_lim offset v_off) x;

  elsif p_name = 'purchase_register' then
    v_cols := '["Bill date","Our ref","Supplier bill no.","Supplier","Supplier GSTIN","Taxable value ₹","GST ₹","GST claimed","Bill total ₹","Paid ₹","Still owed ₹","Payment","Status","Note"]';
    select coalesce(jsonb_agg(jsonb_build_array(coalesce(p.bill_date, p.purchase_date), coalesce(p.po_no, 'Purchase ' || p.id),
             case when p.no_supplier_bill then 'No supplier bill' else p.bill_no end, s.name, s.gstin,
             rb_fb_rs(p.bill_taxable_paise), rb_fb_rs(p.bill_gst_paise), case when p.gst_claimed then 'Yes' else 'No' end,
             rb_fb_rs(p.bill_total_paise), rb_fb_rs(coalesce(p.paid_paise, 0)), rb_fb_rs(coalesce(p.outstanding_paise, 0)),
             initcap(p.payment_mode), initcap(replace(p.status, '_', ' ')), p.note)
             order by coalesce(p.bill_date, p.purchase_date), p.id), '[]') into v_rows
    from (select * from purchases where bill_posted_at is not null and status not in ('cancelled', 'refused')
            and coalesce(bill_date, purchase_date) between v_from and v_to and (p_demo or not is_demo)
          order by coalesce(bill_date, purchase_date), id limit v_lim offset v_off) p
    join suppliers s on s.id = p.supplier_id;

  elsif p_name = 'expense_register' then
    v_cols := '["Date","Expense no.","Money in or out","What for","Account code","Account","Department","Paid to","Bill no.","Description","Amount ₹","GST ₹","Total ₹","Paid by","Reference","Still owed ₹","Status"]';
    select coalesce(jsonb_agg(jsonb_build_array(e.expense_date, e.expense_no, case when e.direction = 'in' then 'In' else 'Out' end, ec.name,
             e.account_code, coalesce(a.local_name, a.name), d.name, coalesce(s.name, e.payee), e.bill_no, e.description,
             rb_fb_rs(e.amount_paise), rb_fb_rs(coalesce(e.gst_paise, 0)), rb_fb_rs(e.total_paise), initcap(e.payment_mode), e.reference,
             rb_fb_rs(coalesce(e.outstanding_paise, 0)), initcap(e.status)) order by e.expense_date, e.id), '[]') into v_rows
    from (select * from expenses where status in ('posted', 'reversed') and expense_date between v_from and v_to and (p_demo or not is_demo)
          order by expense_date, id limit v_lim offset v_off) e
    left join expense_categories ec on ec.id = e.category_id left join accounts a on a.code = e.account_code
    left join departments d on d.id = e.department_id left join suppliers s on s.id = e.supplier_id;

  elsif p_name = 'cash_bank_book' then
    -- Every line on a cash or bank account, with the other side of the entry
    -- and a running balance per account (starting from the balance b/f).
    v_cols := '["Cash or bank account","Date","Voucher no.","Type","Narration","Other side","Received ₹","Paid ₹","Balance ₹"]';
    select coalesce(jsonb_agg(jsonb_build_array(acc, d, no, typ, narr, other, rb_fb_rs(dr), rb_fb_rs(cr), rb_fb_rs(bal::bigint)) order by acc, d, jid, ln), '[]') into v_rows
    from (select * from (
            select coalesce(m.name, coalesce(a.local_name, a.name)) || ' (' || a.code || ')' acc, jl.journal_date d, j.journal_no no,
                   initcap(replace(j.source, '_', ' ')) typ, coalesce(jl.narration, j.narration) narr, j.id jid, jl.line_no ln,
                   (select string_agg(distinct coalesce(b.local_name, b.name), ', ') from journal_lines o join accounts b on b.code = o.account_code
                    where o.journal_id = j.id and o.account_code <> jl.account_code) other,
                   jl.debit_paise dr, jl.credit_paise cr,
                   coalesce((select sum(o.debit_paise - o.credit_paise) from journal_lines o join journals oj on oj.id = o.journal_id
                             where o.account_code = jl.account_code and oj.status in ('posted', 'reversed') and o.journal_date < v_from
                               and (p_demo or not o.is_demo)), 0)
                   + sum(jl.debit_paise - jl.credit_paise) over (partition by jl.account_code order by jl.journal_date, j.id, jl.line_no)::bigint bal
            from journal_lines jl join journals j on j.id = jl.journal_id join accounts a on a.code = jl.account_code
            left join lateral (select name from money_accounts mm where mm.account_code = a.code order by mm.is_active desc, mm.sort limit 1) m on true
            where a.cash_flow = 'cash' and j.status in ('posted', 'reversed') and jl.journal_date between v_from and v_to
              and (p_demo or not jl.is_demo)) z
          order by acc, d, jid, ln limit v_lim offset v_off) x;

  else
    raise exception 'Unknown dataset %.', p_name;
  end if;
  return jsonb_build_object('cols', v_cols, 'rows', v_rows);
end $$;

-- The financial statements and the cash flow statement for one period,
-- exactly as the app's Reports screen works them out.
create or replace function rb_books_statements(p_from date, p_to date, p_demo boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform rb_fb_service();
  perform rb_fb_as_admin();
  return jsonb_build_object('fs', rb_financial_statements(p_from, p_to, p_demo), 'cf', rb_cash_flow(p_from, p_to, p_demo));
end $$;

-- ---------------------------------------------------------------------
-- Who may call what: only the Apps Script, with the secret key.
-- ---------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'rb\_books\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
