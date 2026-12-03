/**
 * =====================================================================
 * RUCHI BUDS APP · Fallback.gs · Version 1.1 · 03-Dec-2026 (1.1: very long cells shortened)
 * The emergency workbook and the fallback app (for when the app is down).
 *
 *   emergencyWorkbook(): every night (about 3 AM India time) refreshes the
 *     Google Sheet "Ruchi Buds Emergency" in Drive, "Ruchi Buds Backups /
 *     Emergency": one tab for each part of the app, laid out like its
 *     screens, plus a one-page guide. On Sunday nights it also saves an
 *     Excel copy there (the last 8 are kept). It also writes the data the
 *     fallback app works from (_fallback_data.json). Directors and the FC
 *     are given access to the Sheet; nobody else is.
 *   weeklyEmergencyExcel(): saves the Excel copy now (also run on Sundays).
 *   doGet(): the fallback app, a simple web page for when the app or its
 *     database is down: Sale (with an invoice PDF to email or send by
 *     WhatsApp), Receipt, Payment and Purchase, and balances and stock from
 *     last night's copy plus the fallback entries. Staff sign in with
 *     their email address (a code is emailed to them) and keep the rights
 *     they have in the app. A Director or the FC presses "Load into app"
 *     once the app is back: each entry is posted once only.
 *
 * Set-up: see docs/fallback-setup-guide.md. In short: add this file and
 * Fallback.html to the Apps Script, run 11_fallback.sql in Supabase, run
 * setupTriggers() and emergencyWorkbook() once, then Deploy -> New
 * deployment -> Web app, Execute as: Me, Who has access: Anyone.
 * =====================================================================
 */

var EMERGENCY_FOLDER = 'Emergency';
var EMERGENCY_NAME = 'Ruchi Buds Emergency';
var FB_DATA_FILE = '_fallback_data.json';
var KEEP_EXCEL = 8;
var FB_MAROON = '#971B1E', FB_YELLOW = '#FCB315', FB_CREAM = '#FFF3D6';
var FB_SESSION_HOURS = 12;
var FB_KINDS = { sale: 'Sale', receipt: 'Receipt', payment: 'Supplier payment', expense: 'Expense paid', purchase: 'Purchase',
                 production: 'Production', wastage: 'Wastage', transfer: 'Cash and bank move', sales_return: 'Sales return',
                 journal_note: 'Journal note', shop_order: 'Shop order' };
var FB_PREFIX = { sale: 'FB', receipt: 'FB-RCT', payment: 'FB-PAY', expense: 'FB-EXP', purchase: 'FB-PUR', production: 'FB-PRD',
                  wastage: 'FB-WO', transfer: 'FB-CTR', sales_return: 'FB-CN', journal_note: 'FB-JN', shop_order: 'FB-ORD' };
var FB_WORDMARK_URL = 'https://inforuchibuds-rgb.github.io/ruchi-buds-app/assets/wordmark.png';
var ENTRY_TAB = 'Fallback entries';
var ENTRY_COLS = ['Entry ID', 'FB no.', 'Kind', 'Date', 'Customer or supplier', 'Amount ₹', 'Paid by', 'Entered by', 'Entered at',
                  'Status', 'App ref', 'Message', 'Invoice PDF', 'Loaded at', 'Data (do not change)'];

// The tabs, in order. A tab holds one or more datasets from rb_emergency_rows.
var EMERGENCY_TABS = [
  { name: 'Owed', sections: [['Customers who owe us (oldest first)', 'owed_customers'], ['Suppliers we owe', 'owed_suppliers'],
                             ['Loans and leases due in the next 30 days', 'loans_due']] },
  { name: 'Cash and bank', sections: [['Cash and bank balances', 'cash_bank']] },
  { name: 'Stock on hand', sections: [['Stock on hand', 'stock']] },
  { name: 'Customers', sections: [['Customers', 'customers']] },
  { name: 'Suppliers', sections: [['Suppliers', 'suppliers']] },
  { name: 'Items and prices', sections: [['Items, packs and prices', 'items_prices']] },
  { name: 'Open invoices', sections: [['Unpaid invoices', 'open_invoices']] },
  { name: 'Open bills', sections: [['Unpaid supplier and expense bills', 'open_bills']] },
  { name: 'Shop orders', sections: [['Online shop orders not yet delivered', 'shop_orders']] },
  { name: 'Loans and leases', sections: [['Loans and leases', 'loans']] },
  { name: 'Trial balance', sections: [['This month', 'tb_month'], ['Year to date', 'tb_year']] },
  { name: 'Chart of accounts', sections: [['Chart of accounts', 'coa']] },
  { name: 'Journals', sections: [['Journals, last 3 months', 'journals']] },
  { name: 'Users and roles', sections: [['Users and what they can do (no passwords)', 'users']] }
];

// Blank tabs for writing entries by hand when even the fallback app cannot be used.
var MANUAL_TABS = [
  { name: 'App down - Sales', cols: ['Date', 'Paper bill no.', 'Customer', 'Phone', 'Item and pack', 'Qty', 'Rate ₹', 'Amount ₹',
                                     'Paid by (cash, UPI, bank, credit)', 'Paid ₹', 'UPI or bank ref', 'Written by', 'Entered in the app as'] },
  { name: 'App down - Receipts', cols: ['Date', 'Customer', 'Amount ₹', 'Cash, UPI or bank', 'Reference', 'For which bill', 'Written by',
                                        'Entered in the app as'] },
  { name: 'App down - Payments', cols: ['Date', 'Paid to (supplier or expense)', 'What for', 'Amount ₹', 'Cash, UPI or bank', 'Reference',
                                        'Written by', 'Entered in the app as'] },
  { name: 'App down - Purchases', cols: ['Date', 'Supplier', 'Supplier bill no.', 'Item', 'Qty', 'Unit', 'Rate ₹', 'Amount ₹',
                                         'Paid by (cash, UPI, bank, credit)', 'Written by', 'Entered in the app as'] },
  { name: 'App down - Expenses', cols: ['Date', 'What for (gas, transport, petty cash ...)', 'Paid to', 'Bill no.', 'Amount ₹',
                                       'Cash, UPI or bank', 'Reference', 'Written by', 'Entered in the app as'] },
  { name: 'App down - Stock moves', cols: ['Date', 'Kind (production, wastage, cash to bank)', 'Item or account', 'In or made', 'Out or used',
                                           'Unit or packs', 'Amount ₹ (cash moves)', 'Reason or note', 'Written by', 'Entered in the app as'] },
  { name: 'App down - Returns', cols: ['Date', 'Paper credit note no.', 'Invoice no.', 'Customer', 'Item and pack', 'Qty returned',
                                      'Value ₹', 'Restock or discard', 'Reason', 'Written by', 'Entered in the app as'] },
  { name: 'App down - Journal notes', cols: ['Date', 'What happened (for the FC to post)', 'Amount ₹', 'Written by', 'Posted in the app as'] },
  { name: 'App down - Shop orders', cols: ['Date and time', 'Customer', 'Phone', 'Delivery or pickup', 'Address and PIN', 'Item and pack',
                                          'Packs', 'Price ₹', 'Pay by (UPI or cash on delivery)', 'UPI ref', 'Delivered?', 'Taken by',
                                          'Entered in the app as'] }
];

// =====================================================================
// 1. The emergency workbook
// =====================================================================

function emergencyFolder_() {
  return getOrCreateFolder_(getOrCreateFolder_(DriveApp.getRootFolder(), BACKUP_FOLDER_NAME), EMERGENCY_FOLDER);
}

function emergencySheet_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('EMERGENCY_SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { Logger.log('Emergency sheet not found, making a new one: ' + e.message); } }
  var ss = SpreadsheetApp.create(EMERGENCY_NAME);
  DriveApp.getFileById(ss.getId()).moveTo(emergencyFolder_());
  p.setProperty('EMERGENCY_SHEET_ID', ss.getId());
  return ss;
}

