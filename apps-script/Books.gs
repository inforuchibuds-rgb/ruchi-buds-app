/**
 * =====================================================================
 * RUCHI BUDS APP · Books.gs · Version 1.0 · 12-Dec-2026
 * Two Google Sheets, refreshed every night, read-only:
 *
 *   booksWorkbook(): "Ruchi Buds Books", for accounts work: Start here,
 *     Ledger (choose any account and dates), Day book, Trial balance,
 *     Balance sheet, Profit and loss, Cash flow (Indian AS, Schedule III
 *     Division I, AS 3), Sales register, Purchase register, Expense
 *     register, Cash and bank book, Debtors, Creditors, Stock, Loans and
 *     leases. Runs about 4 AM India time.
 *   dataCopyWorkbook(): "Ruchi Buds Data copy", every table of the app,
 *     one tab each, like the Excel backup, but with amounts in rupees
 *     (not paise) and names next to the ids. Runs about 5 AM.
 *
 * Both are saved in Google Drive, "Ruchi Buds Backups / Books", and
 * shared with the Directors and the FC only. Each refresh replaces the
 * tabs, except the Ledger tab's choices (account and dates), which stay.
 * DEMO entries are left out of the Books unless the Script Property
 * BOOKS_INCLUDE_DEMO is yes (only for trying it out before go-live). The
 * Data copy keeps every row (DEMO rows show TRUE in is_demo).
 *
 * Set-up: run 15_books.sql in Supabase, add this file to the Apps Script,
 * run setupTriggers() again, then booksWorkbook() and dataCopyWorkbook()
 * once. See docs/sheets-backup-app-guide.md.
 * =====================================================================
 */

var BOOKS_FOLDER = 'Books';
var BOOKS_NAME = 'Ruchi Buds Books';
var DATA_COPY_NAME = 'Ruchi Buds Data copy';
var AUDIT_KEEP_ROWS = 50000;   // the newest audit log rows kept in the Data copy (Google Sheets holds 10 million cells)

// The Books tabs, in order. Each section is [heading, dataset, source], source 'b' = rb_books_rows, 'e' = rb_emergency_rows.
var BOOKS_TABS = [
  { name: 'Day book', sections: [['Day book', 'daybook', 'b']], totals: ['Debit ₹', 'Credit ₹'] },
  { name: 'Trial balance', sections: [['Year to date', 'tb_year', 'b'], ['This month', 'tb_month', 'b']],
    totals: ['Opening debit ₹', 'Opening credit ₹', 'Debit ₹', 'Credit ₹', 'Closing debit ₹', 'Closing credit ₹'] },
  { name: 'Sales register', sections: [['Invoices and credit notes', 'sales_register', 'b']],
    totals: ['Taxable value ₹', 'CGST ₹', 'SGST ₹', 'IGST ₹', 'Total ₹', 'Received or adjusted ₹', 'Still owed ₹'] },
  { name: 'Purchase register', sections: [['Supplier bills', 'purchase_register', 'b']],
    totals: ['Taxable value ₹', 'GST ₹', 'Bill total ₹', 'Paid ₹', 'Still owed ₹'] },
  { name: 'Expense register', sections: [['Expenses', 'expense_register', 'b']], totals: ['Amount ₹', 'GST ₹', 'Total ₹', 'Still owed ₹'] },
  { name: 'Cash and bank book', sections: [['Cash and bank book', 'cash_bank_book', 'b']] },
  { name: 'Debtors', sections: [['Customers who owe us, with ageing', 'owed_customers', 'e'], ['Unpaid invoices', 'open_invoices', 'e']],
    totals: ['Owed ₹', 'Not yet due ₹', '1-30 days ₹', '31-60 days ₹', '61-90 days ₹', 'Over 90 days ₹', 'Still owed ₹'] },
  { name: 'Creditors', sections: [['Suppliers we owe', 'owed_suppliers', 'e'], ['Unpaid supplier and expense bills', 'open_bills', 'e']],
    totals: ['We owe ₹', 'Overdue ₹', 'Still owed ₹'] },
  { name: 'Stock', sections: [['Stock on hand', 'stock', 'e']], totals: ['Value ₹'] },
  { name: 'Loans and leases', sections: [['Loans and leases', 'loans', 'e'], ['Due in the next 30 days', 'loans_due', 'e']] },
  { name: 'Balances b/f', sections: [['Balances brought forward to the first day of the Day book', 'opening', 'b']] },
  { name: 'Lists', sections: [['Accounts for the Ledger tab', 'ledger_accounts', 'b']] }
];

