// Walk-through of "Ruchi Buds Books" and "Ruchi Buds Data copy" (apps-script/Books.gs),
// run against a throwaway local Postgres with the Google services simulated (gas-mock.js).
// Needs: psql on the PATH, a database (default rbfb) with supabase_stub.sql and sql/01-15.
'use strict';
const assert = require('assert');
const { makeGas } = require('./gas-mock');

const DB = process.env.DB || 'rbfb';
const G = makeGas({ db: DB, verbose: !!process.env.VERBOSE });
const g = G.g;
let n = 0;
const ok = (c, what) => { assert.ok(c, 'FAIL: ' + what); n++; console.log('ok: ' + what); };
const throws = (fn, like, what) => {
  try { fn(); } catch (e) { assert.ok(new RegExp(like, 'i').test(e.message), 'FAIL: ' + what + ' -> wrong error: ' + e.message); n++; console.log('ok (blocked): ' + what + ': ' + e.message.slice(0, 90)); return; }
  assert.fail('FAIL: expected an error: ' + what);
};
const cells = (sh, r, c, nr, nc) => sh.getRange(r, c, nr, nc).getValues();
const col = (sh, header, headRow) => {
  const h = cells(sh, headRow, 1, 1, 30)[0], j = h.indexOf(header);
  assert.ok(j >= 0, 'no column ' + header + ' in ' + sh.getName());
  const out = [];
  for (let r = headRow + 1; r <= sh.getLastRow(); r++) out.push(sh.cells[r + ',' + (j + 1)]);
  return out;
};

G.sql(`
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com') on conflict do nothing;
update app_users u set auth_id = a.id, status = 'active' from auth.users a where lower(a.email) = lower(u.email);`);

// 0. Only the Apps Script (secret key) can read the books data.
throws(() => G.sql("set role authenticated; select rb_books_rows('daybook')"), 'permission denied', 'The app\'s screens cannot read the books data');
throws(() => G.sql("set role anon; select rb_books_statements(current_date, current_date)"), 'permission denied', 'Nor can anyone signed out');

// 1. Books, DEMO left out (the default): the tabs are there but hold no DEMO entries.
g.booksWorkbook();
let ss = Object.values(G.sheets).find((s) => s.name === 'Ruchi Buds Books');
const names = ss.getSheets().map((s) => s.getName());
ok(names.slice(0, 8).join('|') === 'Start here|Ledger|Day book|Trial balance|Balance sheet|Profit and loss|Cash flow|Sales register', 'Tabs in order: ' + names.slice(0, 8).join(', '));
ok(['Purchase register', 'Expense register', 'Cash and bank book', 'Debtors', 'Creditors', 'Stock', 'Loans and leases', 'Balances b/f', 'Lists'].every((t) => names.indexOf(t) > 0), 'Registers, cash and bank book, debtors, creditors, stock, loans, balances b/f and lists');
ok(names.indexOf('Sheet1') < 0, 'The empty first sheet is removed');
ok(ss.getSheetByName('Day book').cells['3,1'] === '(none)', 'With DEMO left out, the Day book is empty before go-live');
ok(/DEMO entries are left out/.test(cells(ss.getSheetByName('Start here'), 2, 1, 10, 1).join('\n')), 'Start here says DEMO entries are left out');

// 2. With BOOKS_INCLUDE_DEMO = yes (for trying it out).
G.props.BOOKS_INCLUDE_DEMO = 'yes';
const url = g.booksWorkbook();
ss = Object.values(G.sheets).find((s) => s.name === 'Ruchi Buds Books');
ok(Object.values(G.sheets).filter((s) => s.name === 'Ruchi Buds Books').length === 1 && /docs.google.com/.test(url), 'The second run refreshes the same workbook');
const db = ss.getSheetByName('Day book');
const dr = col(db, 'Debit ₹', 2), cr = col(db, 'Credit ₹', 2);
const lines = Number(G.sql("select count(*) from journal_lines jl join journals j on j.id = jl.journal_id where j.status in ('posted','reversed') and jl.journal_date >= make_date(extract(year from current_date)::int - case when extract(month from current_date) >= 4 then 1 else 2 end, 4, 1)"));
ok(dr.length === lines + 1 && dr[dr.length - 1] === Math.round(dr.slice(0, -1).reduce((a, x) => a + x, 0) * 100) / 100, 'Day book: every posted line (' + lines + ') and a Total row');
ok(Math.abs(dr[dr.length - 1] - cr[cr.length - 1]) < 0.005, 'Day book debits equal credits (' + dr[dr.length - 1] + ')');
ok(Object.prototype.toString.call(db.cells['3,1']) === '[object Date]' && /^\d{8}$/.test(col(db, 'Account code', 2)[0]), 'Dates are dates and account codes stay as text');
ok(db.protections.length === 1 && db.protections[0].warning, 'Read-only tabs warn before anyone types in them');