/** Every night: refresh the workbook and the fallback app's data; Sunday nights also the Excel copy. */
function emergencyWorkbook() {
  var started = new Date(), totalRows = 0, tz = 'Asia/Kolkata';
  try {
    // Read everything first: if the database cannot be reached, last night's copy stays as it is.
    var data = {};
    rpc_('rb_emergency_datasets', {}).forEach(function (name) {
      var cols = null, rows = [];
      for (var off = 0; ; off += PAGE) {
        var page = rpc_('rb_emergency_rows', { p_name: name, p_offset: off, p_limit: PAGE });
        cols = page.cols; rows = rows.concat(page.rows);
        if (page.rows.length < PAGE) break;
      }
      data[name] = { cols: cols, rows: rows };
      totalRows += rows.length;
    });
    var pack = writePack_();
    var ss = emergencySheet_();
    var asAt = Utilities.formatDate(started, tz, 'dd-MMM-yyyy HH:mm');
    writeGuide_(ss, asAt, pack);
    EMERGENCY_TABS.forEach(function (t) { writeEmergencyTab_(ss, t, data, asAt); });
    entrySheet_(ss);
    MANUAL_TABS.forEach(function (t) { manualTab_(ss, t); });
    var first = ss.getSheetByName('Sheet1');
    if (first && ss.getSheets().length > 1) ss.deleteSheet(first);
    shareEmergency_(ss, pack);
    var excel = '';
    if (Utilities.formatDate(started, tz, 'u') === '1' ||
        PropertiesService.getScriptProperties().getProperty('EMERGENCY_EXCEL_EVERY_NIGHT') === 'yes') {
      excel = ', Excel copy ' + saveExcel_(ss, started).getName();
    }
    rpc_('rb_log_backup', { p_kind: 'emergency', p_status: 'ok', p_tables: Object.keys(data).length, p_rows: totalRows,
                            p_detail: 'Google Sheet ' + EMERGENCY_NAME + excel });
    Logger.log('Emergency workbook done: ' + totalRows + ' rows. ' + ss.getUrl() + excel);
  } catch (e) {
    try { rpc_('rb_log_backup', { p_kind: 'emergency', p_status: 'failed', p_tables: 0, p_rows: totalRows, p_detail: e.message }); } catch (x) {}
    notify_('Ruchi Buds: emergency workbook FAILED', 'The emergency workbook was not refreshed:\n\n' + e.message +
            '\n\nThe copy from the last good night is still in Drive. Run emergencyWorkbook by hand once the problem is fixed.');
    throw e;
  }
}

/** Saves the Excel copy of the workbook now (Sunday nights this runs by itself). */
function weeklyEmergencyExcel() {
  var f = saveExcel_(emergencySheet_(), new Date());
  Logger.log('Saved ' + f.getName() + ' in ' + BACKUP_FOLDER_NAME + '/' + EMERGENCY_FOLDER);
}

function saveExcel_(ss, when) {
  SpreadsheetApp.flush();
  var res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + ss.getId() + '/export?format=xlsx',
                              { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error('Excel export failed (' + res.getResponseCode() + ').');
  var folder = emergencyFolder_();
  var name = EMERGENCY_NAME + ' ' + Utilities.formatDate(when, 'Asia/Kolkata', 'yyyy-MM-dd') + '.xlsx';
  var old = folder.getFilesByName(name);
  while (old.hasNext()) old.next().setTrashed(true);
  var file = folder.createFile(res.getBlob().setName(name));
  // Keep the newest KEEP_EXCEL copies.
  var all = [], it = folder.getFiles();
  while (it.hasNext()) { var f = it.next(); if (/\.xlsx$/.test(f.getName()) && f.getName().indexOf(EMERGENCY_NAME) === 0) all.push(f); }
  all.sort(function (a, b) { return a.getName() < b.getName() ? 1 : -1; });
  all.slice(KEEP_EXCEL).forEach(function (f) { f.setTrashed(true); });
  return file;
}

/** Directors and the FC (active in the app) can open and type in the workbook. Nobody else is added. */
function shareEmergency_(ss, pack) {
  if (PropertiesService.getScriptProperties().getProperty('EMERGENCY_AUTO_SHARE') === 'no') return;
  var file = DriveApp.getFileById(ss.getId());
  var have = {};
  file.getEditors().concat([file.getOwner()]).forEach(function (u) { if (u) have[u.getEmail().toLowerCase()] = true; });
  pack.users.filter(function (u) { return u.protected && !have[u.email]; }).forEach(function (u) {
    try { file.addEditor(u.email); } catch (e) { Logger.log('Could not share with ' + u.email + ': ' + e.message); }
  });
}

function sheet_(ss, name, index) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name, Math.min(index, ss.getSheets().length));
  return sh;
}

function resetSheet_(sh) {
  var f = sh.getFilter(); if (f) f.remove();
  sh.clear(); sh.setFrozenRows(0);
  if (sh.getMaxColumns() > 30) sh.deleteColumns(31, sh.getMaxColumns() - 30);
}

function titleRow_(sh, row, text, right, width) {
  var r = sh.getRange(row, 1, 1, Math.max(width, 2));
  r.setBackground(FB_MAROON).setFontColor('#FFFFFF').setFontWeight('bold');
  sh.getRange(row, 1).setValue(text).setFontColor(FB_YELLOW).setFontSize(13);
  if (right) sh.getRange(row, Math.max(width, 2)).setValue(right).setHorizontalAlignment('right');
  sh.setRowHeight(row, 30);
}

function cellValue_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + 'T00:00:00');
  if (typeof v === 'object') v = JSON.stringify(v);
  return cap_(v);   // in Code.gs: shortens cells too long for Sheets/Excel
}

function writeEmergencyTab_(ss, tab, data, asAt) {
  var index = EMERGENCY_TABS.indexOf(tab) + 1;
  var sh = sheet_(ss, tab.name, index);
  resetSheet_(sh);
  var width = Math.max.apply(null, tab.sections.map(function (s) { return data[s[1]].cols.length; }));
  titleRow_(sh, 1, 'RUCHI BUDS · ' + tab.name, 'As at ' + asAt, width);
  var row = 2, single = tab.sections.length === 1;
  tab.sections.forEach(function (s) {
    var d = data[s[1]];
    if (!single) {
      row++;
      sh.getRange(row, 1).setValue(s[0]).setFontWeight('bold').setFontColor(FB_MAROON).setFontSize(12);
      row++;
    }
    var head = sh.getRange(row, 1, 1, d.cols.length);
    head.setValues([d.cols]).setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold').setWrap(true);
    var headRow = row;
    row++;
    if (d.rows.length) {
      var vals = d.rows.map(function (r) { return r.map(cellValue_); });
      for (var i = 0; i < vals.length; i += 5000) {
        var part = vals.slice(i, i + 5000);
        sh.getRange(row + i, 1, part.length, d.cols.length).setValues(part);
      }
      d.cols.forEach(function (c, j) {
        var col = sh.getRange(row, j + 1, vals.length, 1);
        if (/₹/.test(c)) col.setNumberFormat('#,##0.00;[Red]-#,##0.00');
        else if (vals.some(function (r) { return r[j] instanceof Date; })) col.setNumberFormat('dd-mmm-yyyy');
      });
      if (vals.length > 1) sh.getRange(row, 1, vals.length, d.cols.length).applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, false, false);
      row += vals.length;
    } else {
      sh.getRange(row, 1).setValue('(none)').setFontColor('#777777');
      row++;
    }
    if (single) {
      sh.setFrozenRows(headRow);
      if (d.rows.length) sh.getRange(headRow, 1, d.rows.length + 1, d.cols.length).createFilter();
    }
  });
  if (!single) sh.setFrozenRows(1);
  sh.autoResizeColumns(1, width);
  for (var c = 1; c <= width; c++) if (sh.getColumnWidth(c) > 320) sh.setColumnWidth(c, 320);
}

/** The one-page guide, first tab. */
function writeGuide_(ss, asAt, pack) {
  var sh = sheet_(ss, 'Start here', 0);
  resetSheet_(sh);
  var url = fallbackUrl_();
  var lines = [
    ['When the app is down'],
    [''],
    ['This workbook is a copy of the app as at ' + asAt + ' (India time). It is refreshed every night at about 3 AM, and an Excel copy is saved every Sunday night in Google Drive, "' + BACKUP_FOLDER_NAME + ' / ' + EMERGENCY_FOLDER + '". Only Directors and the FC can open it.'],
    [''],
    ['1. Keep trading with the fallback app'],
    ['Open the fallback app on a phone or computer: ' + (url || '(the link is in the set-up guide, docs/fallback-setup-guide.md)')],
    ['Sign in with the email address you use for the app. A 6-digit code is emailed to you. You keep the same rights you have in the app.'],
    ['Sale: choose the customer and the packs. The app shows the price and the stock left. Save it to get the invoice (numbered FB-2026-0001 and so on) as a PDF, then send it by WhatsApp or email, or print it.'],
    ['Receipt: money received from a customer. Payment: money paid to a supplier, or an expense paid. Purchase: goods bought.'],
    ['Balances: what customers and suppliers owe, cash and bank, and stock. These start from last night\'s copy and change with each fallback entry.'],
    ['An entry made in error: open Entries and press Cancel (before it is loaded into the app). Its number is not used again.'],
    [''],
    ['2. If even the fallback app cannot be used (no internet)'],
    ['Use the newest Excel copy on the office computer for prices, balances and stock. Write each sale, receipt, payment and purchase in the "App down" tabs (or on paper, with the same columns). Give the customer a hand-written bill.'],
    ['When the app is back, enter those by hand in the app and write the app\'s number in the last column, so nothing is entered twice.'],
    [''],
    ['3. When the app is back'],
    ['A Director or the FC opens the fallback app, goes to "Load into app" and presses the button. Every fallback entry is posted in the app with its FB number, as the person who entered it. Pressing it again never posts anything twice.'],
    ['An entry that cannot be posted (for example, more than the stock, or the person has no right to it) is listed with the reason. Fix it in the app, or enter it by hand and press "Done by hand". The rest still go in.'],
    ['Then check the cash count, the bank balance and the stock in the app against what you counted.'],
    [''],
    ['What this copy cannot show'],
    ['Anything entered in the app after the copy above was made. That is at most one day of entries.'],
    [''],
    ['Tabs'],
    ['Owed · Cash and bank · Stock on hand · Customers · Suppliers · Items and prices · Open invoices · Open bills · Shop orders · Loans and leases · Trial balance · Chart of accounts · Journals (last 3 months) · Users and roles · Fallback entries · App down - Sales, Receipts, Payments, Purchases'],
    ['Do not type in the tabs before "Fallback entries": the next refresh replaces them. The "Fallback entries" and "App down" tabs are never wiped.']
  ];
  titleRow_(sh, 1, 'RUCHI BUDS · Emergency workbook', 'As at ' + asAt, 2);
  sh.getRange(2, 1, lines.length, 1).setValues(lines).setWrap(true).setVerticalAlignment('top');
  [0, 4, 12, 16, 21, 24].forEach(function (i) { sh.getRange(2 + i, 1).setFontWeight('bold').setFontColor(FB_MAROON).setFontSize(12); });
  sh.getRange(2, 1).setFontSize(15);
  sh.setColumnWidth(1, 900); sh.setColumnWidth(2, 160);
  sh.setFrozenRows(1);
  if (url) sh.getRange(7, 1).setFormula('=HYPERLINK("' + url + '","Open the fallback app: ' + url + '")');
  ss.setActiveSheet(sh);
  ss.moveActiveSheet(1);
}

