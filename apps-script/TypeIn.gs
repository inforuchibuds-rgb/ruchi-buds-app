/**
 * =====================================================================
 * RUCHI BUDS APP · TypeIn.gs · Version 1.0 · 12-Dec-2026
 * The "Type in" tabs of the emergency workbook ("Ruchi Buds Emergency"):
 * when the app is down, a Director or the FC can type sales, receipts,
 * supplier payments, expenses, purchases, wastage, cash and bank moves and
 * journal notes straight into the Google Sheet (or into the Sunday Excel
 * copy, then paste the rows in). Drop-downs come from last night's copy,
 * amounts work themselves out, and a Check column says what is missing.
 *
 * Add only: typed rows become fallback entries, with FB numbers, through
 * exactly the same checks as the fallback app (rights of the person in
 * "Written by", prices, stock, credit limits). "Load into app" then posts
 * them once only, through the app's own rules, period locks and audit
 * trail. Nothing typed here can change or delete what is already in the
 * app; corrections are made in the app afterwards (Reverse and correct).
 *
 *   typeInTabs_(ss, pack): every night, refreshes the hidden "Type-in
 *     lists" tab and makes any missing "Type in" tab (they are never
 *     wiped).
 *   queueTypedRows(): every 15 minutes (and before each "Load into app"),
 *     turns new typed rows into fallback entries and writes the result in
 *     the Status column: "Queued as FB-…" or "Not queued: <reason>".
 * =====================================================================
 */

var TI_LISTS = 'Type-in lists';
var TI_MODES = ['Cash', 'UPI', 'Bank', 'Credit'];

// Each tab: its kind, its columns (A, B, ...) and which columns are what. 'calc' columns hold formulas.
var TYPEIN_TABS = [
  { name: 'Type in - Sales', kind: 'sale', group: ['date', 'ref', 'customer'],
    cols: [['date', 'Date'], ['ref', 'Bill ref (rows with the same ref are one bill)'], ['customer', 'Customer'], ['item', 'Item and pack'],
           ['qty', 'Qty (packs, or kg / litres loose)'], ['rate', 'Rate ₹ (blank = price list)'], ['amount', 'Amount ₹', 'calc'],
           ['mode', 'Paid by'], ['paid', 'Paid now ₹ (blank = all)'], ['reference', 'UPI or bank ref'], ['note', 'Note on the invoice'],
           ['by', 'Written by (app email)']] },
  { name: 'Type in - Receipts', kind: 'receipt',
    cols: [['date', 'Date'], ['customer', 'Customer who paid'], ['amount', 'Amount ₹'], ['mode', 'Paid by'], ['reference', 'Reference'],
           ['note', 'Note'], ['by', 'Written by (app email)']] },
  { name: 'Type in - Supplier payments', kind: 'payment',
    cols: [['date', 'Date'], ['supplier', 'Supplier paid'], ['amount', 'Amount ₹'], ['mode', 'Paid by'], ['reference', 'Reference'],
           ['note', 'Note'], ['by', 'Written by (app email)']] },
  { name: 'Type in - Expenses', kind: 'expense',
    cols: [['date', 'Date'], ['category', 'What for'], ['payee', 'Paid to'], ['bill_no', 'Bill no.'], ['description', 'Description'],
           ['amount', 'Amount ₹'], ['mode', 'Paid by'], ['reference', 'Reference'], ['by', 'Written by (app email)']] },
  { name: 'Type in - Purchases', kind: 'purchase', group: ['date', 'supplier', 'bill_no'],
    cols: [['date', 'Date'], ['supplier', 'Supplier'], ['bill_no', 'Supplier bill no. (or NO BILL)'], ['item', 'Item bought'], ['qty', 'Qty'],
           ['unit', 'Unit (blank = usual)'], ['rate', 'Rate ₹ per unit'], ['amount', 'Amount ₹', 'calc'], ['mode', 'Paid by'],
           ['note', 'Note (needed with NO BILL)'], ['by', 'Written by (app email)']] },
  { name: 'Type in - Wastage', kind: 'wastage',
    cols: [['date', 'Date'], ['what', 'Item lost'], ['qty', 'Qty (packs, or in the unit)'], ['unit', 'Unit (loose items; blank = usual)'],
           ['reason', 'Reason'], ['by', 'Written by (app email)']] },
  { name: 'Type in - Cash and bank moves', kind: 'transfer',
    cols: [['date', 'Date'], ['from', 'From'], ['to', 'To'], ['amount', 'Amount ₹'], ['reference', 'Reference'], ['note', 'Note'],
           ['by', 'Written by (app email)']] },
  { name: 'Type in - Journal notes', kind: 'journal_note',
    cols: [['date', 'Date'], ['text', 'What happened (for the FC to post)'], ['amount', 'Amount ₹ (if any)'], ['by', 'Written by (app email)']] }
];

