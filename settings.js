// =====================================================================
// RUCHI BUDS APP · settings.js · Version 1.6 · 03-Dec-2026 (1.6: Excel backup handles very long cells)
// 1.5: Backups shows the last emergency workbook and the last fallback load.
// Firm details, partners and profit share, entry rules, word mark,
// training mode and go-live, demo data, backups and the keep-awake check.
// Module 6 adds: expense approval limit and the CA's rates for doubtful debts.
// Module 9 adds: the last restore and restore drill, and the link to Restore a backup.
// Running line: a section filled by runningline.js (own choice and company messages).
// =====================================================================
(function () {
  'use strict';
  const RB = window.RB, $ = RB.$, $$ = RB.$$, esc = RB.esc;

  // Takes a full backup through the database and downloads it to this
  // device: a JSON file (for restore) or an Excel workbook. Also used by
  // the Restore screen before a restore.
  RB.backupDownload = async (excel, progress) => {
    const tables = await RB.rpc('rb_backup_tables');
    const out = {}; let rows = 0;
    for (const t of tables) {
      out[t] = [];
      for (let off = 0; ; off += 1000) {
        const page = await RB.rpc('rb_backup_rows', { p_table: t, p_offset: off, p_limit: 1000 });
        out[t].push(...page); rows += page.length;
        if (progress) progress(t, rows);
        if (page.length < 1000) break;
      }
    }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    if (excel) {
      // Excel holds at most 32,767 characters in one cell. Longer values
      // (e.g. a background picture) are replaced by a note and listed on the
      // "Read me" sheet; the file for restore keeps them in full.
      const MAX = 32000, cut = [], used = {};
      const sheetName = (t) => {
        let n = t.slice(0, 31), i = 2;
        while (used[n.toLowerCase()]) { const s = '~' + i++; n = t.slice(0, 31 - s.length) + s; }
        used[n.toLowerCase()] = true; return n;
      };
      sheetName('Read me');
      const sheets = tables.map((t) => {
        const name = sheetName(t);
        const flat = out[t].map((r, i) => Object.fromEntries(Object.entries(r).map(([k, v]) => {
          if (v !== null && typeof v === 'object') v = JSON.stringify(v);
          if (typeof v === 'string' && v.length > MAX) {
            cut.push([t, name, i + 2, k, v.length]);
            v = 'Too long for Excel (' + v.length.toLocaleString('en-IN') + ' characters). Full value is in the file for restore.';
          }
          return [k, v];
        })));
        return [name, XLSX.utils.json_to_sheet(flat.length ? flat : [{}])];
      });
      const readme = [['Ruchi Buds backup (Excel copy)'], ['Taken at', new Date().toLocaleString('en-IN')],
        ['One sheet per database table, one row per record. To restore, use the file for restore (.json), not this file.'], [''],
        cut.length ? ['Cells shortened because they were too long for Excel: ' + cut.length] : ['No cells were shortened.']];
      if (cut.length) { readme.push(['Table', 'Sheet', 'Excel row', 'Column', 'Characters']); readme.push(...cut); }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(readme), 'Read me');
      sheets.forEach(([name, ws]) => XLSX.utils.book_append_sheet(wb, ws, name));
      XLSX.writeFile(wb, 'ruchi-buds-backup-' + stamp + '.xlsx');
    } else {
      const blob = new Blob([JSON.stringify({ app: 'Ruchi Buds', taken_at: new Date().toISOString(), tables: out }, null, 1)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ruchi-buds-backup-' + stamp + '.json'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    return { tables, rows };
  };
  const TRADER_FIELDS = [['phone', 'Phone'], ['address', 'Address'], ['email', 'Email'], ['gstin', 'GSTIN'],
    ['contact_person', 'Contact person'], ['credit_limit', 'Credit limit'], ['credit_days', 'Credit days']];

  // Suggested rates for doubtful debts, shown only as a starting point (they
  // are saved only when someone presses Save): 0% up to 90 days past due,
  // 10% for 91 to 180, 50% for 181 to 365 and 100% over 365. Each band takes
  // the rate for the day it starts on.
  RB.ddSuggest = (bands) => {
    let lo = 0;
    return bands.map((b, i) => {
      const from = lo; lo = b.upto == null ? lo : Number(b.upto) + 1;
      return Object.assign({}, b, { pct: from > 365 ? 100 : from > 180 ? 50 : from > 90 ? 10 : 0 });
    });
  };
  // Who last saved the rates, or the reminder that they were never entered.
  RB.ddRatesLine = (setAt, setBy) => (setAt
    ? '<p class="hint">Rates last saved' + (setBy ? ' by ' + esc(setBy) : '') + ' on ' + RB.fmtDateTime(setAt) + '.</p>'
    : '<div class="msg error">Doubtful-debt % not entered yet. Until the rates are saved, treat them as test values. A blank rate counts as 0%.</div>');

  RB.screens.settings = async (body) => {
    const s = await RB.select('app_settings', '*', (q) => q.eq('id', 1).single());
    const edit = RB.has('settings.edit'), dis = edit ? '' : ' disabled';
    // The doubtful-debt rates: the FC or a Director only.
    const rates = edit && RB.has('power.doubtful_debt_rates'), rdis = rates ? '' : ' disabled';
    let setByName = '';
    if (s.doubtful_debt_rates_set_by) {
      try { setByName = (await RB.select('app_users', 'full_name', (q) => q.eq('id', s.doubtful_debt_rates_set_by).single())).full_name; } catch (e) { /* not allowed to see users */ }
    }
    const inp = (id, label, val, extra) => '<div class="field"><label for="st-' + id + '">' + label + '</label><input id="st-' + id + '" value="' + esc(val || '') + '"' + dis + (extra || '') + '></div>';

    body.innerHTML =
      (edit ? '' : '<div class="msg info">You can look at the settings. Only people with Settings → Edit can change them.</div>') +
      // ---- firm details
      '<section class="card"><h2>Firm details</h2><p class="muted">These appear on invoices.</p>' +
      '<div class="row">' + inp('firm_name', 'Firm name', s.firm_name) +
      '<div class="field"><label for="st-legal">Business type</label><select id="st-legal"' + dis + '>' +
      ['Partnership', 'LLP'].map((v) => '<option' + (s.legal_form === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
      '<div class="hint">Switch to LLP when the firm converts. Past entries stay as they are.</div></div></div>' +
      '<div class="row">' + inp('firm_reg_no', 'Firm Reg. no.', s.firm_reg_no) + inp('llpin', 'LLPIN (after LLP)', s.llpin) + inp('fssai_no', 'FSSAI no.', s.fssai_no) + '</div>' +
      '<div class="row">' + inp('gstin', 'GSTIN (if registered)', s.gstin) +
      '<div class="field"><label for="st-gstfrom">GST registered from</label><input id="st-gstfrom" type="date" value="' + esc(s.gst_registered_from || '') + '"' + dis + '>' +
      '<div class="hint">The effective date on the GST certificate. Purchase bills dated from this day claim GST back; earlier bills add GST to the cost of stock. Sales dated from this day can be Tax Invoices with GST; before it, invoices carry no GST.</div></div>' +
      inp('state_code', 'State code', s.state_code) + '</div>' +
      '<div class="field"><label for="st-address">Registered address</label><textarea id="st-address"' + dis + '>' + esc(s.address || '') + '</textarea></div>' +
      '<div class="row">' + inp('phone', 'Phone', s.phone) + inp('email', 'Email', s.email) + '</div>' +
      '<div class="row"><div class="field"><label>Entity code</label><input value="' + esc(s.entity_code) + '" disabled><div class="hint">Group code from the Master COA.</div></div>' +
      '<div class="field"><label>Currency</label><input value="' + esc(s.currency) + '" disabled></div>' +
      '<div class="field"><label>Financial year</label><input value="April to March" disabled></div></div></section>' +
      // ---- partners
      '<section class="card"><h2>Partners and profit share</h2><p class="muted">Profit and loss is shared in this ratio. Use whole numbers: 1, 1, 1 means one third each.</p>' +
      '<div id="st-partners"></div>' + (edit ? '<button type="button" id="st-addp">+ Add partner</button>' : '') +
      '<p id="st-ratio" class="muted" style="margin-top:.5rem"></p></section>' +
      // ---- rules
      '<section class="card"><h2>Entry rules</h2>' +
      '<h3>Trader customers: required fields</h3><p class="muted">Name is always required. Tick the other fields staff must fill for a trader.</p><div class="row">' +
      TRADER_FIELDS.map(([k, t]) => '<label class="check"><input type="checkbox" data-trader="' + k + '"' + ((s.trader_required_fields || []).includes(k) ? ' checked' : '') + dis + '> ' + t + '</label>').join('') +
      '</div><div class="row">' +
      '<div class="field"><label for="st-dplimit">Direct purchases above this need approval (₹)</label><input id="st-dplimit" type="number" min="0" step="1" value="' +
      (s.direct_purchase_approval_limit_paise == null ? '' : s.direct_purchase_approval_limit_paise / 100) + '"' + dis + '><div class="hint">Only the Accountant, FC or a Director can approve them. Blank means no approval is needed.</div></div>' +
      '<div class="field"><label for="st-flimit">Lock an account after this many wrong passwords</label><input id="st-flimit" type="number" min="3" max="20" value="' + s.failed_login_limit + '"' + dis + '></div>' +
      (!('idle_signout_minutes' in s) ? '' : '<div class="field"><label for="st-idle">Sign out automatically after this many minutes without use</label><input id="st-idle" type="number" min="0" max="480" value="' +
        s.idle_signout_minutes + '"' + dis + '><div class="hint">0 means never. The screen also hides itself after 3 minutes without use.</div></div>') +
      '</div></section>' +
      // ---- sales and invoices (once 05_sales_invoices.sql has run)
      (!('sale_prices_include_gst' in s) ? '' : '<section class="card"><h2>Sales and invoices</h2>' +
      '<label class="check"><input type="checkbox" id="st-incl"' + (s.sale_prices_include_gst !== false ? ' checked' : '') + dis + '> Prices in Masters include GST</label>' +
      '<div class="hint">Only matters once the firm is GST registered. Ticked: a ₹100 pouch costs the customer ₹100 and the GST is worked out of it. Not ticked: GST is added on top.</div>' +
      '<div class="field"><label for="st-footer">Line at the bottom of every invoice</label><textarea id="st-footer"' + dis + ' placeholder="e.g. Thank you! Goods once sold are taken back only if the seal is unbroken.">' + esc(s.invoice_footer || '') + '</textarea></div>' +
      '<div class="row"><div class="field" style="flex:0 1 260px"><label for="st-linkdays">Statement links work for (days)</label><input id="st-linkdays" type="number" min="1" max="365" value="' + esc(s.statement_link_days || 30) + '"' + dis + '>' +
      '<div class="hint">A customer can open a shared statement link without a password until it runs out. It can be switched off at any time.</div></div></div></section>') +
      // ---- expenses and month-end (once 06_cash_bank.sql has run)
      (!('doubtful_debt_bands' in s) ? '' : '<section class="card"><h2>Expenses and month-end</h2>' +
      '<div class="row"><div class="field" style="flex:0 1 320px"><label for="st-exlimit">Expenses above this need approval (₹)</label><input id="st-exlimit" type="number" min="0" step="1" value="' +
      (s.expense_approval_limit_paise == null ? '' : s.expense_approval_limit_paise / 100) + '"' + dis + '><div class="hint">Approved by the Accountant, the FC or a Director. Blank means no approval is needed.</div></div></div>' +
      '<h3>Provision for doubtful debts: the CA\'s rates</h3>' +
      (s.doubtful_debt_rates_example ? '<div class="msg error">These rates are only an example. Enter the rates the CA gives you and press Save settings.</div>' : '') +
      ('doubtful_debt_rates_set_at' in s ? RB.ddRatesLine(s.doubtful_debt_rates_set_at, setByName) : '') +
      '<p class="muted">At each month-end, customer balances are grouped by how many days they are past the due date. Each group gets the CA\'s percentage. The last band is "and over". ' +
      'The rates can be changed here at any time, and they are checked again before each month-end provision is posted. A blank rate counts as 0%.' +
      (s.training_mode ? ' <b>Rates saved before go-live are treated as test values: going live puts every band back to 0%.</b>' : '') + '</p>' +
      (edit && !rates ? '<div class="msg info">Only the FC or a Director can change these rates.</div>' : '') +
      '<div id="st-bands"></div>' + (rates ? '<div class="actions" style="margin-top:.25rem"><button type="button" id="st-addband">+ Add a band</button>' +
        '<button type="button" id="st-suggest" title="0% up to 90 days, 10% for 91 to 180, 50% for 181 to 365, 100% over 365. Nothing is saved until you press Save settings.">Fill suggested rates</button></div>' : '') +
      '<div class="row" style="margin-top:.5rem"><div class="field" style="flex:0 1 320px"><label for="st-otherpct">Balances not on an invoice (%)</label><input id="st-otherpct" type="number" min="0" max="100" step="0.01" placeholder="0" value="' + esc(s.doubtful_debt_other_pct) + '"' + rdis + '>' +
      '<div class="hint">Opening balances and journal entries, which have no due date.</div></div>' +
      '<div class="field"><label for="st-ratesnote">Where the rates come from</label><input id="st-ratesnote" value="' + esc(s.doubtful_debt_rates_note || '') + '"' + rdis + ' placeholder="e.g. CA letter of 5-Dec-2026"></div></div>' +
      (rates && 'doubtful_debt_rates_set_at' in s && !s.doubtful_debt_rates_set_at ? '<label class="check"><input type="checkbox" id="st-ddok"> These are the real rates, even if unchanged (stops the reminder)</label>' : '') + '</section>') +
      // ---- word mark
      '<section class="card"><h2>Word mark</h2><p class="muted">Shown on the login screen, the banner and invoices. Replace it here when the designer sends the final file. A PNG or SVG with a see-through background, under 300 KB, works best.</p>' +
      '<div style="background:var(--ruchi-red);padding:1rem;border-radius:8px;display:inline-block"><img id="st-wm" src="' + esc(s.wordmark_url || 'assets/wordmark.png') + '" alt="Word mark" style="height:70px"></div>' +
      (edit ? '<div class="actions"><label class="btn" for="st-wmfile" style="margin:0">Choose image…</label><input id="st-wmfile" type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" class="hidden">' +
        '<button type="button" id="st-wmreset">Use the standard word mark</button></div>' : '') + '</section>' +
      (edit ? '<div class="actions" style="position:sticky;bottom:0;background:var(--bg);padding:.5rem 0;z-index:5"><button class="primary" id="st-save">Save settings</button><span id="st-saved" class="muted"></span></div>' : '') +
      // ---- running line: own choice and company messages (runningline.js)
      '<section class="card" id="st-ticker"></section>' +
      // ---- training and go-live
      '<section class="card" id="st-golive"></section>' +
      // ---- demo
      '<section class="card" id="st-demo"></section>' +
      // ---- backups
      '<section class="card" id="st-backup"></section>' +
      // ---- background: company and own (background.js, sql/13)
      '<section class="card" id="st-bg"></section>';

    // partners editor
    // Each partner keeps their number (id), so their capital and current accounts stay linked when names change.
    let partners = (s.partners || []).map((p) => ({ id: p.id, name: p.name, weight: p.weight }));
    let wordmark = s.wordmark_url;
    const drawPartners = () => {
      $('#st-partners', body).innerHTML = partners.map((p, i) =>
        '<div class="row" style="align-items:flex-end"><div class="field" style="flex:3 1 200px"><label>Partner ' + (i + 1) + '</label><input data-pn="' + i + '" value="' + esc(p.name) + '"' + dis + '></div>' +
        '<div class="field" style="flex:1 1 90px"><label>Share</label><input data-pw="' + i + '" type="number" min="1" step="1" value="' + esc(p.weight) + '"' + dis + '></div>' +
        (edit && partners.length > 1 ? '<div class="field" style="flex:0 0 auto"><button type="button" data-pr="' + i + '" aria-label="Remove">✕</button></div>' : '') + '</div>').join('');
      const total = partners.reduce((a, p) => a + (Number(p.weight) || 0), 0);
      $('#st-ratio', body).textContent = 'Ratio ' + partners.map((p) => p.weight).join(' : ') + ' → ' +
        partners.map((p) => (p.name || '?') + ' ' + (total ? (100 * p.weight / total).toFixed(2) : 0) + '%').join(', ');
      $$('[data-pn]', body).forEach((el) => el.addEventListener('input', () => { partners[el.dataset.pn].name = el.value; drawPartnersRatio(); }));
      $$('[data-pw]', body).forEach((el) => el.addEventListener('input', () => { partners[el.dataset.pw].weight = Number(el.value); drawPartnersRatio(); }));
      $$('[data-pr]', body).forEach((el) => el.addEventListener('click', () => { partners.splice(Number(el.dataset.pr), 1); drawPartners(); }));
    };
    const drawPartnersRatio = () => {
      const total = partners.reduce((a, p) => a + (Number(p.weight) || 0), 0);
      $('#st-ratio', body).textContent = 'Ratio ' + partners.map((p) => p.weight).join(' : ') + ' → ' +
        partners.map((p) => (p.name || '?') + ' ' + (total ? (100 * p.weight / total).toFixed(2) : 0) + '%').join(', ');
    };
    drawPartners();

    // age bands for doubtful debts (module 6): days past due "up to", and the rate
    let bands = (s.doubtful_debt_bands || []).map((b) => ({ upto: b.upto, pct: b.pct }));
    const drawBands = () => {
      const el = $('#st-bands', body); if (!el) return;
      let lo = 0;
      el.innerHTML = '<div class="grid-wrap"><table class="ticks lines" style="min-width:0"><thead><tr><th>Days past the due date</th><th>Up to (days)</th><th>Rate %</th><th></th></tr></thead><tbody>' +
        bands.map((b, i) => {
          const last = i === bands.length - 1;
          const label = last ? (lo === 0 ? 'Any' : 'Over ' + (lo - 1)) : (Number(b.upto) === 0 && i === 0 ? 'Not yet due' : lo + ' to ' + b.upto);
          if (!last) lo = Number(b.upto) + 1;
          return '<tr><td>' + esc(label) + '</td><td>' + (last ? 'and over' : '<input data-bu="' + i + '" type="number" min="0" step="1" value="' + esc(b.upto) + '"' + rdis + ' style="max-width:110px">') + '</td>' +
            '<td><input data-bp="' + i + '" type="number" min="0" max="100" step="0.01" placeholder="0" value="' + esc(b.pct) + '"' + rdis + ' style="max-width:110px"></td>' +
            '<td>' + (rates && bands.length > 2 ? '<button type="button" data-br="' + i + '" aria-label="Remove">✕</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>';
      $$('[data-bu]', el).forEach((x) => x.addEventListener('change', () => { bands[x.dataset.bu].upto = x.value === '' ? null : Number(x.value); drawBands(); }));
      $$('[data-bp]', el).forEach((x) => x.addEventListener('input', () => { bands[x.dataset.bp].pct = x.value; }));
      $$('[data-br]', el).forEach((x) => x.addEventListener('click', () => { bands.splice(Number(x.dataset.br), 1); bands[bands.length - 1].upto = null; drawBands(); }));
    };
    drawBands();
    const addBand = $('#st-addband', body);
    if (addBand) addBand.addEventListener('click', () => {
      const prev = bands.length > 1 ? Number(bands[bands.length - 2].upto) : 0;
      bands.splice(bands.length - 1, 0, { upto: prev + 30, pct: 0 }); drawBands();
    });
    const suggest = $('#st-suggest', body);
    if (suggest) suggest.addEventListener('click', () => { bands = RB.ddSuggest(bands); drawBands(); RB.toast('Suggested rates filled in. Press Save settings to keep them'); });

    if (edit) {
      $('#st-addp', body).addEventListener('click', () => { partners.push({ name: 'Partner ' + (partners.length + 1), weight: 1 }); drawPartners(); });
      $('#st-wmfile', body).addEventListener('change', (e) => {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > 300 * 1024) { RB.toast('That image is over 300 KB. Please use a smaller file.', true); return; }
        const r = new FileReader();
        r.onload = () => { wordmark = r.result; $('#st-wm', body).src = wordmark; RB.toast('Press Save settings to keep the new word mark'); };
        r.readAsDataURL(f);
      });
      $('#st-wmreset', body).addEventListener('click', () => { wordmark = ''; $('#st-wm', body).src = 'assets/wordmark.png'; RB.toast('Press Save settings to keep this'); });
      $('#st-save', body).addEventListener('click', async () => {
        const v = (id) => $('#st-' + id, body).value;
        const limit = v('dplimit');
        try {
          if (partners.some((p) => !p.name || !(p.weight > 0))) throw new Error('Each partner needs a name and a share above zero.');
          if (v('gstin').trim() && !v('gstfrom')) throw new Error('Enter the date the GST registration starts (the effective date on the GST certificate).');
          await RB.rpc('rb_save_settings', { p: {
            firm_name: v('firm_name'), legal_form: v('legal'), firm_reg_no: v('firm_reg_no'), llpin: v('llpin'),
            fssai_no: v('fssai_no'), gstin: v('gstin'), state_code: v('state_code'), address: v('address'),
            phone: v('phone'), email: v('email'), partners,
            trader_required_fields: $$('[data-trader]', body).filter((c) => c.checked).map((c) => c.dataset.trader),
            direct_purchase_approval_limit_paise: limit === '' ? null : Math.round(Number(limit) * 100),
            failed_login_limit: Number(v('flimit')), wordmark_url: wordmark || '',
            ...($('#st-idle', body) ? { idle_signout_minutes: Number(v('idle')) } : {}),
          } });
          if (v('gstin').trim() || s.gst_registered_from) await RB.rpc('rb_set_gst_registration', { p_gstin: v('gstin'), p_from: v('gstfrom') || null });
          if ($('#st-incl', body)) await RB.rpc('rb_save_sales_settings', { p: { sale_prices_include_gst: $('#st-incl', body).checked, invoice_footer: v('footer'),
            statement_link_days: Number(v('linkdays')) || 30 } });
          if ($('#st-exlimit', body)) {
            const ex = v('exlimit');
            // Saving changed rates marks them as entered, so the reminder stops. To keep them as they
            // are (even all 0%), use "Use these rates" on the month-end screen.
            const changed = rates && (JSON.stringify(bands.map((b) => [b.upto == null ? null : Number(b.upto), Number(b.pct) || 0])) !==
              JSON.stringify((s.doubtful_debt_bands || []).map((b) => [b.upto == null ? null : Number(b.upto), Number(b.pct) || 0])) ||
              Number(v('otherpct') || 0) !== Number(s.doubtful_debt_other_pct || 0) || !!($('#st-ddok', body) || {}).checked);
            const noteChanged = rates && v('ratesnote') !== (s.doubtful_debt_rates_note || '');
            await RB.rpc('rb_save_cashbank_settings', { p: Object.assign({ expense_approval_limit_paise: ex === '' ? null : Math.round(Number(ex) * 100) },
              noteChanged || changed ? { doubtful_debt_rates_note: v('ratesnote') } : {},
              changed ? { doubtful_debt_bands: bands.map((b, i) => ({ upto: i === bands.length - 1 ? null : b.upto, pct: Number(b.pct) || 0 })), doubtful_debt_other_pct: Number(v('otherpct') || 0) } : {}) });
            if (changed) {
              s.doubtful_debt_bands = bands.map((b, i) => ({ upto: i === bands.length - 1 ? null : b.upto, pct: Number(b.pct) || 0 }));
              s.doubtful_debt_other_pct = Number(v('otherpct') || 0); s.doubtful_debt_rates_set_at = new Date().toISOString();
              const ok = $('#st-ddok', body); if (ok) { ok.checked = false; ok.closest('label').hidden = true; }
              if (RB.loadTicker) RB.loadTicker(true);
            }
            if (noteChanged) s.doubtful_debt_rates_note = v('ratesnote');
          }
                    RB.cache.settings = Object.assign(RB.cache.settings || {}, { wordmark_url: wordmark || null, firm_name: v('firm_name') });
          const img = $('.banner .wordmark'); if (img) img.src = wordmark || 'assets/wordmark.png';
          $('#st-saved', body).textContent = 'Saved ' + RB.fmtDateTime(new Date());
          if ($('#st-idle', body)) { RB.cache.idleMinutes = Number(v('idle')); RB.idleSignout(); }
          RB.toast('Settings saved');
        } catch (e) { RB.toast(e.message, true); }
      });
    }

    if (RB.runningLineSection) RB.runningLineSection($('#st-ticker', body));
    drawGoLive($('#st-golive', body), s);
    drawDemo($('#st-demo', body));
    drawBackup($('#st-backup', body));
    if (RB.bgSettingsCard) RB.bgSettingsCard($('#st-bg', body));
  };

  // ---------- training mode and go-live ----------
  function drawGoLive(el, s) {
    el.innerHTML = '<h2>Training mode and go-live</h2>' + (s.training_mode
      ? '<p>The app is in <b>training mode</b>. Staff can practise freely. At go-live, all DEMO and training entries are deleted, ' +
        'training mode switches off, and real entries start from the opening balances.</p>' +
        (RB.has('power.go_live')
          ? '<div class="row" style="align-items:flex-end"><div class="field"><label for="gl-date">Go-live date</label><input type="date" id="gl-date" value="' + RB.today() + '"></div>' +
            '<div class="field"><button class="danger" id="gl-go">Go live…</button></div></div>'
          : '<p class="muted">Only a Director or the FC can go live.</p>')
      : '<p class="msg ok">Live since <b>' + RB.fmtDate(s.go_live_date) + '</b>.</p>');
    const b = $('#gl-go', el);
    if (b) b.addEventListener('click', async () => {
      const d = $('#gl-date', el).value;
      if (!d) return RB.toast('Choose the go-live date first.', true);
      // Go live cannot be undone, so ask for a good backup from the last 24 hours first.
      let good = null;
      try {
        const rows = await RB.select('backup_log', 'at,status', (q) => q.in('kind', ['nightly', 'manual']).eq('status', 'ok').order('at', { ascending: false }).limit(1));
        good = rows[0] || null;
      } catch (e) { /* checked below */ }
      if (!good || Date.now() - new Date(good.at).getTime() > 24 * 3600 * 1000) {
        const bk = $('#st-backup'); if (bk) bk.scrollIntoView({ behavior: 'smooth' });
        return RB.toast('Take a backup first: press "Backup now (file for restore)" below, then press Go live again. Go live cannot be undone.', true);
      }
      const word = await RB.confirmTyped('Go live on ' + RB.fmtDate(d) + '?',
        'This <b>permanently deletes</b> every DEMO and training entry and switches training mode off. It cannot be undone. Months from the go-live month on are unlocked, and from now on nothing can be dated before the go-live date. Enter the opening balances on the go-live date.', 'GO LIVE');
      if (!word) return;
      try { await RB.rpc('rb_go_live', { p_go_live: d, p_confirm: word }); RB.toast('The app is live'); RB.cache = {}; location.reload(); }
      catch (e) { RB.toast(e.message, true); }
    });
  }

  // ---------- demo data ----------
  async function drawDemo(el) {
    let n = 0;
    try { n = (await RB.select('app_users', 'id', (q) => q.eq('is_demo', true))).length; } catch (e) { /* no users.view */ }
    el.innerHTML = '<h2>Demo data</h2><p>Every example record is tagged ' + RB.badge('demo', 'DEMO') + '. Right now there ' +
      (n === 1 ? 'is 1 DEMO user' : 'are ' + n + ' DEMO users') + ' (later modules add DEMO purchases, batches and invoices).</p>' +
      (RB.has('power.remove_demo') ? '<button class="danger" id="dm-go">Remove demo data…</button>' : '<p class="muted">Only a Director or the FC can remove demo data.</p>');
    const b = $('#dm-go', el);
    if (b) b.addEventListener('click', async () => {
      const word = await RB.confirmTyped('Remove all demo data?', 'Every record tagged DEMO, in every module, is deleted. Real records are not touched.', 'REMOVE DEMO');
      if (!word) return;
      try {
        const res = await RB.rpc('rb_remove_demo_data', { p_confirm: word });
        const total = Object.values(res || {}).reduce((a, b2) => a + Number(b2), 0);
        RB.toast(total + ' DEMO records removed'); drawDemo(el);
      } catch (e) { RB.toast(e.message, true); }
    });
  }

  // ---------- backups ----------
  async function drawBackup(el) {
    let log = [];
    try { log = await RB.select('backup_log', '*', (q) => q.order('at', { ascending: false }).limit(200)); } catch (e) { /* ignore */ }
    const last = (k) => log.find((r) => r.kind === k);
    const nightly = last('nightly'), ping = last('ping'), manual = last('manual'), restore = last('restore'), drill = last('drill');
    const ageDays = (r) => r ? (Date.now() - new Date(r.at)) / 86400000 : Infinity;
    const line = (title, r, warnDays) => '<tr><th style="text-align:left">' + title + '</th><td style="text-align:left">' +
      (r ? (r.status === 'ok' && ageDays(r) <= warnDays ? RB.badge('active', 'OK') : RB.badge('locked', r.status === 'ok' ? 'Late' : 'Failed')) + ' ' +
        RB.fmtDateTime(r.at) + (r.rows != null ? ' · ' + r.tables + ' tables, ' + r.rows + ' rows' : '') + (r.status !== 'ok' ? ' · ' + esc(r.detail || '') : '')
        : RB.badge('locked', 'Never') + ' <span class="muted">Not set up yet</span>') + '</td></tr>';
    el.innerHTML = '<h2>Backups and keep-awake</h2>' +
      '<p class="muted">A Google Apps Script copies every table to Google Drive each night (last 30 days kept) and pings the database each morning so the free Supabase project never goes to sleep.</p>' +
      '<div class="grid-wrap"><table class="ticks" style="min-width:0"><tbody>' +
      line('Last nightly backup', nightly, 1.5) + line('Last keep-awake ping', ping, 1.5) + line('Last manual backup', manual, 9999) +
      line('Last restore drill', drill, 9999) + line('Last emergency workbook', last('emergency'), 1.5) +
      (last('fallback') ? '<tr><th style="text-align:left">Last fallback load</th><td style="text-align:left">' + RB.fmtDateTime(last('fallback').at) + ' · ' + esc(last('fallback').detail || '') + '</td></tr>' : '') +
      (restore ? '<tr><th style="text-align:left">Last restore</th><td style="text-align:left">' + RB.fmtDateTime(restore.at) + ' · ' + esc(restore.detail || '') + '</td></tr>' : '') +
      '</tbody></table></div>' +
      (RB.has('power.backup_now') ? '<div class="actions"><button class="primary" id="bk-json">Backup now (file for restore)</button><button id="bk-xls">Backup now (Excel)</button></div>' +
        '<p class="muted">Take one before every module update and at each month-end. The file downloads to this device.</p><div id="bk-msg"></div>' : '') +
      (RB.has('power.restore') ? '<div class="actions"><a class="btn" href="#/restore">Restore a backup…</a></div>' : '');
    const run = async (excel) => {
      const msg = $('#bk-msg', el);
      msg.innerHTML = '<div class="msg info">Taking backup…</div>';
      try {
        const { tables, rows } = await RB.backupDownload(excel, (t, n) => { msg.innerHTML = '<div class="msg info">Taking backup… ' + esc(t) + ' (' + n + ' rows so far)</div>'; });
        await RB.rpc('rb_log_backup', { p_kind: 'manual', p_status: 'ok', p_tables: tables.length, p_rows: rows, p_detail: excel ? 'Excel download' : 'JSON download' });
        drawBackup(el);
        RB.toast('Backup downloaded: ' + tables.length + ' tables, ' + rows + ' rows');
      } catch (e) {
        msg.innerHTML = '<div class="msg error">' + esc(e.message) + '</div>';
        try { await RB.rpc('rb_log_backup', { p_kind: 'manual', p_status: 'failed', p_tables: null, p_rows: null, p_detail: e.message }); } catch (x) { /* ignore */ }
      }
    };
    const j = $('#bk-json', el), x = $('#bk-xls', el);
    if (j) j.addEventListener('click', () => run(false));
    if (x) x.addEventListener('click', () => run(true));
  }
})();
