// Walk-through of the emergency workbook and the fallback app (apps-script/Fallback.gs),
// run against a throwaway local Postgres with the Google services simulated (gas-mock.js).
// Needs: psql on the PATH, a database (default rbfb) with supabase_stub.sql and sql/01-11.
// Optional: SHOTS=dir to save screenshots of the page and the invoice (needs Playwright).
'use strict';
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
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
const call = (fn, ...args) => { g.PACK_ = null; return g[fn](...args); };
const api = (tok, action, p) => call('fbApi', tok, action, p);

// People: the Director, a Sales person and an AP person, each signed in to the app once.
G.sql(`
insert into app_users (email, full_name, short_name, category_id) values
  ('sales@example.com', 'Real Sales', 'RSL', (select id from user_categories where name = 'Sales')),
  ('ap@example.com', 'Real AP', 'RAP', (select id from user_categories where name = 'AP')) on conflict do nothing;
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000d1', 'info.ruchibuds@gmail.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'sales@example.com'), ('00000000-0000-0000-0000-0000000000c1', 'ap@example.com') on conflict do nothing;
update app_users u set auth_id = a.id, status = 'active' from auth.users a where lower(a.email) = lower(u.email);
update app_settings set shop_open = true where id = 1;`);

// 1. The nightly workbook
call('emergencyWorkbook');
const ss = Object.values(G.sheets)[0];
const names = ss.getSheets().map((s) => s.getName());
ok(names[0] === 'Start here' && names[1] === 'Owed' && names.indexOf('Journals') > 0 && names.indexOf('Users and roles') > 0, 'Workbook tabs in order: ' + names.slice(0, 4).join(', ') + ' …');
ok(names.indexOf('Fallback entries') > names.indexOf('Users and roles') && names.filter((x) => /^Type in - /.test(x)).length === 8 && names.indexOf('Type-in lists') > 0, 'Fallback entries tab, eight "Type in" tabs and their lists');
ok(names.indexOf('Sheet1') < 0, 'The empty first sheet is removed');
const owed = ss.getSheetByName('Owed');
ok(/RUCHI BUDS · Owed/.test(owed.getRange(1, 1).getValues()[0][0]), 'Each tab starts with the RUCHI BUDS title band and the "as at" time');
ok(owed.getRange(4, 1, 1, 2).getValues()[0][1] === 'Customer', 'Owed: customers section with the app\'s column names');
const guide = ss.getSheetByName('Start here').getRange(1, 1, 40, 1).getValues().map((r) => r[0]).join('\n');
ok(/When the app is down/.test(guide) && /Load into app/.test(guide) && /script.google.com/.test(guide), 'The one-page guide, with the fallback app\'s link');
const packFile = G.root.folders[0].folders[0].files.find((f) => f.name === '_fallback_data.json');
ok(packFile && JSON.parse(packFile.content).users.length === 3, 'The fallback app\'s data is saved in Drive');
ok(G.root.folders[0].name === 'Ruchi Buds Backups' && G.root.folders[0].folders[0].name === 'Emergency', 'Saved in Ruchi Buds Backups / Emergency');
ok(G.sql("select count(*) from backup_log where kind = 'emergency' and status = 'ok'") === '1', 'The run is in the app\'s backup log');
ok(ss.file.editors.indexOf('info.ruchibuds@gmail.com') >= 0 && ss.file.editors.length === 1, 'Shared with the Director only (Directors and the FC)');
// A re-run keeps typed rows in the Type in tabs.
ss.getSheetByName('Type in - Journal notes').getRange(3, 2).setValue('Hand-written note');
call('emergencyWorkbook');
ok(ss.getSheetByName('Type in - Journal notes').getRange(3, 2).getValues()[0][0] === 'Hand-written note', 'The nightly refresh never wipes the Type in tabs');
ss.getSheetByName('Type in - Journal notes').getRange(3, 2).setValue('');