const tb = ss.getSheetByName('Trial balance');
const tbVals = cells(tb, 1, 1, tb.getLastRow(), 10);
const tot = tbVals.filter((r) => r[0] === 'Total')[0];
ok(tot && Math.abs(tot[8] - tot[9]) < 0.005 && Math.abs(tot[6] - tot[7]) < 0.005, 'Trial balance: closing debits ' + tot[8] + ' = closing credits ' + tot[9]);
ok(tbVals.some((r) => r[0] === 'This month'), 'Trial balance has year to date and this month');

const bs = ss.getSheetByName('Balance sheet');
const bsRows = cells(bs, 4, 1, bs.getLastRow() - 3, 3);
const totals = bsRows.filter((r) => r[0] === 'TOTAL');
ok(totals.length === 2 && Math.abs(totals[0][1] - totals[1][1]) < 0.005, 'Balance sheet: equity and liabilities ' + totals[0][1] + ' = assets ' + totals[1][1]);
ok(bsRows.some((r) => /^\s+10010110 · /.test(r[0])), 'Balance sheet shows the accounts behind each line');
const pl = ss.getSheetByName('Profit and loss');
const plRows = cells(pl, 4, 1, pl.getLastRow() - 3, 2);
const profit = plRows.find((r) => /^IX\. Profit/.test(r[0]));
const appProfit = Number(G.sql("set role service_role; select set_config('request.jwt.claim.role','service_role',false); select (rb_books_statements(" +
  "make_date(extract(year from current_date)::int - case when extract(month from current_date) >= 4 then 0 else 1 end, 4, 1), current_date, true)->'fs'->'pl'->>'profit')::bigint").split('\n').pop()) / 100;
ok(profit && Math.abs(profit[1] - appProfit) < 0.005, 'Profit and loss: profit for the period matches the app (' + appProfit + ')');
const cf = ss.getSheetByName('Cash flow');
const cfRows = cells(cf, 4, 1, cf.getLastRow() - 3, 2);
const get = (re) => (cfRows.find((r) => re.test(r[0])) || [])[1];
const A = get(/\(A\)$/), B = get(/\(B\)$/), C = get(/\(C\)$/), net = get(/^Net increase/), open = get(/at the beginning/), close = cfRows.filter((r) => /at the end of the period/.test(r[0]))[0][1];
ok(Math.abs(A + B + C - net) < 0.005 && Math.abs(open + net - close) < 0.005, 'Cash flow: A + B + C = net change, and opening + net change = closing (' + close + ')');

const sr = ss.getSheetByName('Sales register');
ok(col(sr, 'Kind', 2).filter((k) => k === 'Credit note').length >= 1, 'Sales register includes credit notes');
const cbb = ss.getSheetByName('Cash and bank book');
const bal = col(cbb, 'Balance ₹', 2), acc = col(cbb, 'Cash or bank account', 2);
const lastCash = bal[acc.lastIndexOf(acc.find((a) => /10010110/.test(a)))];
const tbCash = tbVals.find((r) => r[0] === '10010110');
ok(Math.abs(lastCash - (tbCash[8] - tbCash[9])) < 0.005, 'Cash book running balance ends at the trial balance figure (' + lastCash + ')');
ok(col(ss.getSheetByName('Debtors'), 'Owed ₹', 4).length > 1, 'Debtors with ageing');