function entrySheet_(ss) {
  var sh = ss.getSheetByName(ENTRY_TAB);
  if (sh) return sh;
  sh = ss.insertSheet(ENTRY_TAB, ss.getSheets().length);
  sh.getRange(1, 1, 1, ENTRY_COLS.length).setValues([ENTRY_COLS]).setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold');
  sh.setFrozenRows(1);
  sh.setColumnWidth(ENTRY_COLS.length, 80);
  sh.getRange('F:F').setNumberFormat('#,##0.00');
  return sh;
}

function manualTab_(ss, t) {
  if (ss.getSheetByName(t.name)) return;
  var sh = ss.insertSheet(t.name, ss.getSheets().length);
  titleRow_(sh, 1, 'RUCHI BUDS · ' + t.name.replace('App down - ', '') + ' written by hand while the app was down', '', t.cols.length);
  sh.getRange(2, 1, 1, t.cols.length).setValues([t.cols]).setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold').setWrap(true);
  sh.getRange(3, 1, 100, t.cols.length).setBorder(true, true, true, true, true, true, '#CCCCCC', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(3, 1, 100, 1).setNumberFormat('dd-mmm-yyyy');
  sh.setFrozenRows(2);
  sh.autoResizeColumns(1, t.cols.length);
}

// =====================================================================
// 2. The fallback app's data (from the nightly copy)
// =====================================================================

/** Reads the fallback data from the database and saves it in Drive. */
function writePack_() {
  var pack = rpc_('rb_fallback_pack', {});
  if (!pack.firm.wordmark_url) pack.firm.wordmark_url = wordmarkDataUrl_();
  var folder = emergencyFolder_(), it = folder.getFilesByName(FB_DATA_FILE), text = JSON.stringify(pack);
  if (it.hasNext()) it.next().setContent(text); else folder.createFile(FB_DATA_FILE, text, 'application/json');
  CacheService.getScriptCache().remove('fbpack');
  return pack;
}

function wordmarkDataUrl_() {
  try {
    var res = UrlFetchApp.fetch(FB_WORDMARK_URL, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) return 'data:image/png;base64,' + Utilities.base64Encode(res.getBlob().getBytes());
  } catch (e) { Logger.log('No logo for the invoices: ' + e.message); }
  return '';
}

var PACK_ = null;
function loadPack_() {
  if (PACK_) return PACK_;
  var it = emergencyFolder_().getFilesByName(FB_DATA_FILE);
  if (!it.hasNext()) throw new Error('The fallback app has no data yet. A Director or the FC must run emergencyWorkbook once in the Apps Script.');
  PACK_ = JSON.parse(it.next().getBlob().getDataAsString());
  return PACK_;
}

function fallbackUrl_() {
  var u = PropertiesService.getScriptProperties().getProperty('FALLBACK_APP_URL');
  if (u) return u;
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; }
}

// =====================================================================
// 3. The fallback app: sign-in
// =====================================================================

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Fallback').setTitle('Ruchi Buds fallback')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function fbUser_(email) {
  email = String(email || '').trim().toLowerCase();
  return loadPack_().users.filter(function (u) { return u.email === email; })[0] || null;
}

/** Step 1: email a 6-digit code. */
function fbSendCode(email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Please type your email address.');
  var u = fbUser_(email);
  if (!u) throw new Error('This email is not an active user of the app (as at the last nightly copy). Ask a Director or the FC.');
  var cache = CacheService.getScriptCache(), sentKey = 'fbsent:' + email, sent = Number(cache.get(sentKey) || 0);
  if (sent >= 5) throw new Error('Too many codes asked for. Wait an hour, or use the last code you were sent.');
  var code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('fbcode:' + email, JSON.stringify({ h: hash_(code + email), tries: 0 }), 600);
  cache.put(sentKey, String(sent + 1), 3600);
  MailApp.sendEmail({ to: email, name: 'Ruchi Buds fallback app',
    subject: 'Ruchi Buds fallback app: your sign-in code ' + code,
    body: 'Your sign-in code is ' + code + '\n\nIt works for 10 minutes. If you did not ask for it, ignore this email.' });
  return { ok: true };
}

/** Step 2: check the code; returns a session token for this device. */
function fbVerify(email, code) {
  email = String(email || '').trim().toLowerCase();
  var cache = CacheService.getScriptCache(), key = 'fbcode:' + email, raw = cache.get(key);
  if (!raw) throw new Error('That code has run out. Ask for a new one.');
  var c = JSON.parse(raw);
  if (c.tries >= 5) { cache.remove(key); throw new Error('Too many wrong codes. Ask for a new one.'); }
  if (hash_(String(code || '').trim() + email) !== c.h) {
    c.tries++; cache.put(key, JSON.stringify(c), 600);
    throw new Error('That code is not right. Check the latest email.');
  }
  cache.remove(key);
  var props = PropertiesService.getScriptProperties(), now = Date.now();
  var all = props.getProperties();
  Object.keys(all).forEach(function (k) {   // tidy away old sessions
    if (k.indexOf('FBS_') === 0) { try { if (JSON.parse(all[k]).x < now) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); } }
  });
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  props.setProperty('FBS_' + hash_(token), JSON.stringify({ e: email, x: now + FB_SESSION_HOURS * 3600000 }));
  return { token: token };
}

function fbSignOut(token) {
  PropertiesService.getScriptProperties().deleteProperty('FBS_' + hash_(String(token || '')));
  return { ok: true };
}

function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}

function session_(token) {
  var raw = PropertiesService.getScriptProperties().getProperty('FBS_' + hash_(String(token || '')));
  if (!raw) throw new Error('SIGNED_OUT');
  var s = JSON.parse(raw);
  if (s.x < Date.now()) throw new Error('SIGNED_OUT');
  var u = fbUser_(s.e);
  if (!u) throw new Error('SIGNED_OUT');
  return u;
}

function can_(u, right) { return u.protected || u.rights.indexOf(right) >= 0; }

// =====================================================================
// 4. The fallback app: what the page calls
// =====================================================================

/** Every call from the page comes here with the session token. */
function fbApi(token, action, payload) {
  var me = session_(token);
  payload = payload || {};
  switch (action) {
    case 'init': return fbInit_(me);
    case 'save': return fbSave_(me, payload);
    case 'cancel': return fbCancel_(me, payload.entry_id, payload.reason);
    case 'email': return fbEmailInvoice_(me, payload.entry_id, payload.to);
    case 'load': return fbLoad_(me);
    case 'done_by_hand': return fbDoneByHand_(me, payload.entry_id, payload.note);
    default: throw new Error('Unknown action.');
  }
}

/** Entries from the sheet, as objects. */
function entries_() {
  var sh = entrySheet_(emergencySheet_()), n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, ENTRY_COLS.length).getValues().map(function (r, i) {
    var d = {}; try { d = JSON.parse(r[14] || '{}'); } catch (e) { d = {}; }
    return { row: i + 2, entry_id: r[0], fb_no: r[1], kind: r[2], date: r[3] instanceof Date ? Utilities.formatDate(r[3], 'Asia/Kolkata', 'yyyy-MM-dd') : String(r[3]),
             party: r[4], amount: Number(r[5]) || 0, mode: r[6], entered_by: r[7], entered_at: r[8] instanceof Date ? r[8].toISOString() : String(r[8]),
             status: r[9], app_ref: r[10], message: r[11], pdf_url: r[12], loaded_at: r[13], data: d.data || {}, view: d.view || {} };
  });
}

/** Entries whose effect is not in last night's copy yet. */
function pending_(pack, list) {
  var loaded = {}; (pack.loaded || []).forEach(function (id) { loaded[id] = true; });
  return list.filter(function (e) { return ['Waiting', 'Failed', 'Loaded'].indexOf(e.status) >= 0 && !loaded[e.entry_id]; });
}