var CF_ROWS = [
  ['h', 'A. Cash flow from operating activities'],
  ['A_pbt', 'Net profit before tax'], ['t', 'Adjustments for:'], ['A_adj_dep', 'Depreciation, amortisation and impairment'],
  ['A_adj_prov', 'Provision for doubtful debts'], ['A_adj_other', 'Other non-cash items'], ['A_adj_fin', 'Finance costs'], ['A_adj_inc', 'Interest and dividend income'],
  ['s', 'Operating profit before working capital changes', ['A_pbt', 'A_adj_dep', 'A_adj_prov', 'A_adj_other', 'A_adj_fin', 'A_adj_inc']],
  ['t', 'Changes in working capital:'], ['A_wc_inv', '(Increase) / decrease in inventories'], ['A_wc_tr', '(Increase) / decrease in trade receivables'],
  ['A_wc_assets', '(Increase) / decrease in loans, advances and other assets'], ['A_wc_tp', 'Increase / (decrease) in trade payables'],
  ['A_wc_liab', 'Increase / (decrease) in other liabilities and provisions'],
  ['s', 'Cash generated from operations', ['A_pbt', 'A_adj_dep', 'A_adj_prov', 'A_adj_other', 'A_adj_fin', 'A_adj_inc', 'A_wc_inv', 'A_wc_tr', 'A_wc_assets', 'A_wc_tp', 'A_wc_liab']],
  ['A_tax', 'Income taxes paid (net of refunds)'],
  ['s', 'Net cash from operating activities (A)', 'A'],
  ['h', 'B. Cash flow from investing activities'],
  ['B_ppe_out', 'Purchase of property, plant and equipment and intangible assets'], ['B_ppe_in', 'Proceeds from sale of property, plant and equipment'],
  ['B_invest', 'Investments bought or sold (net)'], ['B_deposits', 'Deposits and loans given (net)'], ['B_income', 'Interest and dividends received'],
  ['B_other', 'Other investing activities (net)'],
  ['s', 'Net cash from investing activities (B)', 'B'],
  ['h', 'C. Cash flow from financing activities'],
  ['C_partners_in', 'Capital introduced by partners'], ['C_partners_out', 'Drawings and capital withdrawn by partners'],
  ['C_borrow_in', 'Proceeds from borrowings'], ['C_borrow_out', 'Repayment of borrowings'], ['C_lease_out', 'Repayment of finance lease obligations'],
  ['C_lease_in', 'Other finance lease movements'], ['C_interest', 'Interest and finance charges paid'], ['C_other', 'Other financing activities (net)'],
  ['s', 'Net cash from financing activities (C)', 'C']
];

// =====================================================================
// 1. Shared helpers
// =====================================================================

function booksFolder_() {
  return getOrCreateFolder_(getOrCreateFolder_(DriveApp.getRootFolder(), BACKUP_FOLDER_NAME), BOOKS_FOLDER);
}

/** The workbook whose id is kept in the property, or a new one in the Books folder. */
function booksSheet_(prop, name) {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty(prop);
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { Logger.log(name + ' not found, making a new one: ' + e.message); } }
  var ss = SpreadsheetApp.create(name);
  DriveApp.getFileById(ss.getId()).moveTo(booksFolder_());
  if (ss.setSpreadsheetTimeZone) ss.setSpreadsheetTimeZone('Asia/Kolkata');
  p.setProperty(prop, ss.getId());
  return ss;
}

/** Directors and the FC can open the workbook (as for the emergency workbook). */
function shareBooks_(ss) {
  var pack;
  try { pack = loadPack_(); } catch (e) { try { pack = rpc_('rb_fallback_pack', {}); } catch (x) { Logger.log('Not shared: ' + x.message); return; } }
  shareEmergency_(ss, pack);
}

/** Every page of one dataset: {cols, rows}. */
function readSet_(fn, args) {
  var cols = null, rows = [];
  for (var off = 0; ; off += PAGE) {
    var a = Object.assign({}, args, { p_offset: off, p_limit: PAGE });
    var page = rpc_(fn, a);
    cols = page.cols; rows = rows.concat(page.rows);
    if (page.rows.length < PAGE) break;
  }
  return { cols: cols, rows: rows };
}

/** A warning shows if someone types in a tab the next refresh replaces. Some cells can be left open. */
function readOnly_(sh, open) {
  if (!sh.protect) return;
  var type = SpreadsheetApp.ProtectionType ? SpreadsheetApp.ProtectionType.SHEET : 'SHEET';
  var have = sh.getProtections ? sh.getProtections(type) : [];
  var pr = have.length ? have[0] : sh.protect();
  pr.setDescription('Refreshed every night from the app. Do not type here.').setWarningOnly(true);
  if (open && pr.setUnprotectedRanges) pr.setUnprotectedRanges(open);
}

