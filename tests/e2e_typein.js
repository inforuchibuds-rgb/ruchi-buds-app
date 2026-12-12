// Walk-through of the "Type in" tabs of the emergency workbook (apps-script/TypeIn.gs):
// rows typed into the Sheet become fallback entries, then "Load into app" posts them.
// Needs: psql on the PATH, a database (default rbfb) with supabase_stub.sql and sql/01-15.
'use strict';
const assert = require('assert');
const { makeGas } = require('./gas-mock');

const DB = process.env.DB || 'rbfb';
const G = makeGas({ db: DB, verbose: !!process.env.VERBOSE });
const g = G.g;
let n = 0;
const ok = (c, what) => { assert.ok(c, 'FAIL: ' + what); n++; console.log('ok: ' + what); };
const call = (fn, ...args) => { g.PACK_ = null; return g[fn](...args); };

G.sql(`
insert into app_users (email, full_name, short_name, category_id) values
  ('sales@example.com', 'Real Sales', 'RSL', (select id from user_categories where name = 'Sales')),
  ('ap@example.com', 'Real AP', 'RAP', (select id from user_categories where name = 'AP')) on conflict do nothing;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'sales@example.com'), ('00000000-0000-0000-0000-0000000000c1', 'ap@example.com') on conflict do nothing;
update app_users u set auth_id = a.id, status = 'active' from auth.users a where lower(a.email) = lower(u.email);`);

call('emergencyWorkbook');
const ss = Object.values(G.sheets).find((s) => s.name === 'Ruchi Buds Emergency');
const lists = ss.getSheetByName('Type-in lists');
const listCol = (letter) => { const c = letter.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0); const out = [];
  for (let r = 3; lists.cells[r + ',' + c] != null && lists.cells[r + ',' + c] !== ''; r++) out.push(lists.cells[r + ',' + c]); return out; };
const tab = (name) => ss.getSheetByName('Type in - ' + name);
const put = (name, row, values) => tab(name).getRange(row, 1, 1, values.length).setValues([values]);
const status = (name, row) => tab(name).cells[row + ',' + (tab(name).getRange(2, 1, 1, 20).getValues()[0].indexOf('Status (filled in by the script)') + 1)];
const today = new Date(Date.now() + 330 * 60000); today.setUTCHours(0, 0, 0, 0);
const iso = today.toISOString().slice(0, 10);