/** Last night's balances and stock, moved on by the fallback entries not yet in it. */
function adjusted_(pack, list) {
  var cust = {}, sup = {}, stock = {}, buy = {}, money = {}, items = {};
  var cashAcc = (pack.money.filter(function (m) { return m.kind === 'cash'; })[0] || {}).id;
  var bankAcc = (pack.money.filter(function (m) { return m.kind === 'bank'; })[0] || {}).id;
  var acc = function (mode) { return mode === 'cash' ? cashAcc : bankAcc; };
  var add = function (o, k, v) { if (k != null) o[k] = (o[k] || 0) + v; };
  pending_(pack, list).forEach(function (e) {
    var d = e.data, v = e.view;
    if (e.kind === 'sale') {
      add(cust, d.customer_id, v.total_paise - (Number(d.paid_paise) || 0));
      if (d.payment_mode !== 'credit') add(money, acc(d.payment_mode), Number(d.paid_paise) || 0);
      (v.lines || []).forEach(function (l) { add(stock, l.key, -l.qty); });
    } else if (e.kind === 'receipt') {
      add(cust, d.customer_id, -d.amount_paise); add(money, acc(d.mode), d.amount_paise);
    } else if (e.kind === 'payment') {
      add(sup, d.supplier_id, -d.amount_paise); add(money, acc(d.mode), -d.amount_paise);
    } else if (e.kind === 'expense') {
      add(money, acc(d.payment_mode), -d.amount_paise);
    } else if (e.kind === 'purchase') {
      if (d.payment_mode === 'credit') add(sup, d.supplier_id, v.total_paise); else add(money, acc(d.payment_mode), -v.total_paise);
      (v.lines || []).forEach(function (l) { add(buy, l.item_id, l.qty_base); add(items, l.item_id, l.qty_base); });
    } else if (e.kind === 'production') {
      (v.outputs || []).forEach(function (l) { add(stock, l.key, l.qty); });
      (v.inputs || []).forEach(function (l) { add(items, l.item_id, -l.qty_base); add(buy, l.item_id, -l.qty_base); });
    } else if (e.kind === 'wastage') {
      if (v.key) add(stock, v.key, -v.qty); else { add(items, d.item_id, -v.qty_base); add(buy, d.item_id, -v.qty_base); }
    } else if (e.kind === 'transfer') {
      add(money, d.from_account_id, -d.amount_paise); add(money, d.to_account_id, d.amount_paise);
    } else if (e.kind === 'sales_return') {
      add(cust, v.customer_id, -v.total_paise);
      if (d.condition === 'restock') (v.lines || []).forEach(function (l) { if (l.key) add(stock, l.key, l.qty); });
    } else if (e.kind === 'shop_order') {
      (v.lines || []).forEach(function (l) { add(stock, l.key, -l.qty); });
    }
  });
  return {
    customers: pack.customers.map(function (c) { return Object.assign({}, c, { balance_paise: c.balance_paise + (cust[c.id] || 0) }); }),
    suppliers: pack.suppliers.map(function (s) { return Object.assign({}, s, { balance_paise: s.balance_paise + (sup[s.id] || 0) }); }),
    products: pack.products.map(function (p) { return Object.assign({}, p, { stock: Math.round((Number(p.stock) + (stock[p.key] || 0)) * 1000) / 1000 }); }),
    buy_items: pack.buy_items.map(function (b) { return Object.assign({}, b, { stock: Number(b.stock) + (buy[b.id] || 0) }); }),
    stock_items: (pack.stock_items || []).map(function (b) { return Object.assign({}, b, { stock: Number(b.stock) + (items[b.id] || 0) }); }),
    money: pack.money.map(function (m) { return Object.assign({}, m, { balance_paise: m.balance_paise + (money[m.id] || 0) }); })
  };
}

function fbInit_(me) {
  var pack = loadPack_(), list = entries_(), adj = adjusted_(pack, list);
  var mine = me.protected ? list : list.filter(function (e) { return e.entered_by === me.email; });
  var firm = Object.assign({}, pack.firm); delete firm.wordmark_url;
  return {
    me: me, firm: firm, as_of: pack.as_of, taken_at: pack.taken_at, pending: pending_(pack, list).length,
    customers: adj.customers, suppliers: adj.suppliers, products: adj.products, buy_items: adj.buy_items, money: adj.money,
    stock_items: adj.stock_items, invoices: returnable_(pack, list),
    expense_categories: pack.expense_categories, today: Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd'),
    entries: mine.slice(-300).reverse().map(function (e) { var x = Object.assign({}, e); delete x.data; delete x.row; return x; })
  };
}

function paise_(v, what) {
  var n = Math.round(Number(String(v == null ? '' : v).replace(/[,₹\s]/g, '')) * 100);
  if (!isFinite(n) || isNaN(n)) throw new Error('Please enter ' + what + ' as a number.');
  return n;
}

function needDate_(d, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || ''))) throw new Error('Please choose the date.');
  if (d > today) throw new Error('The date cannot be in the future.');
  return d;
}