// 2. Sign-in with an emailed code
throws(() => call('fbSendCode', 'stranger@example.com'), 'not an active user', 'Only app users can sign in');
call('fbSendCode', 'sales@example.com');
const code = (G.sent.filter((m) => m.to === 'sales@example.com').pop().subject.match(/(\d{6})/) || [])[1];
ok(!!code, 'A 6-digit code is emailed');
throws(() => call('fbVerify', 'sales@example.com', '000000'), 'not right', 'A wrong code is refused');
const sal = call('fbVerify', 'sales@example.com', code).token;
ok(sal && sal.length > 30, 'The right code signs in');
throws(() => api('bad-token', 'init'), 'SIGNED_OUT', 'A made-up token is refused');
const signIn = (em) => { call('fbSendCode', em); const c = G.sent.filter((m) => m.to === em).pop().subject.match(/(\d{6})/)[1]; return call('fbVerify', em, c).token; };
const dir = signIn('info.ruchibuds@gmail.com');
const ap = signIn('ap@example.com');

// 3. Sales person: a sale with an invoice
let d = api(sal, 'init');
ok(d.me.name === 'Real Sales' && d.me.rights.indexOf('sales.add') >= 0 && !d.me.protected, 'Sales signs in with their app rights');
const walk = d.customers.find((c) => c.walk_in);
const prod = d.products.filter((p) => p.pack_id && p.stock >= 5).sort((a, b) => (a.key < b.key ? -1 : 1))[0];
const credit = d.customers.find((c) => !c.walk_in && c.kind === 'retail' && c.credit_limit_paise == null);
const s1 = api(sal, 'save', { kind: 'sale', customer_id: credit.id, date: d.today, payment_mode: 'cash', paid: '100',
  lines: [{ key: prod.key, qty: 2 }], reference: '', note: '' });
ok(s1.fb_no === 'FB-' + d.today.slice(0, 4) + '-0001', 'The first fallback invoice is ' + s1.fb_no);
ok(/wa\.me\/\d*\?text=Invoice%20FB-/.test(s1.whatsapp) && /drive\.google\.com/.test(decodeURIComponent(s1.whatsapp)), 'WhatsApp link with the invoice link filled in');
const pdf = Object.values(G.files).find((f) => /^FB-\d{4}-0001 /.test(f.name));
ok(pdf && pdf.sharing && pdf.sharing[0] === 'ANYONE_WITH_LINK', 'The invoice PDF is in Drive, shared by link');
const invHtml = Buffer.from(pdf.content).toString();
ok(/INVOICE/.test(invHtml) && /Rupees/.test(invHtml) && /Balance due/.test(invHtml) && invHtml.indexOf(s1.fb_no) > 0, 'The invoice has the number, the amount in words and the balance due');
api(sal, 'email', { entry_id: s1.entry_id, to: 'cust@example.com' });
const mail = G.sent.pop();
ok(mail.to === 'cust@example.com' && mail.attachments.length === 1 && /Invoice FB-/.test(mail.subject), 'Emailed with the PDF attached');
throws(() => api(sal, 'save', { kind: 'sale', customer_id: walk.id, date: d.today, payment_mode: 'cash', lines: [{ key: prod.key, qty: 100000 }] }), 'are left', 'More than the stock is refused');
throws(() => api(sal, 'save', { kind: 'sale', customer_id: walk.id, date: d.today, payment_mode: 'credit', lines: [{ key: prod.key, qty: 1 }] }), 'walk-in', 'A walk-in sale must be paid in full');
throws(() => api(sal, 'save', { kind: 'receipt', customer_id: credit.id, date: d.today, mode: 'cash', amount: '50' }), 'right', 'Sales cannot record receipts (as in the app)');
throws(() => api(ap, 'save', { kind: 'sale', customer_id: walk.id, date: d.today, payment_mode: 'cash', lines: [{ key: prod.key, qty: 1 }] }), 'right', 'AP cannot make sales');
d = api(sal, 'init');
ok(d.products.find((p) => p.key === prod.key).stock === prod.stock - 2, 'The stock shown drops by the fallback sale');
ok(d.customers.find((c) => c.id === credit.id).balance_paise === credit.balance_paise + 2 * prod.retail_paise - 10000, 'The customer\'s balance goes up by what is still owed');