// 1. The tabs: drop-downs from last night's copy, worked-out columns and checks.
const sales = tab('Sales');
const head = sales.getRange(2, 1, 1, 14).getValues()[0];
ok(head[0] === 'Date' && head[12] === 'Check' && head[13] === 'Status (filled in by the script)', 'Sales tab: Date … Check, Status');
ok(sales.validations['3,3'].rule[0][0] === 'requireValueInRange' && sales.validations['3,8'].rule[0][1].join() === 'Cash,UPI,Bank,Credit', 'Drop-downs for the customer and how it was paid');
ok(/^=ARRAYFORMULA\(IF\(\(D3:D=""\)\+\(E3:E=""\),"",ROUND\(E3:E\*IF\(F3:F<>"",F3:F,IF\(IFERROR\(VLOOKUP\(C3:C,/.test(sales.cells['3,7']), 'Amount = qty × rate (price list, trader price for traders)');
ok(/Choose the customer from the list/.test(sales.cells['3,13']) && /Written by: choose the email/.test(sales.cells['3,13']), 'The Check column says what is missing');
ok(lists.cells['2,1'] === 'Customer' && listCol('AB').indexOf('sales@example.com') >= 0, 'Lists: customers, items, suppliers … and the staff emails');

const cust = listCol('A').find((c) => /\(DEMO-C\d+\)/.test(c) && !/Walk-in/.test(c));
const items = listCol('F'), item1 = items[0], item2 = items[1];
const sup = listCol('K')[0], buy = listCol('N')[0], cat = listCol('V')[0], money = listCol('Y'), what = listCol('R').find((w) => /^Dried red chilli.*\(raw, loose\)$/.test(w));
const D = 'info.ruchibuds@gmail.com';

// 2. Typed rows
put('Sales', 3, [today, 'B1', cust, item1, 1, '', '', 'Cash', '', '', 'Typed in', D]);
put('Sales', 4, [today, 'B1', cust, item2, 1, '', '', 'Cash', '', '', '', D]);
put('Sales', 5, [today, 'B2', cust, item1, 1, '', '', 'Cash', '', '', '', 'ap@example.com']);   // AP cannot sell
put('Receipts', 3, [today, cust, 50, 'UPI', 'UTR9', '', 'nobody@example.com']);              // not a user
put('Supplier payments', 3, [today, sup, 25, 'Bank', 'NEFT', '', D]);
put('Expenses', 3, [today, cat, 'Gas agency', 'G-1', 'One cylinder', 950, 'Cash', '', D]);
put('Purchases', 3, [today, sup, 'NO BILL', buy, 2, '', 40, '', 'Cash', '', D]);           // NO BILL needs a note
put('Wastage', 3, [today, what, 10, '', 'Spilt', D]);
put('Cash and bank moves', 3, [today, money[0], money[money.length - 1], 10, 'Deposit', '', D]);
put('Journal notes', 3, [today, 'Partner paid the plumber from own pocket', 500, D]);
let r = call('queueTypedRows');
ok(/^Queued as FB-\d{4}-0001$/.test(status('Sales', 3)) && status('Sales', 4) === status('Sales', 3), 'Two rows with the same bill ref become one invoice: ' + status('Sales', 3));
ok(/^Not queued: .*right/.test(status('Sales', 5)), 'Rights of the person in "Written by" are checked: ' + status('Sales', 5));
ok(/^Not queued: "Written by"/.test(status('Receipts', 3)), 'Written by must be an active app user');
ok(/^Queued as FB-PAY-/.test(status('Supplier payments', 3)) && /^Queued as FB-EXP-/.test(status('Expenses', 3)), 'Supplier payment and expense queued');
ok(/^Not queued: With no supplier bill, add a note/.test(status('Purchases', 3)), 'Purchase with NO BILL and no note is refused, as in the app');
ok(/^Queued as FB-WO-/.test(status('Wastage', 3)) && /^Queued as FB-CTR-/.test(status('Cash and bank moves', 3)) && /^Queued as FB-JN-/.test(status('Journal notes', 3)), 'Wastage, cash and bank move and journal note queued');
ok(r.queued === 6 && r.failed === 3, 'Six queued, three not (' + JSON.stringify(r) + ')');

const entries = () => call('entries_');
let e = entries();
const sale = e.find((x) => x.kind === 'sale');
ok(sale.view.lines.length === 2 && /Typed in the Sheet: Type in - Sales rows 3,4 #/.test(sale.message) && sale.entered_by === D, 'The invoice has both lines, says where it was typed and who wrote it');
ok(Object.values(G.files).some((f) => f.name.indexOf(sale.fb_no) === 0), 'Its invoice PDF is made, as in the fallback app');

// 3. Fix a row and run again: only that row goes; nothing is queued twice.
tab('Purchases').getRange(3, 10).setValue('Weighing slip 44');
tab('Receipts').getRange(3, 7).setValue('info.ruchibuds@gmail.com');
r = call('queueTypedRows');
ok(/^Queued as FB-PUR-/.test(status('Purchases', 3)) && /^Queued as FB-RCT-/.test(status('Receipts', 3)) && r.queued === 2, 'Fixed rows are queued on the next run');
ok(entries().length === 8, 'Nothing is queued twice (8 entries)');
// If the Status was lost (say, the run stopped half-way), the row is matched to its entry, not saved again.
const before = status('Expenses', 3);
tab('Expenses').getRange(3, 11).setValue('');
call('queueTypedRows');
ok(status('Expenses', 3) === before && entries().length === 8, 'A row already queued is recognised (' + before + ')');

// 4. Load into app: typed rows go in with the rest, as the person who wrote them.
put('Journal notes', 4, [today, 'Typed just before loading', '', D]);
const me = call('fbUser_', D);
const res = call('fbLoad_', me);
ok(res.typed_queued === 1 && res.loaded === 9 && !res.failed.length, 'Load into app queues the last typed row, then posts all 9: ' + JSON.stringify(res));
ok(G.sql("select count(*) from sales where invoice_no = '" + sale.fb_no + "'") === '1', 'The invoice is in the app with its FB number');
ok(G.sql("select count(*) from fallback_loads where status = 'loaded'") === '9', 'Each entry is loaded once');
const again = call('fbLoad_', me);
ok(again.loaded === 0 && again.typed_queued === 0, 'Pressing it again posts nothing more');

// 5. The nightly refresh keeps typed rows and their Status.
call('emergencyWorkbook');
ok(status('Sales', 3) === 'Queued as ' + sale.fb_no && tab('Sales').cells['3,4'] === item1, 'The nightly refresh keeps typed rows and their Status');

console.log('\nALL ' + n + ' TYPE IN WALK-THROUGH CHECKS PASSED');