/** Checks one entry against last night's copy and the rights, and saves it with its FB number. */
function fbSave_(me, p) {
  var kind = p.kind, pack = loadPack_(), today = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  if (!FB_KINDS[kind]) throw new Error('Unknown kind of entry.');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var list = entries_(), adj = adjusted_(pack, list), data, view, party, amount, mode;
    if (kind === 'sale') {
      if (!can_(me, 'sales.add')) throw new Error('You do not have the right to make sales.');
      var c = adj.customers.filter(function (x) { return x.id === Number(p.customer_id); })[0];
      if (!c) throw new Error('Please choose the customer (or Walk-in customer).');
      var channel = p.online ? 'online' : c.kind === 'trader' ? 'trader' : 'retail', lines = [], vlines = [], total = 0;
      var order = null;
      if (p.from_order) {
        order = list.filter(function (x) { return x.entry_id === p.from_order; })[0];
        if (!order || order.kind !== 'shop_order' || ['Waiting', 'Failed'].indexOf(order.status) < 0) throw new Error('That shop order is not open any more.');
        // The order's packs are already set aside in the stock shown; give them back for this sale.
        (order.view.lines || []).forEach(function (l) {
          adj.products.forEach(function (x) { if (x.key === l.key) x.stock = Number(x.stock) + l.qty; });
        });
      }
      (p.lines || []).forEach(function (l) {
        if (!l.key || !Number(l.qty)) return;
        var pr = adj.products.filter(function (x) { return x.key === l.key; })[0];
        if (!pr) throw new Error('That item is no longer on sale.');
        var qty = Number(l.qty);
        if (qty <= 0) throw new Error('Quantities must be more than 0.');
        if (pr.pack_id && qty !== Math.floor(qty)) throw new Error('Packs are whole numbers (' + pr.name + ').');
        var list_ = channel === 'trader' ? (pr.trader_paise || pr.retail_paise) : channel === 'online' ? (pr.online_paise || pr.retail_paise) : pr.retail_paise;
        var rate = l.rate === '' || l.rate == null ? list_ : paise_(l.rate, 'the rate');
        if (rate == null) throw new Error('No ' + channel + ' price is set for ' + pr.name + '.');
        if (rate !== list_ && !can_(me, 'sales.edit')) throw new Error('You can sell ' + pr.name + ' only at the price set in the app.');
        if (rate < 0) throw new Error('Prices cannot be negative.');
        var used = vlines.filter(function (v) { return v.key === pr.key; }).reduce(function (a, v) { return a + v.qty; }, 0);
        if (qty + used > Number(pr.stock) + 1e-9) {
          throw new Error('Only ' + Math.max(Number(pr.stock) - used, 0) + ' ' + (pr.pack_id ? 'packs' : pr.unit) + ' of ' + pr.name + ' are left (last night\'s stock less fallback sales).');
        }
        var amt = pr.pack_id ? Math.round(qty * rate) : Math.round(Math.round(qty * (pr.unit === 'pc' ? 1 : 1000) * 1000) / 1000 * rate / (pr.unit === 'pc' ? 1 : 1000));
        total += amt;
        lines.push(pr.pack_id ? { item_id: pr.item_id, pack_id: pr.pack_id, packs: qty, rate_paise: rate }
                              : { item_id: pr.item_id, qty: qty, unit: pr.unit, rate_paise: rate });
        vlines.push({ key: pr.key, name: pr.name, qty: qty, unit: pr.pack_id ? '' : pr.unit, rate_paise: rate, amount_paise: amt });
      });
      if (!lines.length) throw new Error('Add at least one item with a quantity.');
      mode = p.payment_mode;
      if (['cash', 'upi', 'bank', 'credit'].indexOf(mode) < 0) throw new Error('Choose how it was paid: cash, UPI, bank or credit.');
      var paid = mode === 'credit' ? 0 : (p.paid === '' || p.paid == null ? total : paise_(p.paid, 'the amount paid'));
      if (paid < 0 || paid > total) throw new Error('The amount paid must be between 0 and the total.');
      var owed = total - paid;
      if (owed > 0 && c.walk_in) throw new Error('A walk-in sale must be paid in full. To sell on credit, choose the customer.');
      if (owed > 0 && c.credit_limit_paise != null && c.balance_paise + owed > c.credit_limit_paise) {
        throw new Error(c.name + ' would go over their credit limit of ' + rupees_(c.credit_limit_paise) + ' (they owe ' + rupees_(c.balance_paise) + '). Take a payment first.');
      }
      var billName = String(p.bill_name || '').trim() || c.name;
      data = { customer_id: c.id, invoice_date: needDate_(p.date, today), channel: channel, payment_mode: mode, paid_paise: paid,
               payment_ref: p.reference || null, note: p.note || null, lines: lines, bill_name: billName };
      view = { customer: billName, phone: String(p.bill_phone || '').trim() || c.phone, email: c.email, address: String(p.bill_address || '').trim() || c.address,
               lines: vlines, total_paise: total, paid_paise: paid, from_order: order ? order.fb_no : null,
               due_date: owed > 0 ? addDays_(data.invoice_date, c.credit_days || 0) : null };
      party = billName; amount = total;
    } else if (kind === 'receipt') {
      if (!can_(me, 'receipts.add')) throw new Error('You do not have the right to record money received.');
      var rc = pack.customers.filter(function (x) { return x.id === Number(p.customer_id); })[0];
      if (!rc || rc.walk_in) throw new Error('Please choose the customer who paid.');
      mode = p.mode; if (['cash', 'upi', 'bank'].indexOf(mode) < 0) throw new Error('Choose how it was paid: cash, UPI or bank.');
      amount = paise_(p.amount, 'the amount'); if (amount <= 0) throw new Error('Please enter the amount received.');
      data = { customer_id: rc.id, receipt_date: needDate_(p.date, today), mode: mode, amount_paise: amount, reference: p.reference || null, note: p.note || null };
      view = { customer: rc.name, phone: rc.phone }; party = rc.name;
    } else if (kind === 'payment') {
      if (!can_(me, 'purchases.add') && !can_(me, 'cash_bank.add')) throw new Error('You do not have the right to pay suppliers.');
      var s = pack.suppliers.filter(function (x) { return x.id === Number(p.supplier_id); })[0];
      if (!s) throw new Error('Please choose the supplier.');
      mode = p.mode; if (['cash', 'upi', 'bank'].indexOf(mode) < 0) throw new Error('Choose how it was paid: cash, UPI or bank.');
      amount = paise_(p.amount, 'the amount'); if (amount <= 0) throw new Error('Please enter the amount paid.');
      data = { supplier_id: s.id, pay_date: needDate_(p.date, today), mode: mode, amount_paise: amount, reference: p.reference || null, note: p.note || null };
      view = { supplier: s.name }; party = s.name;
    } else if (kind === 'expense') {
      if (!can_(me, 'cash_bank.add')) throw new Error('You do not have the right to enter expenses.');
      var cat = pack.expense_categories.filter(function (x) { return x.id === Number(p.category_id); })[0];
      if (!cat) throw new Error('Please choose what it was for.');
      if (!String(p.description || '').trim()) throw new Error('Please say what it was for (a short note).');
      mode = p.mode; if (['cash', 'upi', 'bank'].indexOf(mode) < 0) throw new Error('Choose how it was paid: cash, UPI or bank.');
      amount = paise_(p.amount, 'the amount'); if (amount <= 0) throw new Error('Please enter the amount.');
      data = { category_id: cat.id, expense_date: needDate_(p.date, today), payee: p.payee || null, description: String(p.description).trim(),
               bill_no: p.bill_no || null, amount_paise: amount, payment_mode: mode, reference: p.reference || null };
      view = { category: cat.name }; party = p.payee || cat.name;
    } else if (kind === 'purchase') {
      if (!can_(me, 'purchases.add')) throw new Error('You do not have the right to enter purchases.');
      var ps = pack.suppliers.filter(function (x) { return x.id === Number(p.supplier_id); })[0];
      if (!ps) throw new Error('Please choose the supplier.');
      mode = p.payment_mode; if (['cash', 'upi', 'bank', 'credit'].indexOf(mode) < 0) throw new Error('Choose the payment: cash, UPI, bank or credit.');
      var noBill = !!p.no_bill;
      if (!noBill && !String(p.bill_no || '').trim()) throw new Error('Enter the supplier\'s bill number, or tick "No supplier bill".');
      if (noBill && !String(p.note || '').trim()) throw new Error('With no supplier bill, add a note (for example the weighing slip details).');
      var pl = [], pv = [], ptotal = 0;
      (p.lines || []).forEach(function (l) {
        if (!l.item_id || !Number(l.qty)) return;
        var it = pack.buy_items.filter(function (x) { return x.id === Number(l.item_id); })[0];
        if (!it) throw new Error('Please choose the item.');
        var unit = l.unit || it.unit; if (it.units.indexOf(unit) < 0) throw new Error('That unit does not fit ' + it.name + '.');
        var q = Number(l.qty); if (q <= 0) throw new Error('Quantities must be more than 0.');
        var rate = paise_(l.rate, 'the rate'); if (rate < 0) throw new Error('Rates cannot be negative.');
        var amt = Math.round(q * rate); ptotal += amt;
        pl.push({ item_id: it.id, unit_code: unit, qty: q, rate_paise: rate });
        pv.push({ item_id: it.id, name: it.name, qty: q, unit: unit, rate_paise: rate, amount_paise: amt, qty_base: q * unitFactor_(unit) / unitFactor_(it.base_unit) });
      });
      if (!pl.length) throw new Error('Add at least one item with a quantity.');
      data = { supplier_id: ps.id, purchase_date: needDate_(p.date, today), payment_mode: mode, no_supplier_bill: noBill,
               bill_no: noBill ? null : String(p.bill_no).trim(), bill_date: needDate_(p.date, today), note: p.note || null, lines: pl };
      view = { supplier: ps.name, lines: pv, total_paise: ptotal }; party = ps.name; amount = ptotal;
    } else if (kind === 'production') {
      if (!can_(me, 'production.add')) throw new Error('You do not have the right to enter production.');
      var fg = adj.stock_items.filter(function (x) { return x.id === Number(p.output_item_id) && x.kind === 'finished'; })[0];
      if (!fg) throw new Error('Please choose the finished product that was made.');
      var outs = [], vouts = [], ins = [], vins = [];
      (p.outputs || []).forEach(function (o) {
        var q = Number(o.qty); if (!o.key || !q) return;
        var pr = adj.products.filter(function (x) { return x.key === o.key && x.item_id === fg.id; })[0];
        if (!pr) throw new Error('That pack is not set up for ' + fg.name + '.');
        if (q < 0 || (pr.pack_id && q !== Math.floor(q))) throw new Error('Packs are whole numbers.');
        outs.push(pr.pack_id ? { pack_id: pr.pack_id, packs: q } : { pack_id: null, qty: q, unit: pr.unit });
        vouts.push({ key: pr.key, name: pr.name, qty: q, unit: pr.pack_id ? 'packs' : pr.unit });
      });
      if (!outs.length) throw new Error('Enter how many packs (or how much loose) were made.');
      (p.inputs || []).forEach(function (l) {
        var q = Number(l.qty); if (!l.item_id || !q) return;
        var it = adj.stock_items.filter(function (x) { return x.id === Number(l.item_id); })[0];
        if (!it || it.kind === 'finished') throw new Error('Please choose what went in.');
        var unit = l.unit || it.unit; if (it.units.indexOf(unit) < 0) throw new Error('That unit does not fit ' + it.name + '.');
        if (q <= 0) throw new Error('Quantities must be more than 0.');
        var qb = q * unitFactor_(unit) / unitFactor_(it.base_unit);
        if (qb > Number(it.stock) + 1e-9) throw new Error('Only ' + Math.round(it.stock * 1000) / 1000 + ' ' + it.base_unit + ' of ' + it.name + ' is in stock.');
        ins.push({ item_id: it.id, qty: q, unit: unit });
        vins.push({ item_id: it.id, name: it.name, qty: q, unit: unit, qty_base: qb });
      });
      if (!ins.length) throw new Error('Add what went in.');
      data = { batch_date: needDate_(p.date, today), output_item_id: fg.id, inputs: ins, outputs: outs, note: p.note || null };
      view = { product: fg.name, outputs: vouts, inputs: vins }; party = fg.name; amount = 0; mode = '';
    } else if (kind === 'wastage') {
      if (!can_(me, 'stock.add')) throw new Error('You do not have the right to write stock off.');
      if (!String(p.reason || '').trim()) throw new Error('Please give the reason (for example "jar broken").');
      var wq = Number(p.qty); if (!(wq > 0)) throw new Error('Enter how much was lost.');
      if (String(p.what || '').charAt(0) !== 's') {
        var wp = adj.products.filter(function (x) { return x.key === p.what; })[0];
        if (!wp) throw new Error('Please choose the item.');
        if (wp.pack_id && wq !== Math.floor(wq)) throw new Error('Packs are whole numbers.');
        if (wq > Number(wp.stock) + 1e-9) throw new Error('Only ' + wp.stock + ' of ' + wp.name + ' are in stock.');
        data = wp.pack_id ? { adj_date: needDate_(p.date, today), item_id: wp.item_id, pack_id: wp.pack_id, packs: wq, reason: String(p.reason).trim() }
                          : { adj_date: needDate_(p.date, today), item_id: wp.item_id, qty: wq, unit: wp.unit, reason: String(p.reason).trim() };
        view = { key: wp.key, name: wp.name, qty: wq, unit: wp.pack_id ? 'packs' : wp.unit }; party = wp.name;
      } else {
        var wi = adj.stock_items.filter(function (x) { return 's' + x.id === p.what; })[0];
        if (!wi) throw new Error('Please choose the item.');
        var wu = p.unit || wi.base_unit; if (wi.units.indexOf(wu) < 0) throw new Error('That unit does not fit ' + wi.name + '.');
        var wb = wq * unitFactor_(wu) / unitFactor_(wi.base_unit);
        if (wb > Number(wi.stock) + 1e-9) throw new Error('Only ' + Math.round(wi.stock * 1000) / 1000 + ' ' + wi.base_unit + ' of ' + wi.name + ' is in stock.');
        data = { adj_date: needDate_(p.date, today), item_id: wi.id, qty: wq, unit: wu, reason: String(p.reason).trim() };
        view = { name: wi.name, qty: wq, unit: wu, qty_base: wb }; party = wi.name;
      }
      amount = 0; mode = '';
    } else if (kind === 'transfer') {
      if (!can_(me, 'cash_bank.add')) throw new Error('You do not have the right to move money between cash and bank.');
      var mf = pack.money.filter(function (x) { return x.id === Number(p.from_account_id); })[0];
      var mt = pack.money.filter(function (x) { return x.id === Number(p.to_account_id); })[0];
      if (!mf || !mt) throw new Error('Choose where the money came from and where it went.');
      if (mf.id === mt.id) throw new Error('The two accounts must be different.');
      amount = paise_(p.amount, 'the amount'); if (amount <= 0) throw new Error('Please enter the amount.');
      data = { transfer_date: needDate_(p.date, today), from_account_id: mf.id, to_account_id: mt.id, amount_paise: amount,
               reference: p.reference || null, note: p.note || null };
      view = { from: mf.name, to: mt.name }; party = mf.name + ' → ' + mt.name; mode = '';
    } else if (kind === 'sales_return') {
      if (!can_(me, 'sales.add')) throw new Error('You do not have the right to enter returns.');
      var inv = returnable_(pack, list).filter(function (x) { return x.invoice_no === p.invoice_no; })[0];
      if (!inv) throw new Error('Please choose the invoice the goods came back from.');
      if (!String(p.reason || '').trim()) throw new Error('Please give the reason for the return.');
      var cond = p.condition === 'discard' ? 'discard' : 'restock', rl = [], rv = [], rtotal = 0;
      (p.lines || []).forEach(function (l) {
        var q = Number(l.qty); if (!q) return;
        var il = inv.lines.filter(function (x) { return x.line_no === Number(l.line_no); })[0];
        if (!il) throw new Error('That line is not on the invoice.');
        var sold = il.packs != null ? Number(il.packs) : Number(il.qty);
        if (q < 0 || (il.packs != null && q !== Math.floor(q))) throw new Error('Packs are whole numbers.');
        if (q > sold - il.returned + 1e-9) throw new Error('Only ' + (sold - il.returned) + ' of ' + il.name + ' can still come back.');
        var val = Math.round(il.total_paise * q / sold); rtotal += val;
        rl.push(il.packs != null ? { line_no: il.line_no, packs: q } : { line_no: il.line_no, qty: q, unit: il.unit });
        rv.push({ key: il.key, name: il.name, qty: q, unit: il.packs != null ? '' : il.unit, amount_paise: val, rate_paise: Math.round(val / q) });
      });
      if (!rl.length) throw new Error('Enter how much came back.');
      data = { invoice_no: inv.invoice_no, return_date: needDate_(p.date, today), reason: String(p.reason).trim(), condition: cond, lines: rl };
      view = { invoice_no: inv.invoice_no, customer_id: inv.customer_id, customer: inv.customer, phone: inv.phone, lines: rv, total_paise: rtotal, paid_paise: 0 };
      party = inv.customer; amount = rtotal; mode = cond;
    } else if (kind === 'journal_note') {
      if (!String(p.text || '').trim()) throw new Error('Please write what happened, for the FC to post.');
      amount = p.amount === '' || p.amount == null ? 0 : paise_(p.amount, 'the amount');
      data = { note_date: needDate_(p.date, today), text: String(p.text).trim(), amount_paise: amount || null };
      view = {}; party = String(p.text).trim().slice(0, 60); mode = '';
    } else if (kind === 'shop_order') {
      if (!can_(me, 'shop.edit') && !can_(me, 'sales.add')) throw new Error('You do not have the right to take shop orders.');
      var name = String(p.name || '').trim(), phone = String(p.phone || '').replace(/\D/g, '').slice(-10);
      if (!name) throw new Error('Please enter the customer\'s name.');
      if (phone.length !== 10) throw new Error('Please enter a 10-digit mobile number.');
      var fulfil = p.fulfil === 'pickup' ? 'pickup' : 'delivery', pay = p.pay_method === 'cod' ? 'cod' : 'upi';
      if (fulfil === 'delivery' && (!String(p.address || '').trim() || !/^[1-9]\d{5}$/.test(String(p.pin_code || '').trim()))) {
        throw new Error('For delivery, enter the address and the 6-digit PIN code.');
      }
      var ol = [], ov = [], ototal = 0;
      (p.lines || []).forEach(function (l) {
        var q = Number(l.qty); if (!l.key || !q) return;
        var pr = adj.products.filter(function (x) { return x.key === l.key && x.pack_id; })[0];
        if (!pr) throw new Error('Please choose the item.');
        if (q !== Math.floor(q) || q < 0) throw new Error('Packs are whole numbers.');
        if (q > Number(pr.stock) + 1e-9) throw new Error('Only ' + pr.stock + ' of ' + pr.name + ' are left.');
        if (pay === 'cod' && !pr.cod_allowed) throw new Error(pr.name + ' cannot be paid for on delivery. Choose UPI.');
        var rate = pr.online_paise || pr.retail_paise; ototal += Math.round(q * rate);
        ol.push({ pack_id: pr.pack_id, packs: q });
        ov.push({ key: pr.key, name: pr.name, qty: q, unit: '', rate_paise: rate, amount_paise: Math.round(q * rate) });
      });
      if (!ol.length) throw new Error('Add at least one item.');
      data = { name: name, phone: phone, fulfil: fulfil, address: String(p.address || '').trim() || null, pin_code: String(p.pin_code || '').trim() || null,
               note: [p.note, p.upi_ref ? 'UPI ref ' + p.upi_ref : ''].filter(String).join('. ') || null, pay_method: pay, lines: ol };
      view = { customer: name, phone: phone, address: data.address, lines: ov, total_paise: ototal, paid_paise: 0 };
      party = name; amount = ototal; mode = pay;
    }
    var date = data.invoice_date || data.receipt_date || data.pay_date || data.expense_date || data.purchase_date || data.batch_date ||
               data.adj_date || data.transfer_date || data.return_date || data.note_date || today;
    var fbNo = nextFbNo_(kind, date, list);
    var entry = { entry_id: Utilities.getUuid(), fb_no: fbNo, kind: kind, date: date, party: party, amount: amount, mode: mode,
                  entered_by: me.email, entered_at: new Date().toISOString(), status: 'Waiting', data: data, view: view };
    var pdfUrl = '';
    if (kind === 'sale' || kind === 'sales_return') pdfUrl = invoicePdf_(entry, pack).getUrl();
    var sh = entrySheet_(emergencySheet_());
    sh.appendRow([entry.entry_id, fbNo, kind, date, party, amount / 100, mode, me.email, new Date(), 'Waiting', '', '', pdfUrl, '',
                  JSON.stringify({ data: data, view: view })]);
    if (kind === 'sale' && order) setEntry_(order.row, { status: 'Became sale', message: 'Invoice ' + fbNo + ' (' + me.name + ')' });
    SpreadsheetApp.flush();
    var out = { entry_id: entry.entry_id, fb_no: fbNo, kind: kind, amount: amount, pdf_url: pdfUrl };
    if (kind === 'sale' || kind === 'sales_return') out.whatsapp = whatsappLink_(entry, pack, pdfUrl);
    return out;
  } finally {
    lock.releaseLock();
  }
}