// 4. Director: every other form
d = api(dir, 'init');
const sup = d.suppliers[0], cat = d.expense_categories[0], raw = d.buy_items[0];
const cash = d.money.find((m) => m.kind === 'cash'), bank = d.money.find((m) => m.kind === 'bank');
const r1 = api(dir, 'save', { kind: 'receipt', customer_id: credit.id, date: d.today, mode: 'upi', amount: '50', reference: 'UTR1' });
ok(/^FB-RCT-\d{4}-0001$/.test(r1.fb_no), 'Receipt ' + r1.fb_no);
const u1 = api(dir, 'save', { kind: 'purchase', supplier_id: sup.id, date: d.today, bill_no: 'S-9', payment_mode: 'credit', lines: [{ item_id: raw.id, qty: '2', unit: raw.unit, rate: '150' }] });
ok(/^FB-PUR-/.test(u1.fb_no) && u1.amount === 30000, 'Purchase ' + u1.fb_no);
const p1 = api(dir, 'save', { kind: 'payment', supplier_id: sup.id, date: d.today, mode: 'cash', amount: '300' });
const e1 = api(dir, 'save', { kind: 'expense', category_id: cat.id, date: d.today, description: 'Gas, 1 cylinder', amount: '950', mode: 'cash' });
ok(/^FB-PAY-/.test(p1.fb_no) && /^FB-EXP-/.test(e1.fb_no), 'Supplier payment ' + p1.fb_no + ' and expense ' + e1.fb_no);
const k1 = api(dir, 'save', { kind: 'production', date: d.today, output_item_id: 20, outputs: [{ key: 'p6', qty: '5' }], inputs: [{ item_id: 16, qty: '1', unit: 'kg' }] });
const k2 = api(dir, 'save', { kind: 'wastage', date: d.today, what: 's16', qty: '100', unit: 'g', reason: 'Spilt' });
const k3 = api(dir, 'save', { kind: 'transfer', date: d.today, from_account_id: cash.id, to_account_id: bank.id, amount: '10' });
ok(/^FB-PRD-/.test(k1.fb_no) && /^FB-WO-/.test(k2.fb_no) && /^FB-CTR-/.test(k3.fb_no), 'Stock moves ' + [k1.fb_no, k2.fb_no, k3.fb_no].join(', '));
d = api(dir, 'init');
const inv = d.invoices.find((i) => i.invoice_no === s1.fb_no);
ok(inv && inv.lines.length === 1, 'The fallback invoice can take a return');
const t1 = api(dir, 'save', { kind: 'sales_return', invoice_no: s1.fb_no, date: d.today, condition: 'restock', reason: 'Wrong item', lines: [{ line_no: 1, qty: '1' }] });
ok(/^FB-CN-\d{4}-0001$/.test(t1.fb_no) && t1.amount === prod.retail_paise, 'Credit note ' + t1.fb_no + ' for one pack');
const cn = Object.values(G.files).find((f) => f.name.indexOf(t1.fb_no) === 0);
ok(cn && /CREDIT NOTE/.test(Buffer.from(cn.content).toString()), 'The credit note PDF');
throws(() => api(dir, 'save', { kind: 'sales_return', invoice_no: s1.fb_no, date: d.today, reason: 'x', lines: [{ line_no: 1, qty: '2' }] }), 'can still come back', 'Cannot return more than is left on the invoice');
const j1 = api(sal, 'save', { kind: 'journal_note', date: d.today, text: 'Partner paid the electrician from their own pocket', amount: '500' });
ok(/^FB-JN-/.test(j1.fb_no), 'Journal note ' + j1.fb_no + ' (anyone can write one)');
const o1 = api(sal, 'save', { kind: 'shop_order', name: 'Asha', phone: '98765 43210', fulfil: 'pickup', pay_method: 'cod', lines: [{ key: 'p1', qty: '1' }] });
const o2 = api(sal, 'save', { kind: 'shop_order', name: 'Ravi', phone: '9876500000', fulfil: 'pickup', pay_method: 'upi', lines: [{ key: 'p1', qty: '1' }] });
ok(/^FB-ORD-\d{4}-0001$/.test(o1.fb_no) && /0002$/.test(o2.fb_no), 'Shop orders ' + o1.fb_no + ', ' + o2.fb_no);
throws(() => api(sal, 'save', { kind: 'shop_order', name: 'X', phone: '9876500000', fulfil: 'delivery', pay_method: 'upi', lines: [{ key: 'p1', qty: '1' }] }), 'PIN', 'Delivery needs the address and PIN');
// Ravi's order is delivered while the app is still down: it becomes a sale at online prices.
const s2 = api(sal, 'save', { kind: 'sale', customer_id: walk.id, date: d.today, payment_mode: 'upi', online: true, bill_name: 'Ravi', bill_phone: '9876500000',
  lines: [{ key: 'p1', qty: 1 }], from_order: o2.entry_id });