// The lists tab: [header, first column letter] for each list. Each list is label, then its key and extras.
var TI_COLS = { customer: 'A', item: 'F', supplier: 'K', buy: 'N', what: 'R', category: 'V', money: 'Y', staff: 'AB' };

function colLetter_(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function colNo_(l) { return l.split('').reduce(function (a, c) { return a * 26 + c.charCodeAt(0) - 64; }, 0); }

function tiLabel_(kind, x) {
  if (kind === 'customer') return x.name + (x.code ? ' (' + x.code + ')' : '');
  if (kind === 'supplier' || kind === 'buy') return x.name + (x.code ? ' (' + x.code + ')' : '');
  return x.name;
}

/** The lists the drop-downs and formulas use, from last night's copy. */
function tiLists_(pack) {
  var L = {};
  L.customer = pack.customers.map(function (c) { return [tiLabel_('customer', c), c.id, c.kind, c.walk_in ? 'walk-in' : '']; });
  L.item = pack.products.map(function (p) { return [p.name, p.key, rupee_(p.retail_paise), rupee_(p.trader_paise || p.retail_paise)]; });
  L.supplier = pack.suppliers.map(function (s) { return [tiLabel_('supplier', s), s.id]; });
  L.buy = pack.buy_items.map(function (b) { return [tiLabel_('buy', b), b.id, b.unit]; });
  L.what = pack.products.map(function (p) { return [p.name, p.key, p.pack_id ? 'packs' : p.unit]; })
    .concat((pack.stock_items || []).filter(function (s) { return s.kind !== 'finished' || s.sells_by !== 'pack'; })
      .map(function (s) { return [s.name + ' (' + s.kind + ', loose)', 's' + s.id, s.base_unit]; }));
  L.category = pack.expense_categories.map(function (e) { return [e.name, e.id]; });
  L.money = pack.money.map(function (m) { return [m.name, m.id]; });
  L.staff = pack.users.map(function (u) { return [u.email, u.name]; });
  return L;
}

/** Every night: the lists tab, and any Type in tab not there yet (typed rows are never wiped). */
function typeInTabs_(ss, pack) {
  var L = tiLists_(pack);
  var sh = sheet_(ss, TI_LISTS, ss.getSheets().length);
  resetSheet_(sh);
  var heads = { customer: ['Customer', 'id', 'kind', 'walk-in'], item: ['Item and pack', 'key', 'Retail ₹', 'Trader ₹'], supplier: ['Supplier', 'id'],
                buy: ['Item bought', 'id', 'usual unit'], what: ['Item lost', 'key', 'unit'], category: ['What for', 'id'], money: ['Cash or bank', 'id'],
                staff: ['Staff email', 'name'] };
  sh.getRange(1, 1).setValue('Lists for the Type in tabs, from the app copy of ' + pack.as_of + '. Refreshed every night. Do not type here.');
  Object.keys(TI_COLS).forEach(function (k) {
    var c = colNo_(TI_COLS[k]), h = heads[k];
    sh.getRange(2, c, 1, h.length).setValues([h]).setFontWeight('bold').setBackground(FB_YELLOW);
    if (L[k].length) sh.getRange(3, c, L[k].length, h.length).setValues(L[k]);
  });
  readOnly_(sh);
  if (sh.hideSheet) sh.hideSheet();
  TYPEIN_TABS.forEach(function (t) { if (!ss.getSheetByName(t.name)) typeInTab_(ss, t); });
}

function tiCol_(t, key) { for (var i = 0; i < t.cols.length; i++) if (t.cols[i][0] === key) return i + 1; return 0; }
function tiRef_(t, key) { var l = colLetter_(tiCol_(t, key)); return l + '3:' + l; }
function tiList_(k, n) { var c = colNo_(TI_COLS[k]); return "'" + TI_LISTS + "'!$" + TI_COLS[k] + '$3:$' + colLetter_(c + (n || 1) - 1); }

function typeInTab_(ss, t) {
  var sh = ss.insertSheet(t.name, ss.getSheets().length);
  var heads = t.cols.map(function (c) { return c[1]; }).concat(['Check', 'Status (filled in by the script)']);
  var n = heads.length, chk = n - 1, rows = 500;
  titleRow_(sh, 1, 'RUCHI BUDS · ' + t.name.replace('Type in - ', '') + ' typed in while the app is down', 'Add new rows only', n);
  sh.getRange(2, 1, 1, n).setValues([heads]).setBackground(FB_YELLOW).setFontColor(FB_MAROON).setFontWeight('bold').setWrap(true);
  sh.getRange(3, 1, rows, 1).setNumberFormat('dd-mmm-yyyy');
  var dv = SpreadsheetApp.newDataValidation ? function (range, b) { sh.getRange(3, range, rows, 1).setDataValidation(b.build()); } : function () {};
  var list = function (k) { return SpreadsheetApp.newDataValidation().requireValueInRange(ss.getSheetByName(TI_LISTS).getRange(TI_COLS[k] + '3:' + TI_COLS[k]), true).setAllowInvalid(false); };
  if (SpreadsheetApp.newDataValidation) {
    dv(1, SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).setHelpText('The date it happened (not in the future)'));
    t.cols.forEach(function (c, i) {
      var k = c[0];
      if (k === 'customer') dv(i + 1, list('customer'));
      else if (k === 'supplier') dv(i + 1, list('supplier'));
      else if (k === 'item' && t.kind === 'sale') dv(i + 1, list('item'));
      else if (k === 'item' && t.kind === 'purchase') dv(i + 1, list('buy'));
      else if (k === 'what') dv(i + 1, list('what'));
      else if (k === 'category') dv(i + 1, list('category'));
      else if (k === 'from' || k === 'to') dv(i + 1, list('money'));
      else if (k === 'by') dv(i + 1, list('staff'));
      else if (k === 'mode') dv(i + 1, SpreadsheetApp.newDataValidation().requireValueInList(t.kind === 'sale' || t.kind === 'purchase' ? TI_MODES : TI_MODES.slice(0, 3), true).setAllowInvalid(false));
      else if (/^(qty|rate|paid|amount)$/.test(k) && c[2] !== 'calc') dv(i + 1, SpreadsheetApp.newDataValidation().requireNumberGreaterThanOrEqualTo(0).setAllowInvalid(false));
    });
  }
  // Worked-out columns.
  var A = function (k) { return tiRef_(t, k); };
  if (t.kind === 'sale') {
    var price = 'IF(' + A('rate') + '<>"",' + A('rate') + ',IF(IFERROR(VLOOKUP(' + A('customer') + ',' + tiList_('customer', 3) + ',3,FALSE),"")="trader",' +
      'IFERROR(VLOOKUP(' + A('item') + ',' + tiList_('item', 4) + ',4,FALSE),0),IFERROR(VLOOKUP(' + A('item') + ',' + tiList_('item', 4) + ',3,FALSE),0)))';
    sh.getRange(3, tiCol_(t, 'amount')).setFormula('=ARRAYFORMULA(IF((' + A('item') + '="")+(' + A('qty') + '=""),"",ROUND(' + A('qty') + '*' + price + ',2)))');
  } else if (t.kind === 'purchase') {
    sh.getRange(3, tiCol_(t, 'amount')).setFormula('=ARRAYFORMULA(IF((' + A('qty') + '="")+(' + A('rate') + '=""),"",ROUND(' + A('qty') + '*' + A('rate') + ',2)))');
  }
  sh.getRange(3, chk).setFormula('=ARRAYFORMULA(' + tiCheck_(t) + ')');
  t.cols.forEach(function (c, i) { if (/₹/.test(c[1])) sh.getRange(3, i + 1, rows, 1).setNumberFormat('#,##0.00'); });
  sh.getRange(3, 1, rows, n).setBorder(true, true, true, true, true, true, '#CCCCCC', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(3, chk, rows, 2).setBackground(FB_CREAM);
  sh.setFrozenRows(2);
  sh.autoResizeColumns(1, n);
  for (var c = 1; c <= n; c++) if (sh.getColumnWidth(c) > 260) sh.setColumnWidth(c, 260);
  // The worked-out columns warn before anyone types over them.
  if (sh.protect) {
    var ranges = [sh.getRange(3, chk, rows, 2)];
    var calc = tiCol_(t, 'amount');
    if (t.cols[calc - 1] && t.cols[calc - 1][2] === 'calc') ranges.push(sh.getRange(3, calc, rows, 1));
    ranges.forEach(function (r) { if (r.protect) r.protect().setDescription('Worked out for you').setWarningOnly(true); });
  }
  return sh;
}

/** The Check column: the first thing missing on each row, or OK. */
function tiCheck_(t) {
  var A = function (k) { return tiRef_(t, k); };
  var any = t.cols.filter(function (c) { return c[2] !== 'calc'; }).map(function (c) { return A(c[0]); }).join('&');
  var tests = [[A('date') + '=""', 'Date missing'], ['ISNUMBER(' + A('date') + ')*(' + A('date') + '>TODAY())', 'Date is in the future']];
  var inList = function (k, list, msg) { tests.push(['ISNA(MATCH(' + A(k) + ',' + tiList_(list) + ',0))', msg]); };
  if (tiCol_(t, 'customer')) inList('customer', 'customer', 'Choose the customer from the list');
  if (tiCol_(t, 'supplier')) inList('supplier', 'supplier', 'Choose the supplier from the list');
  if (t.kind === 'sale') { inList('item', 'item', 'Choose the item from the list'); tests.push([A('qty') + '<=0', 'Qty missing']); }
  if (t.kind === 'purchase') {
    inList('item', 'buy', 'Choose the item from the list'); tests.push([A('qty') + '<=0', 'Qty missing'], [A('rate') + '=""', 'Rate missing']);
    tests.push(['(' + A('bill_no') + '="")', 'Supplier bill no., or NO BILL']);
    tests.push(['(UPPER(' + A('bill_no') + ')="NO BILL")*(' + A('note') + '="")', 'With NO BILL, add a note']);
  }
  if (t.kind === 'expense') { inList('category', 'category', 'Choose what it was for'); tests.push([A('description') + '=""', 'Description missing']); }
  if (t.kind === 'wastage') { inList('what', 'what', 'Choose the item from the list'); tests.push([A('qty') + '<=0', 'Qty missing'], [A('reason') + '=""', 'Reason missing']); }
  if (t.kind === 'transfer') { inList('from', 'money', 'Choose From'); inList('to', 'money', 'Choose To'); tests.push([A('from') + '=' + A('to'), 'From and To must differ']); }
  if (t.kind === 'journal_note') tests.push([A('text') + '=""', 'Write what happened']);
  if (['receipt', 'payment', 'expense', 'transfer'].indexOf(t.kind) >= 0) tests.push([A('amount') + '<=0', 'Amount missing']);
  if (tiCol_(t, 'mode')) tests.push(['ISNA(MATCH(' + A('mode') + ',{"' + TI_MODES.join('","') + '"},0))', 'Choose how it was paid']);
  tests.push(['ISNA(MATCH(' + A('by') + ',' + tiList_('staff') + ',0))', 'Written by: choose the email']);
  var f = '"OK"';
  for (var i = tests.length - 1; i >= 0; i--) f = 'IF(' + tests[i][0] + ',"' + tests[i][1] + '",' + f + ')';
  return 'IF(' + any + '="","",' + f + ')';
}

// =====================================================================
// Typed rows -> fallback entries
// =====================================================================

/** Every 15 minutes, and before "Load into app": new typed rows become fallback entries. */
function queueTypedRows() {
  var ss, pack;
  try { ss = emergencySheet_(); pack = loadPack_(); } catch (e) { Logger.log('Type in: nothing to do yet: ' + e.message); return { queued: 0, failed: 0 }; }
  var res = { queued: 0, failed: 0, rows: 0 };
  TYPEIN_TABS.forEach(function (t) {
    var sh = ss.getSheetByName(t.name);
    if (!sh || sh.getLastRow() < 3) return;
    var n = t.cols.length, last = sh.getLastRow();
    var vals = sh.getRange(3, 1, last - 2, n + 2).getValues();
    var groups = [], byKey = {};
    vals.forEach(function (r, i) {
      var row = {}; t.cols.forEach(function (c, j) { row[c[0]] = r[j]; });
      var filled = t.cols.some(function (c, j) { return c[2] !== 'calc' && String(r[j]).trim() !== ''; });
      var status = String(r[n + 1] || '');
      if (!filled || /^Queued/.test(status)) return;
      row._row = i + 3;
      var key = t.group ? t.group.map(function (k) { return k === 'date' ? dayOf_(row.date) : String(row[k]).trim().toLowerCase(); }).join('|') : 'r' + row._row;
      if (!byKey[key]) { byKey[key] = []; groups.push(byKey[key]); }
      byKey[key].push(row);
    });
    groups.forEach(function (g) {
      var rowsTxt = g.map(function (r) { return r._row; }).join(',');
      var src = t.name + ' row' + (g.length > 1 ? 's ' : ' ') + rowsTxt + ' #' + hash_(JSON.stringify(g.map(function (r) {
        var x = Object.assign({}, r); delete x._row;
        t.cols.forEach(function (c) { if (c[2] === 'calc') delete x[c[0]]; });   // worked-out columns may change with the price list
        return x;
      }))).slice(0, 10);
      var out;
      try {
        var done = entries_().filter(function (e) { return String(e.message).indexOf(src) >= 0; })[0];
        if (done) out = 'Queued as ' + done.fb_no;
        else {
          var me = fbUser_(g[0].by);
          if (!me) throw new Error('"Written by" must be the email of an active app user.');
          var p = tiPayload_(t, g, pack);
          p.source = src;
          var r = fbSave_(me, p);
          out = 'Queued as ' + r.fb_no;
        }
        res.queued++;
      } catch (e) {
        out = 'Not queued: ' + String(e.message).replace(/^Error: /, '');
        res.failed++;
      }
      g.forEach(function (r) { sh.getRange(r._row, n + 2).setValue(out); });
      res.rows += g.length;
    });
  });
  if (res.rows) Logger.log('Type in: ' + res.queued + ' queued, ' + res.failed + ' not queued.');
  return res;
}

function dayOf_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) return Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd');
  var s = String(v || '').trim(), m = s.match(/^(\d{1,2})[-\/ ](\w{3}|\d{1,2})[-\/ ](\d{4})$/);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (m) {
    var mon = /^\d+$/.test(m[2]) ? Number(m[2]) : ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase()) + 1;
    if (mon > 0) return m[3] + '-' + ('0' + mon).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  return s;
}