/** Invoices goods can come back from: the app's (last 120 days, from the nightly copy) and the fallback ones. */
function returnable_(pack, list) {
  var have = {}, out = [];
  (pack.invoices || []).forEach(function (i) {
    have[i.invoice_no] = true;
    out.push({ invoice_no: i.invoice_no, date: i.date, customer_id: i.customer_id, customer: i.customer, phone: i.phone, is_demo: i.is_demo,
      lines: (i.lines || []).map(function (l) {
        return { line_no: l.line_no, name: l.name, packs: l.packs, qty: l.qty, unit: l.unit, total_paise: l.total_paise, returned: Number(l.returned) || 0,
                 key: l.pack_id ? 'p' + l.pack_id : 'i' + l.item_id };
      }) });
  });
  list.forEach(function (e) {
    if (e.kind !== 'sale' || have[e.fb_no] || ['Waiting', 'Failed', 'Loaded'].indexOf(e.status) < 0) return;
    out.unshift({ invoice_no: e.fb_no, date: e.date, customer_id: e.data.customer_id, customer: e.view.customer, phone: e.view.phone,
      lines: (e.view.lines || []).map(function (l, i) {
        return { line_no: i + 1, name: l.name, packs: l.unit ? null : l.qty, qty: l.unit ? l.qty : null, unit: l.unit || null,
                 total_paise: l.amount_paise, returned: 0, key: l.key };
      }) });
  });
  // Less what fallback returns not yet in the copy take back.
  var loaded = {}; (pack.loaded || []).forEach(function (id) { loaded[id] = true; });
  list.forEach(function (e) {
    if (e.kind !== 'sales_return' || loaded[e.entry_id] || ['Waiting', 'Failed', 'Loaded'].indexOf(e.status) < 0) return;
    var inv = out.filter(function (x) { return x.invoice_no === e.data.invoice_no; })[0];
    if (!inv) return;
    (e.data.lines || []).forEach(function (l) {
      inv.lines.forEach(function (x) { if (x.line_no === l.line_no) x.returned += Number(l.packs != null ? l.packs : l.qty) || 0; });
    });
  });
  return out;
}