d = api(dir, 'init');
ok(d.entries.find((e) => e.entry_id === o2.entry_id).status === 'Became sale', 'The delivered order becomes sale ' + s2.fb_no + ' and is closed');
ok(/wa\.me\/919876500000/.test(s2.whatsapp), 'WhatsApp goes to the number on the order');
// One made in error is cancelled.
const bad = api(sal, 'save', { kind: 'sale', customer_id: walk.id, date: d.today, payment_mode: 'cash', lines: [{ key: prod.key, qty: 1 }] });
throws(() => api(ap, 'cancel', { entry_id: bad.entry_id, reason: 'x' }), 'Only the person', 'Someone else cannot cancel it');
api(sal, 'cancel', { entry_id: bad.entry_id, reason: 'Typed twice' });
// An AP entry that the app will refuse? AP may pay suppliers.
const p2 = api(ap, 'save', { kind: 'payment', supplier_id: sup.id, date: d.today, mode: 'bank', amount: '1' });
ok(/^FB-PAY-\d{4}-0002$/.test(p2.fb_no), 'Numbers run on per kind: ' + p2.fb_no);
d = api(sal, 'init');
ok(d.entries.every((e) => e.entered_by === 'sales@example.com'), 'Staff see only their own entries');
d = api(dir, 'init');
ok(d.entries.length === 15, 'The Director sees all 15 entries');
ok(d.money.find((m) => m.id === cash.id).balance_paise === cash.balance_paise - 30000 - 95000 - 1000, 'Cash moves with the fallback entries (payment, expense, cash to bank)');

// 5. Load into app
throws(() => api(sal, 'load'), 'Only a Director', 'Only a Director or the FC can load');
let res = api(dir, 'load');
console.log('   load:', JSON.stringify(res));
ok(res.loaded === 13 && res.failed.length === 0, 'Load into app: 13 posted, none failed (the cancelled one and the order that became a sale stay out)');
d = api(dir, 'init');
ok(d.entries.filter((e) => e.status === 'Loaded').length === 13 && d.entries.find((e) => e.entry_id === bad.entry_id).status === 'Cancelled', 'Each shows Loaded with its app number; the cancelled one stays out');
ok(d.pending === 0, 'The fallback data is refreshed after loading: nothing is pending');
res = api(dir, 'load');
ok(res.loaded === 0 && res.already === 0, 'Pressing it again posts nothing');
ok(G.sql(`select count(*) from sales where invoice_no in ('${s1.fb_no}', '${s2.fb_no}')`) === '2', 'Both invoices are in the app with their FB numbers');
ok(G.sql(`select channel || ',' || bill_name from sales where invoice_no = '${s2.fb_no}'`) === 'online,Ravi', 'The shop sale is an online sale billed to Ravi');
ok(G.sql(`select status from sales_returns where return_no = '${t1.fb_no}'`) === 'posted', 'The credit note is posted with its FB-CN number');
ok(G.sql(`select count(*) from shop_orders where order_no = '${o1.fb_no}'`) === '1', 'Asha\'s order is in the app\'s Online shop orders');
ok(G.sql(`select count(*) from journals where status = 'draft' and narration like 'Fallback note ${j1.fb_no}%'`) === '1', 'The journal note is a draft for the FC');
ok(G.sql(`select count(*) from sales where invoice_no = '${bad.fb_no}'`) === '0', 'The cancelled sale never reaches the app');
ok(G.sql("select count(*) from backup_log where kind = 'fallback'") === '2', 'Each load is in the app\'s backup log');

// 6. Sunday night's Excel copy
call('weeklyEmergencyExcel');
ok(G.root.folders[0].folders[0].files.some((f) => /^Ruchi Buds Emergency \d{4}-\d{2}-\d{2}\.xlsx$/.test(f.name)), 'Excel copy saved in Drive');