function tiFind_(pack, list, label, what) {
  var L = tiLists_(pack)[list], s = String(label || '').trim();
  var hit = L.filter(function (x) { return x[0] === s; })[0];
  if (!hit) throw new Error('Choose ' + what + ' from the list ("' + s + '" is not in last night\'s copy).');
  return hit;
}

function tiMode_(v, credit) {
  var m = String(v || '').trim().toLowerCase();
  if (['cash', 'upi', 'bank'].concat(credit ? ['credit'] : []).indexOf(m) < 0) throw new Error('Choose how it was paid: Cash, UPI, Bank' + (credit ? ' or Credit.' : '.'));
  return m;
}

function blankOr_(v) { return v === '' || v == null ? '' : v; }

/** One group of typed rows as the fallback app's own entry. */
function tiPayload_(t, g, pack) {
  var r = g[0], date = dayOf_(r.date);
  switch (t.kind) {
    case 'sale':
      return { kind: 'sale', date: date, customer_id: tiFind_(pack, 'customer', r.customer, 'the customer')[1],
        lines: g.map(function (x) { return { key: tiFind_(pack, 'item', x.item, 'the item')[1], qty: x.qty, rate: blankOr_(x.rate) }; }),
        payment_mode: tiMode_(r.mode, true), paid: blankOr_(r.paid), reference: r.reference || null,
        note: [r.note, r.ref ? 'Bill ref ' + r.ref : ''].filter(String).join('. ') || null };
    case 'receipt':
      return { kind: 'receipt', date: date, customer_id: tiFind_(pack, 'customer', r.customer, 'the customer')[1], mode: tiMode_(r.mode),
        amount: r.amount, reference: r.reference || null, note: r.note || null };
    case 'payment':
      return { kind: 'payment', date: date, supplier_id: tiFind_(pack, 'supplier', r.supplier, 'the supplier')[1], mode: tiMode_(r.mode),
        amount: r.amount, reference: r.reference || null, note: r.note || null };
    case 'expense':
      return { kind: 'expense', date: date, category_id: tiFind_(pack, 'category', r.category, 'what it was for')[1], payee: r.payee || null,
        description: r.description, bill_no: r.bill_no || null, amount: r.amount, mode: tiMode_(r.mode), reference: r.reference || null };
    case 'purchase':
      var noBill = String(r.bill_no || '').trim().toUpperCase() === 'NO BILL';
      return { kind: 'purchase', date: date, supplier_id: tiFind_(pack, 'supplier', r.supplier, 'the supplier')[1], payment_mode: tiMode_(r.mode, true),
        no_bill: noBill, bill_no: noBill ? '' : String(r.bill_no || '').trim(), note: g.map(function (x) { return x.note; }).filter(String).join('. ') || null,
        lines: g.map(function (x) {
          var it = tiFind_(pack, 'buy', x.item, 'the item');
          return { item_id: it[1], qty: x.qty, unit: String(x.unit || '').trim() || it[2], rate: x.rate };
        }) };
    case 'wastage':
      var w = tiFind_(pack, 'what', r.what, 'the item');
      return { kind: 'wastage', date: date, what: w[1], qty: r.qty, unit: String(r.unit || '').trim() || (w[2] === 'packs' ? '' : w[2]), reason: r.reason };
    case 'transfer':
      return { kind: 'transfer', date: date, from_account_id: tiFind_(pack, 'money', r.from, 'From')[1], to_account_id: tiFind_(pack, 'money', r.to, 'To')[1],
        amount: r.amount, reference: r.reference || null, note: r.note || null };
    case 'journal_note':
      return { kind: 'journal_note', date: date, text: r.text, amount: blankOr_(r.amount) };
  }
  throw new Error('Unknown tab.');
}