/** One tab with one or more sections (title band, yellow header row, ₹ and date formats, totals). */
function writeSectionsTab_(ss, name, index, sections, data, asAt, totals) {
  var sh = sheet_(ss, name, index);
  resetSheet_(sh);
  var width = Math.max.apply(null, sections.map(function (s) { return data[s[1]].cols.length; }));
  titleRow_(sh, 1, 'RUCHI BUDS · ' + name, 'As at ' + asAt, width);
  var row = 2, single = sections.length === 1;
  sections.forEach(function (s) {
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
      // Account codes stay as text, so the Ledger tab finds them.
      d.cols.forEach(function (c, j) { if (/code$/i.test(c)) sh.getRange(row, j + 1, d.rows.length, 1).setNumberFormat('@'); });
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
      var tot = (totals || []).filter(function (c) { return d.cols.indexOf(c) >= 0; });
      if (tot.length) {
        var line = d.cols.map(function () { return ''; });
        line[0] = 'Total';
        tot.forEach(function (c) {
          var j = d.cols.indexOf(c);
          line[j] = Math.round(vals.reduce(function (a, r) { return a + (Number(r[j]) || 0); }, 0) * 100) / 100;
        });
        sh.getRange(row + vals.length, 1, 1, d.cols.length).setValues([line]).setFontWeight('bold').setBackground(FB_CREAM)
          .setNumberFormat('#,##0.00;[Red]-#,##0.00');
        row++;
      }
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
  return sh;
}

/** Puts the named tabs first, in this order (only moves the ones out of place). */
function orderTabs_(ss, order) {
  order.forEach(function (n, i) {
    var sh = ss.getSheetByName(n);
    if (!sh || ss.getSheets()[i] === sh) return;
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(i + 1);
  });
}

function fyStart_(isoDay) {
  var y = Number(isoDay.slice(0, 4)), m = Number(isoDay.slice(5, 7));
  return (m >= 4 ? y : y - 1) + '-04-01';
}

function rupee_(p) { return p == null ? '' : Math.round(Number(p)) / 100; }

// =====================================================================
// 2. Ruchi Buds Books
// =====================================================================

function booksWorkbook() {
  var started = new Date(), tz = 'Asia/Kolkata', total = 0;
  try {
    var props = PropertiesService.getScriptProperties();
    var demo = props.getProperty('BOOKS_INCLUDE_DEMO') === 'yes';
    var today = Utilities.formatDate(started, tz, 'yyyy-MM-dd'), fy = fyStart_(today);
    var from = (Number(fy.slice(0, 4)) - 1) + fy.slice(4);   // last financial year and this one
    // Read everything first: if the database cannot be reached, last night's copy stays as it is.
    var data = {};
    BOOKS_TABS.forEach(function (t) {
      t.sections.forEach(function (s) {
        if (data[s[1]]) return;
        data[s[1]] = s[2] === 'b' ? readSet_('rb_books_rows', { p_name: s[1], p_from: from, p_to: today, p_demo: demo })
                                  : readSet_('rb_emergency_rows', { p_name: s[1] });
        total += data[s[1]].rows.length;
      });
    });
    var st = rpc_('rb_books_statements', { p_from: fy, p_to: today, p_demo: demo });
    var ss = booksSheet_('BOOKS_SHEET_ID', BOOKS_NAME);
    var asAt = Utilities.formatDate(started, tz, 'dd-MMM-yyyy HH:mm');
    booksGuide_(ss, asAt, from, fy, today, demo);
    // Start here, Ledger, Day book, Trial balance, the three statements, then the rest.
    BOOKS_TABS.forEach(function (t, i) {
      var sh = writeSectionsTab_(ss, t.name, 2 + i + (i >= 2 ? 3 : 0), t.sections, data, asAt, t.totals);
      readOnly_(sh);
    });
    ledgerTab_(ss, asAt, from, fy);   // after the Day book, Balances b/f and Lists tabs exist
    readOnly_(balanceSheetTab_(ss, st.fs, asAt, 4));
    readOnly_(profitLossTab_(ss, st.fs, asAt, 5));
    readOnly_(cashFlowTab_(ss, st.cf, asAt, 6));
    var first = ss.getSheetByName('Sheet1');
    if (first && ss.getSheets().length > 1) ss.deleteSheet(first);
    orderTabs_(ss, ['Start here', 'Ledger', 'Day book', 'Trial balance', 'Balance sheet', 'Profit and loss', 'Cash flow']
      .concat(BOOKS_TABS.slice(2).map(function (t) { return t.name; })));
    shareBooks_(ss);
    rpc_('rb_log_backup', { p_kind: 'sheets', p_status: 'ok', p_tables: BOOKS_TABS.length + 4, p_rows: total, p_detail: 'Google Sheet ' + BOOKS_NAME });
    Logger.log('Books done: ' + total + ' rows. ' + ss.getUrl());
    return ss.getUrl();
  } catch (e) {
    try { rpc_('rb_log_backup', { p_kind: 'sheets', p_status: 'failed', p_tables: 0, p_rows: total, p_detail: BOOKS_NAME + ': ' + e.message }); } catch (x) {}
    notify_('Ruchi Buds: Books workbook FAILED', 'The Books workbook was not refreshed:\n\n' + e.message +
            '\n\nLast good night\'s copy is still in Drive. Run booksWorkbook by hand once the problem is fixed.');
    throw e;
  }
}

function booksGuide_(ss, asAt, from, fy, today, demo) {
  var sh = sheet_(ss, 'Start here', 0);
  resetSheet_(sh);
  var lines = [
    ['Ruchi Buds Books'],
    [''],
    ['A copy of the books as at ' + asAt + ' (India time), refreshed every night at about 4 AM from the app. Accounting: Indian AS (ICAI), in full; statements in the Schedule III (Division I) layout, cash flow by AS 3 (indirect method). Amounts in ₹.'],
    ['The Day book and the registers cover ' + fmtDay_(from) + ' to ' + fmtDay_(today) + '. The statements cover this financial year, ' + fmtDay_(fy) + ' to ' + fmtDay_(today) + ', with last year alongside.'],
    [demo ? 'DEMO entries ARE included (the BOOKS_INCLUDE_DEMO setting is on). Switch it off at go-live.' : 'DEMO entries are left out.'],
    [''],
    ['Tabs'],
    ['Ledger: choose an account and the dates at the top. The lines, the balance brought forward and a running balance follow by themselves.'],
    ['Day book: every posted line of every voucher. Trial balance: year to date and this month, with debit and credit columns.'],
    ['Balance sheet · Profit and loss · Cash flow: the same figures as the app\'s Reports screen, with the accounts behind each line.'],
    ['Sales register (with credit notes) · Purchase register · Expense register · Cash and bank book (running balance per account).'],
    ['Debtors and Creditors with ageing · Stock · Loans and leases · Balances b/f (used by the Ledger) · Lists (the accounts for the Ledger).'],
    [''],
    ['Good to know'],
    ['These tabs are read-only: the next refresh replaces them. Only the account and dates on the Ledger tab are yours to change.'],
    ['To change anything in the books, use the app (Journals, Reverse and correct). When the app is down, use the fallback app or the "Type in" tabs of the Emergency workbook.'],
    ['Need a copy to keep or send? File -> Download -> Microsoft Excel. "Ruchi Buds Data copy" (same folder) has every table of the app.']
  ];
  titleRow_(sh, 1, 'RUCHI BUDS · Books', 'As at ' + asAt, 2);
  sh.getRange(2, 1, lines.length, 1).setValues(lines).setWrap(true).setVerticalAlignment('top');
  [0, 6, 13].forEach(function (i) { sh.getRange(2 + i, 1).setFontWeight('bold').setFontColor(FB_MAROON).setFontSize(12); });
  if (demo) sh.getRange(6, 1).setFontColor('#C62828').setFontWeight('bold');
  sh.getRange(2, 1).setFontSize(15);
  sh.setColumnWidth(1, 900); sh.setColumnWidth(2, 160);
  sh.setFrozenRows(1);
  readOnly_(sh);
  ss.setActiveSheet(sh);
  ss.moveActiveSheet(1);
}

function fmtDay_(iso) {
  var M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return iso.slice(8, 10) + '-' + M[Number(iso.slice(5, 7)) - 1] + '-' + iso.slice(0, 4);
}

/**
 * The Ledger tab: made once with formulas over the Day book; refreshes keep
 * the account and dates the person chose. Day book columns: A date, B voucher,
 * C type, D reference, E narration, G account code, J party, K debit, L credit.
 */
function ledgerTab_(ss, asAt, from, fy) {
  var sh = ss.getSheetByName('Ledger');
  var isNew = !sh;
  if (isNew) sh = ss.insertSheet('Ledger', 1);
  titleRow_(sh, 1, 'RUCHI BUDS · Ledger', 'As at ' + asAt, 10);
  // Where the Day book starts and the first account, for a new tab.
  sh.getRange(3, 6, 1, 2).setValues([['Day book starts', new Date(from + 'T00:00:00')]]);
  sh.getRange(3, 7).setNumberFormat('dd-mmm-yyyy');
  if (!isNew) return;
  var DB = "'Day book'!", rows = '$3:$';
  var cond = 'TO_TEXT(' + DB + 'G' + rows + 'G)=$D$3,' + DB + 'A' + rows + 'A>=$B$4,' + DB + 'A' + rows + 'A<=$B$5';
  var pl = 'IFERROR(VLOOKUP($D$3,Lists!$B:$E,4,FALSE),"")="PL"';
  var fyOf = 'DATE(YEAR($B$4)-(MONTH($B$4)<4),4,1)';
  var bf = '=IF($D$3="","",IF(AND(' + pl + ',' + fyOf + '>$G$3),0,IFERROR(VLOOKUP($D$3,\'Balances b/f\'!$A:$C,3,FALSE),0))' +
           '+SUMPRODUCT((TO_TEXT(' + DB + 'G' + rows + 'G)=$D$3)*(' + DB + 'A' + rows + 'A<$B$4)*(' + DB + 'A' + rows + 'A>=IF(' + pl + ',' + fyOf + ',DATE(1900,1,1)))' +
           '*(' + DB + 'K' + rows + 'K-' + DB + 'L' + rows + 'L)))';
  sh.getRange(3, 1, 4, 1).setValues([['Account'], ['From'], ['To'], ['Balance b/f ₹']]).setFontWeight('bold');
  sh.getRange(3, 3).setValue('Code');
  sh.getRange(3, 4).setFormula('=IFERROR(REGEXEXTRACT($B$3,"^\\d+"),"")');
  sh.getRange(4, 2).setValue(new Date(fy + 'T00:00:00'));
  sh.getRange(5, 2).setFormula('=TODAY()');
  sh.getRange(4, 2, 2, 1).setNumberFormat('dd-mmm-yyyy');
  sh.getRange(6, 2).setFormula(bf);
  sh.getRange(6, 3, 1, 6).setValues([['Debits ₹', '', 'Credits ₹', '', 'Closing ₹', '']]).setFontWeight('bold');
  sh.getRange(6, 4).setFormula('=IF($D$3="","",SUMPRODUCT((' + cond.replace(/,/g, ')*(') + ')*' + DB + 'K' + rows + 'K))');
  sh.getRange(6, 6).setFormula('=IF($D$3="","",SUMPRODUCT((' + cond.replace(/,/g, ')*(') + ')*' + DB + 'L' + rows + 'L))');
  sh.getRange(6, 8).setFormula('=IF($D$3="","",B6+D6-F6)');
  sh.getRange(6, 9).setFormula('=IF($D$3="","",IF(H6>=0,"Dr","Cr"))');
  sh.getRange(6, 2, 1, 7).setNumberFormat('#,##0.00;[Red]-#,##0.00');
  sh.getRange(3, 2).setBackground('#FFFFFF').setBorder(true, true, true, true, false, false, FB_MAROON, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(4, 2, 2, 1).setBackground('#FFFFFF').setBorder(true, true, true, true, false, false, FB_MAROON, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(8, 1, 1, 10).setValues([['Date', 'Voucher no.', 'Type', 'Reference', 'Narration', 'Customer or supplier', 'Debit ₹', 'Credit ₹', 'Balance ₹ (debit +)', 'Dr / Cr']])
    .setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold');
  sh.getRange(9, 1).setFormula('=IF($D$3="","Choose an account in B3 (click it, then pick from the list).",IFERROR(FILTER({' + DB + 'A' + rows + 'E,' +
    DB + 'J' + rows + 'J,' + DB + 'K' + rows + 'L},' + cond + '),"No entries for this account in these dates."))');
  sh.getRange(9, 9).setFormula('=IF($D$3="","",IFERROR(SCAN($B$6,FILTER(' + DB + 'K' + rows + 'K-' + DB + 'L' + rows + 'L,' + cond + '),LAMBDA(a,x,a+x)),""))');
  sh.getRange(9, 10).setFormula('=ARRAYFORMULA(IF(I9:I="","",IF(I9:I>=0,"Dr","Cr")))');
  sh.getRange('A9:A').setNumberFormat('dd-mmm-yyyy');
  sh.getRange('G9:I').setNumberFormat('#,##0.00;[Red]-#,##0.00');
  if (SpreadsheetApp.newDataValidation) {
    sh.getRange(3, 2).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInRange(ss.getSheetByName('Lists').getRange('A3:A'), true)
      .setAllowInvalid(false).setHelpText('Choose the account').build());
    sh.getRange(4, 2, 2, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build());
  }
  sh.setFrozenRows(8);
  sh.setColumnWidth(1, 110); sh.setColumnWidth(2, 260); sh.setColumnWidth(5, 320); sh.setColumnWidth(6, 200);
  readOnly_(sh, [sh.getRange(3, 2), sh.getRange(4, 2, 2, 1)]);
}

/** One statement tab: rows of [particulars, this period, previous, style]. */
function statementTab_(ss, name, index, heads, rows, asAt, note) {
  var sh = sheet_(ss, name, index);
  resetSheet_(sh);
  titleRow_(sh, 1, 'RUCHI BUDS · ' + name, 'As at ' + asAt, 4);
  sh.getRange(2, 1).setValue(note).setFontColor('#6b625a').setFontSize(9);
  sh.getRange(3, 1, 1, 4).setValues([heads]).setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold').setWrap(true);
  if (rows.length) {
    sh.getRange(4, 1, rows.length, 4).setValues(rows.map(function (r) { return [r[0], r[1], r[2], r[3] || '']; }));
    sh.getRange(4, 2, rows.length, 2).setNumberFormat('#,##0.00;[Red](#,##0.00)');
    rows.forEach(function (r, i) {
      if (r[4] === 'h') sh.getRange(4 + i, 1, 1, 4).setFontWeight('bold').setFontColor(FB_MAROON);
      else if (r[4] === 's') sh.getRange(4 + i, 1, 1, 4).setFontWeight('bold').setBackground(FB_CREAM);
      else if (r[4] === 'd') sh.getRange(4 + i, 1, 1, 4).setFontColor('#6b625a').setFontSize(9);
    });
  }
  sh.setFrozenRows(3);
  sh.setColumnWidth(1, 520); sh.setColumnWidth(2, 150); sh.setColumnWidth(3, 150); sh.setColumnWidth(4, 120);
  return sh;
}

function balanceSheetTab_(ss, F, asAt, index) {
  var lines = (F.lines || []).filter(function (l) { return l.statement === 'BS'; });
  var cur = F.bs.lines || {}, prev = F.bs_prev.lines || {}, rows = [];
  var SECT = [['I. EQUITY AND LIABILITIES', [['EQ', "(1) Partners' funds"], ['NCL', '(2) Non-current liabilities'], ['CL', '(3) Current liabilities']]],
              ['II. ASSETS', [['NCA', '(1) Non-current assets'], ['CA', '(2) Current assets']]]];
  SECT.forEach(function (top) {
    rows.push([top[0], '', '', '', 'h']);
    var tc = 0, tp = 0;
    top[1].forEach(function (sec) {
      rows.push([sec[1], '', '', '', 'h']);
      lines.filter(function (l) { return l.section === sec[0]; }).forEach(function (l) {
        var c = Number(cur[l.code] || 0), p = Number(prev[l.code] || 0);
        if (!c && !p) return;
        rows.push(['    ' + l.name, rupee_(c), rupee_(p), l.code, '']);
        tc += c; tp += p;
        acctRows_(F.bs.accounts, F.bs_prev.accounts, l.code).forEach(function (r) { rows.push(r); });
      });
    });
    rows.push(['TOTAL', rupee_(tc), rupee_(tp), '', 's']);
    rows.push(['', '', '', '', '']);
  });
  if (Number(F.bs_difference)) rows.push(['The balance sheet does not balance by ' + rupee_(F.bs_difference) + '. Please tell the FC.', '', '', '', 'h']);
  return statementTab_(ss, 'Balance sheet', index, ['Particulars', 'As at ' + fmtDay_(F.to) + ' ₹', 'As at ' + fmtDay_(F.bs_prev_date) + ' ₹', 'Line'],
    rows, asAt, firmLine_(F) + ' Balance sheet (Schedule III, Division I). Grey lines are the accounts behind each line.');
}

/** The accounts behind one statement line, for both periods. */
function acctRows_(cur, prev, line) {
  var m = {};
  (cur || []).forEach(function (a) { if (a.line === line) { var k = a.code || a.name; m[k] = m[k] || { name: a.name, code: a.code, c: 0, p: 0 }; m[k].c += Number(a.amount); } });
  (prev || []).forEach(function (a) { if (a.line === line) { var k = a.code || a.name; m[k] = m[k] || { name: a.name, code: a.code, c: 0, p: 0 }; m[k].p += Number(a.amount); } });
  return Object.keys(m).sort().map(function (k) {
    var x = m[k];
    return ['          ' + (x.code ? x.code + ' · ' : '') + x.name, rupee_(x.c), rupee_(x.p), '', 'd'];
  });
}

function firmLine_(F) {
  return (F.firm && F.firm.name ? F.firm.name : 'Ruchi Buds') + (F.firm && F.firm.legal_form ? ' · ' + F.firm.legal_form : '') +
         '. Indian AS (ICAI), in full. Amounts in ₹.' + (F.demo ? ' DEMO entries included.' : '');
}

function profitLossTab_(ss, F, asAt, index) {
  var c = F.pl, p = F.pl_prev, name = {};
  (F.lines || []).forEach(function (l) { name[l.code] = l.name; });
  var rows = [], line = function (label, k, style, code) { rows.push([label, rupee_(c[k]), rupee_(p[k]), code || '', style || '']); };
  var detail = function (k) { acctRows_(c.accounts, p.accounts, k).forEach(function (r) { rows.push(r); }); };
  line('I. ' + name.PL_REV, 'PL_REV', '', 'PL_REV'); detail('PL_REV');
  line('II. ' + name.PL_OI, 'PL_OI', '', 'PL_OI'); detail('PL_OI');
  line('III. Total income (I + II)', 'total_income', 's');
  rows.push(['IV. Expenses', '', '', '', 'h']);
  ['PL_COM', 'PL_SIT', 'PL_CHG', 'PL_EMP', 'PL_FIN', 'PL_DEP', 'PL_OTH'].forEach(function (k) {
    if (!Number(c[k]) && !Number(p[k])) return;
    line('    ' + name[k], k, '', k); detail(k);
  });
  line('    Total expenses', 'total_expenses', 's');
  line('V. Profit before exceptional and extraordinary items and tax (III - IV)', 'before_exceptional', 's');
  line('VI. ' + name.PL_EXC, 'PL_EXC', '', 'PL_EXC');
  line('VII. Profit before tax (V - VI)', 'before_tax', 's');
  line('VIII. ' + name.PL_TAX, 'PL_TAX', '', 'PL_TAX'); detail('PL_TAX');
  line('IX. Profit (loss) for the period (VII - VIII)', 'profit', 's');
  if ((F.partners || []).length) {
    rows.push(['', '', '', '', '']);
    rows.push(["Profit shared by the partners' ratio", '', '', '', 'h']);
    F.partners.forEach(function (x) { rows.push(['    ' + x.name + ' (' + x.weight + ')', rupee_(x.share), '', '', '']); });
  }
  return statementTab_(ss, 'Profit and loss', index, ['Particulars', fmtDay_(F.from) + ' to ' + fmtDay_(F.to) + ' ₹', fmtDay_(F.prev_from) + ' to ' + fmtDay_(F.prev_to) + ' ₹', 'Line'],
    rows, asAt, firmLine_(F) + ' Statement of profit and loss (Schedule III, Division I).');
}

function cashFlowTab_(ss, C, asAt, index) {
  var c = C.cur, p = C.prev, rows = [];
  var sum = function (o, keys) {
    if (typeof keys === 'string') keys = Object.keys(o).filter(function (k) { return k.indexOf(keys + '_') === 0; });
    return keys.reduce(function (a, k) { return a + (Number(o[k]) || 0); }, 0);
  };
  CF_ROWS.forEach(function (r) {
    if (r[0] === 'h') rows.push([r[1], '', '', '', 'h']);
    else if (r[0] === 't') rows.push([r[1], '', '', '', '']);
    else if (r[0] === 's') rows.push([r[1], rupee_(sum(c, r[2])), rupee_(sum(p, r[2])), '', 's']);
    else if (Number(c[r[0]]) || Number(p[r[0]]) || r[0] === 'A_pbt') rows.push(['    ' + r[1], rupee_(c[r[0]]), rupee_(p[r[0]]), '', '']);
  });
  rows.push(['', '', '', '', '']);
  rows.push(['Net increase / (decrease) in cash and cash equivalents (A + B + C)', rupee_(c.net_change), rupee_(p.net_change), '', 's']);
  rows.push(['Cash and cash equivalents at the beginning of the period', rupee_(c.opening_cash), rupee_(p.opening_cash), '', '']);
  rows.push(['Cash and cash equivalents at the end of the period', rupee_(c.closing_cash), rupee_(p.closing_cash), '', 's']);
  if (Number(c.difference)) rows.push(['Difference to check: ' + rupee_(c.difference) + '. Please tell the FC.', '', '', '', 'h']);
  if (Number(c.non_cash_investing)) rows.push(['Non-cash investing and financing (assets taken on finance lease): ' + rupee_(c.non_cash_investing), '', '', '', 'd']);
  rows.push(['', '', '', '', '']);
  rows.push(['Cash and cash equivalents at the end of the period', '', '', '', 'h']);
  (c.cash_accounts || []).forEach(function (a) { rows.push(['    ' + a.code + ' · ' + a.name, rupee_(a.amount), '', '', 'd']); });
  return statementTab_(ss, 'Cash flow', index, ['Particulars', fmtDay_(C.from) + ' to ' + fmtDay_(C.to) + ' ₹', fmtDay_(C.prev_from) + ' to ' + fmtDay_(C.prev_to) + ' ₹', ''],
    rows, asAt, 'Cash flow statement, AS 3, indirect method. Amounts in ₹.' + (C.demo ? ' DEMO entries included.' : ''));
}

// =====================================================================
// 3. Ruchi Buds Data copy: every table, like the Excel backup
// =====================================================================

// Columns holding an id, the table it points to, and that table's name column.
var DC_LINKS = {
  customer_id: ['customers', 'id', 'name'], supplier_id: ['suppliers', 'id', 'name'], item_id: ['items', 'id', 'name'],
  account_code: ['accounts', 'code', 'name'], journal_id: ['journals', 'id', 'journal_no'], department_id: ['departments', 'id', 'name'],
  sale_id: ['sales', 'id', 'invoice_no'], purchase_id: ['purchases', 'id', 'po_no'], loan_id: ['loans', 'id', 'loan_no'],
  money_account_id: ['money_accounts', 'id', 'name'], to_account_id: ['money_accounts', 'id', 'name'], from_account_id: ['money_accounts', 'id', 'name'],
  pack_type_id: ['pack_types', 'id', 'name'], batch_id: ['batches', 'id', 'batch_no'], lease_id: ['op_leases', 'id', 'lease_no'],
  expense_id: ['expenses', 'id', 'expense_no'], receipt_id: ['customer_receipts', 'id', 'receipt_no'], return_id: ['sales_returns', 'id', 'return_no'],
  partner_id: null, user_id: ['app_users', 'id', 'full_name'], owner: ['app_users', 'id', 'full_name'], auth_id: null
};

function dataCopyWorkbook() {
  var started = new Date(), tz = 'Asia/Kolkata', totalRows = 0, tables = [];
  try {
    tables = rpc_('rb_backup_tables', {});
    var all = {};
    tables.forEach(function (t) {
      var rows = [];
      for (var off = 0; ; off += PAGE) {
        var page = rpc_('rb_backup_rows', { p_table: t, p_offset: off, p_limit: PAGE });
        rows = rows.concat(page);
        if (page.length < PAGE) break;
      }
      all[t] = rows;
      totalRows += rows.length;
    });
    var names = dcNames_(all);
    var ss = booksSheet_('DATA_COPY_SHEET_ID', DATA_COPY_NAME);
    var asAt = Utilities.formatDate(started, tz, 'dd-MMM-yyyy HH:mm');
    var counts = [], cut = {};
    tables.slice().sort().forEach(function (t, i) {
      var rows = all[t];
      if (t === 'audit_log' && rows.length > AUDIT_KEEP_ROWS) { cut[t] = rows.length; rows = rows.slice(-AUDIT_KEEP_ROWS); }
      var grid = dcGrid_(t, rows, names);
      var sh = sheet_(ss, t, i + 1);
      resetSheet_(sh);
      if (!grid.head.length) { sh.getRange(1, 1).setValue('(no rows)'); }
      else {
        sh.getRange(1, 1, 1, grid.head.length).setValues([grid.head]).setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold');
        grid.text.forEach(function (j) { sh.getRange(2, j + 1, grid.rows.length, 1).setNumberFormat('@'); });
        for (var k = 0; k < grid.rows.length; k += 5000) {
          var part = grid.rows.slice(k, k + 5000);
          sh.getRange(k + 2, 1, part.length, grid.head.length).setValues(part);
        }
        grid.money.forEach(function (j) { sh.getRange(2, j + 1, grid.rows.length, 1).setNumberFormat('#,##0.00;[Red]-#,##0.00'); });
        grid.dates.forEach(function (j) { sh.getRange(2, j + 1, grid.rows.length, 1).setNumberFormat(grid.times[j] ? 'dd-mmm-yyyy hh:mm' : 'dd-mmm-yyyy'); });
        sh.setFrozenRows(1);
      }
      readOnly_(sh);
      counts.push([t, rows.length, cut[t] ? 'Newest ' + AUDIT_KEEP_ROWS + ' of ' + cut[t] + ' rows (all of them are in the nightly JSON backup)' : '']);
    });
    // Tabs of tables that no longer exist go.
    ss.getSheets().forEach(function (sh) {
      var n = sh.getName();
      if (n !== 'Read me' && tables.indexOf(n) < 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
    });
    var rm = sheet_(ss, 'Read me', 0);
    resetSheet_(rm);
    titleRow_(rm, 1, 'RUCHI BUDS · Data copy', 'As at ' + asAt, 3);
    var intro = [['Every table of the app, one tab each, copied at ' + asAt + ' (India time), refreshed every night at about 5 AM.', '', ''],
                 ['Like the Excel backup, but amounts are in rupees (columns ending ₹, not paise), and names stand next to ids (customer, supplier, item, account, journal, staff).', '', ''],
                 ['Read-only: the next copy replaces every tab. To restore the app, use the nightly JSON backup (Settings -> Restore a backup), not this copy.', '', ''],
                 ['', '', ''], ['Tab (table)', 'Rows', 'Note']];
    rm.getRange(2, 1, intro.length, 3).setValues(intro);
    rm.getRange(6, 1, 1, 3).setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold');
    if (counts.length) rm.getRange(7, 1, counts.length, 3).setValues(counts);
    rm.setColumnWidth(1, 260); rm.setColumnWidth(2, 90); rm.setColumnWidth(3, 520);
    readOnly_(rm);
    rpc_('rb_log_backup', { p_kind: 'sheets', p_status: 'ok', p_tables: tables.length, p_rows: totalRows, p_detail: 'Google Sheet ' + DATA_COPY_NAME });
    shareBooks_(ss);
    Logger.log('Data copy done: ' + tables.length + ' tables, ' + totalRows + ' rows. ' + ss.getUrl());
    return ss.getUrl();
  } catch (e) {
    try { rpc_('rb_log_backup', { p_kind: 'sheets', p_status: 'failed', p_tables: tables.length, p_rows: totalRows, p_detail: DATA_COPY_NAME + ': ' + e.message }); } catch (x) {}
    notify_('Ruchi Buds: Data copy FAILED', 'The Data copy was not refreshed:\n\n' + e.message +
            '\n\nLast good night\'s copy is still in Drive. Run dataCopyWorkbook by hand once the problem is fixed.');
    throw e;
  }
}

/** Lookups: table -> key -> name. */
function dcNames_(all) {
  var out = {};
  Object.keys(DC_LINKS).forEach(function (k) {
    var l = DC_LINKS[k]; if (!l || out[l[0]] || !all[l[0]]) return;
    var m = {};
    all[l[0]].forEach(function (r) { m[String(r[l[1]])] = l[0] === 'accounts' ? (r.local_name || r.name) : r[l[2]]; });
    out[l[0]] = m;
  });
  var users = {};
  (all.app_users || []).forEach(function (u) { users[String(u.id)] = u.short_name || u.full_name; });
  out._users = users;
  var cats = {};
  (all.user_categories || []).forEach(function (c) { cats[String(c.id)] = c.name; });
  out._ucat = cats;
  var ecats = {};
  (all.expense_categories || []).forEach(function (c) { ecats[String(c.id)] = c.name; });
  out._ecat = ecats;
  var packs = {}, pt = out.pack_types || {}, it = out.items || {};
  (all.product_packs || []).forEach(function (p) { packs[String(p.id)] = (it[String(p.item_id)] || '') + ', ' + (pt[String(p.pack_type_id)] || ''); });
  out._packs = packs;
  return out;
}

/** One table as a grid: paise -> ₹, a name column after each id, dates as dates. */
function dcGrid_(table, rows, names) {
  if (!rows.length) return { head: [], rows: [], money: [], dates: [], times: {}, text: [] };
  var keys = [];
  rows.forEach(function (r) { Object.keys(r).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); }); });
  var cols = [];
  keys.forEach(function (k) {
    if (/_paise$/.test(k)) { cols.push({ k: k, h: k.replace(/_paise$/, '') + ' ₹', money: true }); return; }
    cols.push({ k: k, h: k, text: k === 'code' || /_code$/.test(k) || k === 'phone' || /_phone$/.test(k) || k === 'pin_code' });
    var look = null;
    if (/_by$/.test(k) || k === 'user_id' || k === 'owner') look = names._users;
    else if (k === 'category_id') look = (table === 'app_users' || table === 'category_access') ? names._ucat : table === 'expenses' ? names._ecat : null;
    else if (k === 'pack_id') look = names._packs;
    else if (DC_LINKS[k] && names[DC_LINKS[k][0]] && DC_LINKS[k][0] !== table) look = names[DC_LINKS[k][0]];
    if (look) cols.push({ k: k, h: k.replace(/_id$|_code$/, '') + ' (name)', look: look });
  });
  var grid = { head: cols.map(function (c) { return c.h; }), rows: [], money: [], dates: [], times: {}, text: [] };
  cols.forEach(function (c, j) { if (c.money) grid.money.push(j); if (c.text) grid.text.push(j); });
  var isDate = {}, isTime = {};
  grid.rows = rows.map(function (r) {
    return cols.map(function (c, j) {
      var v = r[c.k];
      if (v === null || v === undefined) return '';
      if (c.look) return c.look[String(v)] || '';
      if (c.money) return typeof v === 'number' ? v / 100 : Number(v) / 100;
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { isDate[j] = true; return new Date(v + 'T00:00:00'); }
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) { var t = new Date(v); if (!isNaN(t)) { isDate[j] = true; isTime[j] = true; return t; } }
      if (typeof v === 'object') v = JSON.stringify(v);
      return cap_(v);
    });
  });
  grid.dates = Object.keys(isDate).map(Number);
  grid.times = isTime;
  return grid;
}