function unitFactor_(u) { return { g: 1, kg: 1000, ml: 1, l: 1000, pc: 1, box: 1 }[u] || 1; }

function addDays_(d, n) {
  var x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + Number(n || 0));
  return x.toISOString().slice(0, 10);
}

/** FB-2026-0001, FB-RCT-2026-0001 ...: one running number per kind and year, never reused. */
function nextFbNo_(kind, date, list) {
  var prefix = FB_PREFIX[kind] + '-' + date.slice(0, 4) + '-', props = PropertiesService.getScriptProperties();
  var key = 'FB_SEQ_' + prefix, last = Number(props.getProperty(key) || 0);
  list.forEach(function (e) {
    if (String(e.fb_no).indexOf(prefix) === 0) last = Math.max(last, Number(String(e.fb_no).slice(prefix.length)) || 0);
  });
  props.setProperty(key, String(last + 1));
  return prefix + ('000' + (last + 1)).slice(-Math.max(4, String(last + 1).length));
}

function findEntry_(id) {
  var e = entries_().filter(function (x) { return x.entry_id === id; })[0];
  if (!e) throw new Error('Entry not found.');
  return e;
}

function setEntry_(row, fields) {
  var sh = entrySheet_(emergencySheet_());
  var map = { status: 10, app_ref: 11, message: 12, pdf_url: 13, loaded_at: 14 };
  Object.keys(fields).forEach(function (k) { sh.getRange(row, map[k]).setValue(fields[k]); });
}

function fbCancel_(me, id, reason) {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var e = findEntry_(id);
    if (e.entered_by !== me.email && !me.protected) throw new Error('Only the person who entered it, or a Director or the FC, can cancel it.');
    if (['Waiting', 'Failed'].indexOf(e.status) < 0) throw new Error('Only an entry not yet loaded into the app can be cancelled. Cancel it in the app instead.');
    if (!String(reason || '').trim()) throw new Error('Please give the reason.');
    setEntry_(e.row, { status: 'Cancelled', message: 'Cancelled by ' + me.name + ': ' + String(reason).trim() });
    return { ok: true };
  } finally { lock.releaseLock(); }
}

function fbDoneByHand_(me, id, note) {
  if (!me.protected) throw new Error('Only a Director or the FC can do this.');
  var e = findEntry_(id);
  if (e.status !== 'Failed') throw new Error('Only an entry that could not be loaded can be marked as done by hand.');
  setEntry_(e.row, { status: 'Done by hand', message: 'Entered by hand in the app (' + me.name + ')' + (note ? ': ' + note : '') });
  return { ok: true };
}

// =====================================================================
// 5. Invoices: PDF in the app's layout, email and WhatsApp
// =====================================================================

function rupees_(p) {
  var neg = p < 0, s = (Math.abs(Math.round(p)) / 100).toFixed(2), parts = s.split('.'), x = parts[0];
  var last3 = x.slice(-3), rest = x.slice(0, -3);
  if (rest) last3 = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
  return (neg ? '-' : '') + '₹' + last3 + '.' + parts[1];
}

var ONES_ = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
var TENS_ = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function two_(n) { return n < 20 ? ONES_[n] : TENS_[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES_[n % 10] : ''); }
function three_(n) { return n >= 100 ? ONES_[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' and ' + two_(n % 100) : '') : two_(n); }
/** As on the app's invoice: "Rupees One Thousand Two Hundred and Fifty Only". */
function words_(paise) {
  paise = Math.abs(Math.round(Number(paise) || 0));
  var r = Math.floor(paise / 100), p = paise % 100;
  if (r === 0) return p ? two_(p) + ' Paise Only' : 'Rupees Zero Only';
  var parts = [], crore = Math.floor(r / 10000000); r %= 10000000;
  var lakh = Math.floor(r / 100000); r %= 100000;
  var thou = Math.floor(r / 1000); r %= 1000;
  if (crore) parts.push((crore >= 1000 ? words_(crore * 100).replace(/^Rupees | Only$/g, '') : three_(crore)) + ' Crore');
  if (lakh) parts.push(two_(lakh) + ' Lakh');
  if (thou) parts.push(two_(thou) + ' Thousand');
  if (r) parts.push(three_(r));
  return 'Rupees ' + parts.join(' ') + (p ? ' and ' + two_(p) + ' Paise' : '') + ' Only';
}

function esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

function fmtDate_(d) {
  if (!d) return '';
  var m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return d.slice(8, 10) + '-' + m[Number(d.slice(5, 7)) - 1] + '-' + d.slice(0, 4);
}

var MODE_NAMES = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', credit: 'Credit' };

/** The invoice as HTML, laid out like the app's printed invoice. */
function invoiceHtml_(e, pack) {
  var f = pack.firm, v = e.view, d = e.data, owed = v.total_paise - v.paid_paise, cn = e.kind === 'sales_return';
  var firmLines = ['<b>' + esc_(f.firm_name) + (f.legal_form === 'LLP' ? ' LLP' : '') + '</b>'];
  if (f.address) firmLines.push(esc_(f.address).replace(/\n/g, '<br>'));
  var contact = [f.phone ? 'Phone ' + esc_(f.phone) : '', f.email ? esc_(f.email) : ''].filter(String).join(' · ');
  if (contact) firmLines.push(contact);
  if (f.fssai_no) firmLines.push('FSSAI no. ' + esc_(f.fssai_no));
  if (f.legal_form === 'LLP' && f.llpin) firmLines.push('LLPIN ' + esc_(f.llpin)); else if (f.firm_reg_no) firmLines.push('Firm Reg. no. ' + esc_(f.firm_reg_no));
  var rows = v.lines.map(function (l, i) {
    return '<tr><td>' + (i + 1) + '</td><td>' + esc_(l.name) + '</td><td class="n">' + l.qty + (l.unit ? ' ' + l.unit : '') + '</td>' +
      '<td class="n">' + rupees_(l.rate_paise) + (l.unit ? ' /' + l.unit : '') + '</td><td class="n">' + rupees_(l.amount_paise) + '</td>' +
      '<td class="n"><b>' + rupees_(l.amount_paise) + '</b></td></tr>';
  }).join('');
  var css = 'body{font-family:Arial,Helvetica,sans-serif;color:#222;font-size:12px;margin:0}' +
    '.head{border-bottom:3px solid ' + FB_MAROON + ';padding-bottom:8px;margin-bottom:10px;width:100%}' +
    '.brand{background:' + FB_MAROON + ';padding:6px 10px;border-radius:6px;display:inline-block}.brand img{height:48px}' +
    '.brandtxt{color:' + FB_YELLOW + ';font-weight:bold;font-size:20px;letter-spacing:1px}' +
    '.title{font-size:18px;font-weight:800;color:' + FB_MAROON + ';letter-spacing:1px;text-align:right}' +
    'table{border-collapse:collapse}.lines{width:100%;margin-top:8px}.lines th,.lines td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left;vertical-align:top}' +
    '.lines th{background:' + FB_CREAM + '}.n{text-align:right!important;white-space:nowrap}.lines tfoot td{font-weight:bold;border-top:2px solid #ccc}' +
    '.kv td{padding:2px 8px 2px 0}.muted{color:#666}.sum td{padding:3px 0 3px 16px}.grand td{font-weight:bold;font-size:14px;color:' + FB_MAROON + ';border-top:2px solid ' + FB_MAROON + '}' +
    '.sign{text-align:right;margin-top:24px}.small{font-size:10px;color:#666}';
  var logo = f.wordmark_url ? '<div class="brand"><img src="' + f.wordmark_url + '"></div>' : '<div class="brand"><span class="brandtxt">RUCHI BUDS</span></div>';
  return '<html><head><meta charset="utf-8"><style>' + css + '</style></head><body>' +
    '<table class="head"><tr><td style="width:180px;vertical-align:top">' + logo + '</td><td style="vertical-align:top;padding-left:12px">' +
    firmLines.join('<br>') + '</td><td style="vertical-align:top" class="title">' + (cn ? 'CREDIT NOTE' : 'INVOICE') + '</td></tr></table>' +
    '<table style="width:100%"><tr><td style="vertical-align:top"><span class="muted">Bill to</span><br><b>' + esc_(v.customer) + '</b>' +
    (v.address ? '<br>' + esc_(v.address).replace(/\n/g, '<br>') : '') + (v.phone ? '<br>Phone ' + esc_(v.phone) : '') + '</td>' +
    '<td style="vertical-align:top;text-align:right"><table class="kv" style="margin-left:auto"><tr><td>' + (cn ? 'Credit note no.' : 'Invoice no.') + '</td><td><b>' + esc_(e.fb_no) + '</b></td></tr>' +
    '<tr><td>Date</td><td>' + fmtDate_(cn ? d.return_date : d.invoice_date) + '</td></tr>' +
    (cn ? '<tr><td>Against invoice</td><td>' + esc_(d.invoice_no) + '</td></tr><tr><td>Reason</td><td>' + esc_(d.reason) + '</td></tr>'
        : (v.due_date && owed > 0 ? '<tr><td>Due by</td><td>' + fmtDate_(v.due_date) + '</td></tr>' : '') +
          '<tr><td>Payment</td><td>' + esc_(MODE_NAMES[d.payment_mode]) + (d.payment_ref ? ', ref ' + esc_(d.payment_ref) : '') + '</td></tr>') +
    '</table></td></tr></table>' +
    '<table class="lines"><thead><tr><th>#</th><th>Item</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount</th><th class="n">Total</th></tr></thead>' +
    '<tbody>' + rows + '</tbody><tfoot><tr><td colspan="5" class="n">Totals</td><td class="n">' + rupees_(v.total_paise) + '</td></tr></tfoot></table>' +
    '<table style="width:100%;margin-top:10px"><tr><td style="vertical-align:top"><p><b>' + esc_(words_(v.total_paise)) + '</b></p>' +
    (cn ? '<p class="muted">This amount is credited to your account with us.</p>' : '<p class="muted">The firm is not registered under GST, so no GST is charged.</p>') +
    (d.note ? '<p>' + esc_(d.note) + '</p>' : '') +
    (f.invoice_footer ? '<p>' + esc_(f.invoice_footer).replace(/\n/g, '<br>') + '</p>' : '') + '</td>' +
    '<td style="vertical-align:top;text-align:right"><table class="sum" style="margin-left:auto">' +
    (cn ? '<tr class="grand"><td>Credit note total</td><td class="n">' + rupees_(v.total_paise) + '</td></tr>'
        : '<tr><td>Invoice total</td><td class="n"><b>' + rupees_(v.total_paise) + '</b></td></tr>' +
          (v.paid_paise ? '<tr><td>Paid at the sale</td><td class="n">' + rupees_(v.paid_paise) + '</td></tr>' : '') +
          '<tr class="grand"><td>' + (owed > 0 ? 'Balance due' : 'Paid in full') + '</td><td class="n">' + (owed > 0 ? rupees_(owed) : '✓') + '</td></tr>') +
    '</table></td></tr></table>' +
    '<p class="sign">For ' + esc_(f.firm_name) + '<br><br><br>Authorised signatory</p>' +
    '<p class="small">This is a computer-generated ' + (cn ? 'credit note' : 'invoice') + '.</p></body></html>';
}