// 7. The page itself, in a browser (optional)
async function page() {
  const out = process.env.SHOTS;
  if (!out) return;
  const { chromium } = require('playwright');
  const html = fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'FallbackPage.html'), 'utf8').replace('<script>',
    `<script>window.google = { script: { run: (function mk(ok, fail) { return new Proxy({}, { get: (_, k) => k === 'withSuccessHandler' ? (f) => mk(f, fail) : k === 'withFailureHandler' ? (f) => mk(ok, f) :
      (...args) => fetch('/rpc', { method: 'POST', body: JSON.stringify({ fn: k, args }) }).then((r) => r.json()).then((x) => x.error ? fail && fail(new Error(x.error)) : ok && ok(x.value)) }); })() } };</script><script>`);
  const srv = http.createServer((req, res) => {
    if (req.url === '/rpc') {
      let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
        const { fn, args } = JSON.parse(b); let out;
        try { out = { value: call(fn, ...args) }; } catch (e) { out = { error: e.message }; }
        res.end(JSON.stringify(out));
      }); return;
    }
    res.setHeader('content-type', 'text/html'); res.end(html);
  }).listen(0);
  const url = 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto(url);
  await pg.fill('#si-email', 'sales@example.com'); await pg.click('#si-send');
  await pg.waitForSelector('#si-code:not(.hidden)');
  const c = G.sent.filter((m) => m.to === 'sales@example.com').pop().subject.match(/(\d{6})/)[1];
  await pg.fill('#si-c', c); await pg.click('#si-go');
  await pg.waitForSelector('#nav .tile[data-t="sale"]');
  ok(await pg.isVisible('header.banner img.wordmark') && /Hello, Real/.test(await pg.textContent('.page-head h1')), 'Home looks like the app: word mark in the banner, Hello and tiles');
  await pg.screenshot({ path: path.join(out, 'fallback-home-phone.png'), fullPage: true });
  await pg.click('#nav .tile[data-t="sale"]');
  await pg.waitForSelector('#s-save');
  ok(await pg.isVisible('#nav-back') && await pg.isVisible('#nav-home') && await pg.isVisible('#pg-refresh') && await pg.isVisible('#pg-help'), 'Each screen has Back, Home, Refresh, Print and Help, as in the app');
  await pg.selectOption('.l-key', prod.key);
  await pg.fill('.l-qty', '1');
  await pg.screenshot({ path: path.join(out, 'fallback-sale-phone.png'), fullPage: true });
  await pg.click('#s-save');
  await pg.waitForSelector('#d-new');
  await pg.screenshot({ path: path.join(out, 'fallback-sale-done-phone.png') });
  await pg.click('#nav-home'); await pg.click('#nav .tile[data-t="balances"]'); await pg.waitForSelector('#b-q');
  await pg.screenshot({ path: path.join(out, 'fallback-balances-phone.png') });
  await pg.click('#nav-back'); await pg.click('#nav .tile[data-t="entries"]'); await pg.waitForTimeout(300);
  await pg.screenshot({ path: path.join(out, 'fallback-entries-phone.png'), fullPage: true });
  ok(errs.length === 0, 'The page runs without errors: ' + errs.join('; '));
  // A Director on a computer screen: Home with every tile, and Load into app.
  await pg.click('#signout'); await pg.waitForSelector('#si-email');
  await pg.setViewportSize({ width: 1366, height: 800 });
  await pg.fill('#si-email', 'info.ruchibuds@gmail.com'); await pg.click('#si-send');
  await pg.waitForSelector('#si-code:not(.hidden)');
  const c2 = G.sent.filter((m) => m.to === 'info.ruchibuds@gmail.com').pop().subject.match(/(\d{6})/)[1];
  await pg.fill('#si-c', c2); await pg.click('#si-go');
  await pg.waitForSelector('#nav .tile[data-t="load"]', { timeout: 5000 }).catch(async (e) => { await pg.screenshot({ path: '/tmp/dbg.png' }); throw e; });
  await pg.screenshot({ path: path.join(out, 'fallback-home-computer.png') });
  await pg.click('#nav .tile[data-t="sale"]'); await pg.waitForSelector('#s-save');
  await pg.screenshot({ path: path.join(out, 'fallback-sale-computer.png') });
  await pg.click('#nav-home'); await pg.click('#nav .tile[data-t="load"]'); await pg.waitForSelector('#l-typed');
  await pg.screenshot({ path: path.join(out, 'fallback-load-computer.png') });
  // The invoice, as the PDF is made from it.
  const ip = await ctx.newPage();
  await ip.setViewportSize({ width: 794, height: 1123 });
  await ip.setContent(invHtml);
  await ip.screenshot({ path: path.join(out, 'fallback-invoice.png') });
  await browser.close(); srv.close();
}
page().then(() => console.log('\nALL ' + n + ' FALLBACK WALK-THROUGH CHECKS PASSED'), (e) => { console.error(e); process.exit(1); });