// 3. The Ledger tab: formulas over the Day book, made once, choices kept.
const lg = ss.getSheetByName('Ledger');
ok(/^=IF\(\$D\$3="","Choose an account/.test(lg.cells['9,1']) && /FILTER\(\{'Day book'!A\$3:\$E/.test(lg.cells['9,1']), 'Ledger lines come from the Day book with FILTER');
ok(/SCAN\(\$B\$6/.test(lg.cells['9,9']), 'Running balance with SCAN, starting from the balance b/f');
ok(/'Balances b\/f'!\$A:\$C/.test(lg.cells['6,2']) && /DATE\(YEAR\(\$B\$4\)-\(MONTH\(\$B\$4\)<4\),4,1\)/.test(lg.cells['6,2']), 'Balance b/f: balances b/f plus earlier lines, profit and loss accounts from the start of the year');
ok(lg.validations['3,2'] && lg.validations['3,2'].rule[0][0] === 'requireValueInRange', 'The account is picked from a drop-down (Lists tab)');
ok(lg.protections[0].open.length === 2, 'Only the account and the dates can be changed');
lg.cells['3,2'] = '10010110 · Cash on Hand';
g.booksWorkbook();
ok(lg.cells['3,2'] === '10010110 · Cash on Hand' && ss.getSheetByName('Ledger') === lg, 'The next refresh keeps the Ledger and the account chosen');
ok(ss.getSheetByName('Lists').cells['3,2'] === '10010105' || /^\d{8}$/.test(ss.getSheetByName('Lists').cells['3,2']), 'Lists: account codes for the drop-down');
ok(ss.file.editors.indexOf('info.ruchibuds@gmail.com') >= 0, 'Shared with the Directors and the FC');
ok(G.root.folders[0].folders.some((f) => f.name === 'Books'), 'Saved in Ruchi Buds Backups / Books');

// 4. The Data copy: every table, ₹ not paise, names next to ids.
g.dataCopyWorkbook();
const dc = Object.values(G.sheets).find((s) => s.name === 'Ruchi Buds Data copy');
const tables = JSON.parse(G.sql("set role service_role; select set_config('request.jwt.claim.role','service_role',false); select json_agg(t) from rb_backup_tables() t").split('\n').pop());
ok(dc.getSheets()[0].getName() === 'Read me' && tables.every((t) => dc.getSheetByName(t)), 'Read me plus one tab for each of the ' + tables.length + ' tables');
const sales = dc.getSheetByName('sales');
const head = cells(sales, 1, 1, 1, 60)[0];
ok(head.indexOf('total ₹') >= 0 && head.indexOf('total_paise') < 0, 'Paise columns become ₹ columns');
ok(head.indexOf('customer (name)') === head.indexOf('customer_id') + 1 && head.indexOf('entered_by (name)') === head.indexOf('entered_by') + 1, 'Names next to ids (customer, staff)');
const firstTotal = sales.cells['2,' + (head.indexOf('total ₹') + 1)];
const dbTotal = Number(G.sql('select total_paise from sales order by id limit 1')) / 100;
ok(firstTotal === dbTotal, 'Amounts in rupees (' + dbTotal + ')');
const jl = dc.getSheetByName('journal_lines'), jh = cells(jl, 1, 1, 1, 40)[0];
ok(jh.indexOf('account (name)') > 0 && jh.indexOf('journal (name)') > 0, 'Journal lines show the account name and the journal number');
const users = cells(dc.getSheetByName('app_users'), 1, 1, 1, 40)[0];
ok(users.indexOf('temp_password_hash') < 0, 'No password hashes in the copy');
const rm = cells(dc.getSheetByName('Read me'), 7, 1, tables.length, 2);
ok(rm.every((r) => tables.indexOf(r[0]) >= 0), 'Read me lists every table and its rows');
ok(G.sql("select count(*) from backup_log where kind = 'sheets' and status = 'ok'") === '4', 'Each run is in the app\'s backup log');

console.log('\nALL ' + n + ' BOOKS WALK-THROUGH CHECKS PASSED');