function invoicePdf_(e, pack) {
  var blob = HtmlService.createHtmlOutput(invoiceHtml_(e, pack)).getBlob().getAs('application/pdf')
    .setName(e.fb_no + ' ' + String(e.view.customer).replace(/[\\\/:*?"<>|]/g, '') + '.pdf');
  var folder = getOrCreateFolder_(emergencyFolder_(), 'Invoices');
  var file = folder.createFile(blob);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (x) { Logger.log('Link sharing is off for invoices: ' + x.message); }
  return file;
}

function pdfFile_(e) {
  var m = String(e.pdf_url || '').match(/\/d\/([\w-]+)/) || String(e.pdf_url || '').match(/id=([\w-]+)/);
  if (!m) throw new Error('This entry has no invoice PDF.');
  return DriveApp.getFileById(m[1]);
}

function whatsappLink_(e, pack, url) {
  var phone = String(e.view.phone || '').replace(/\D/g, '');
  if (phone.length === 10) phone = '91' + phone;
  if (phone.length === 11 && phone.charAt(0) === '0') phone = '91' + phone.slice(1);
  var text = e.kind === 'sales_return'
    ? 'Credit note ' + e.fb_no + ' from ' + pack.firm.firm_name + ' against invoice ' + e.data.invoice_no + ': ' + rupees_(e.view.total_paise) + '.\n' + url
    : 'Invoice ' + e.fb_no + ' from ' + pack.firm.firm_name + ', dated ' + fmtDate_(e.data.invoice_date) + ': total ' + rupees_(e.view.total_paise) +
      (e.view.total_paise > e.view.paid_paise ? ', balance due ' + rupees_(e.view.total_paise - e.view.paid_paise) : ', paid in full') +
      '.\n' + url + '\nThank you!';
  return 'https://wa.me/' + (phone.length >= 11 ? phone : '') + '?text=' + encodeURIComponent(text);
}

function fbEmailInvoice_(me, id, to) {
  var e = findEntry_(id), pack = loadPack_();
  if (e.kind !== 'sale' && e.kind !== 'sales_return') throw new Error('Only a sale or a return has a PDF to send.');
  if (e.entered_by !== me.email && !me.protected && !can_(me, 'sales.add')) throw new Error('You cannot send this invoice.');
  to = String(to || e.view.email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw new Error('Please type the customer\'s email address.');
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('The daily email limit is used up. Send it by WhatsApp instead.');
  var f = pack.firm;
  MailApp.sendEmail({
    to: to, name: f.firm_name, replyTo: f.email || undefined,
    subject: (e.kind === 'sale' ? 'Invoice ' : 'Credit note ') + e.fb_no + ' from ' + f.firm_name,
    body: 'Dear ' + e.view.customer + ',\n\nPlease find attached ' + (e.kind === 'sale' ? 'invoice ' : 'credit note ') + e.fb_no + ' dated ' + fmtDate_(e.date) +
      ' for ' + rupees_(e.view.total_paise) + '.\n\nThank you,\n' + f.firm_name + (f.phone ? '\n' + f.phone : ''),
    attachments: [pdfFile_(e).getBlob()]
  });
  return { ok: true, to: to };
}

// =====================================================================
// 6. Load into app (once the app is back)
// =====================================================================

function fbLoad_(me) {
  if (!me.protected) throw new Error('Only a Director or the FC can load the fallback entries into the app.');
  var started = Date.now(), lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Someone else is saving or loading right now. Try again in a minute.');
  var res = { loaded: 0, already: 0, failed: [], left: 0 };
  try {
    var todo = entries_().filter(function (e) { return e.status === 'Waiting' || e.status === 'Failed'; })
      // Shop orders last: they only set packs aside, while sales and returns already happened.
      .sort(function (a, b) {
        var ka = a.kind === 'shop_order' ? 1 : 0, kb = b.kind === 'shop_order' ? 1 : 0;
        return ka !== kb ? ka - kb : a.entered_at < b.entered_at ? -1 : 1;
      });
    for (var i = 0; i < todo.length; i++) {
      if (Date.now() - started > 4.5 * 60000) { res.left = todo.length - i; break; }
      var e = todo[i], r;
      try {
        r = rpc_('rb_fallback_load', { p: { entry_id: e.entry_id, kind: e.kind, fb_no: e.fb_no, entered_by: e.entered_by, data: e.data },
                                       p_loader: me.email });
      } catch (x) {
        if (/Only a Director|not a user|not an active user/.test(x.message)) throw new Error(x.message.replace(/^.*?"message":"([^"]+)".*$/, '$1'));
        throw new Error('The app\'s database cannot be reached yet, so nothing more was loaded. Try again later. (' + x.message.slice(0, 120) + ')');
      }
      if (r.status === 'loaded' || r.status === 'already') {
        setEntry_(e.row, { status: 'Loaded', app_ref: r.app_ref || '', message: r.status === 'already' ? 'Was already in the app' : '', loaded_at: new Date() });
        res[r.status === 'loaded' ? 'loaded' : 'already']++;
      } else {
        setEntry_(e.row, { status: 'Failed', message: r.error || 'Could not be posted' });
        res.failed.push({ fb_no: e.fb_no, kind: FB_KINDS[e.kind], party: e.party, error: r.error });
      }
    }
    try { writePack_(); } catch (x) { Logger.log('Could not refresh the fallback data: ' + x.message); }
    try {
      rpc_('rb_log_backup', { p_kind: 'fallback', p_status: res.failed.length ? 'failed' : 'ok', p_tables: res.loaded, p_rows: res.failed.length,
        p_detail: 'Fallback entries loaded by ' + me.email + ': ' + res.loaded + ' posted, ' + res.already + ' already in, ' + res.failed.length + ' failed' + (res.left ? ', ' + res.left + ' left' : '') });
    } catch (x) {}
    return res;
  } finally { lock.releaseLock(); }
}
