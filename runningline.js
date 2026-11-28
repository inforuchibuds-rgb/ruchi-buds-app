// RUCHI BUDS APP · runningline.js · Version 1.0 · 28-Nov-2026
// Settings → Running line: each person's own choice, and the company messages that
// Directors and the FC write for the yellow strip (needs sql/12_running_line.sql).
(function () {
  'use strict';
  const { $, $$ } = RB;
  const esc = RB.esc;
  const MAX = 200;

  // Showing today, starting later, or finished.
  const state = (m) => {
    const t = RB.today(), from = String(m.starts_on).slice(0, 10), to = m.ends_on ? String(m.ends_on).slice(0, 10) : '';
    if (m.stopped_at) return ['inactive', 'Stopped ' + RB.fmtDate(m.stopped_at)];
    if (from > t) return ['invited', 'Starts ' + RB.fmtDate(m.starts_on)];
    if (to && to < t) return ['inactive', 'Ended'];
    return ['active', 'Showing'];
  };

  RB.runningLineSection = async (el) => {
    if (!el) return;
    const can = RB.has('power.running_line');
    el.innerHTML = '<h2>Running line</h2>' +
      '<p class="muted">The yellow strip under the top bar. Each person chooses what they see from the menu under their initials at the top right; this choice is kept on their phone or computer.</p>' +
      '<div class="actions"><button type="button" id="rl-mine">Choose what I see…</button></div>' +
      (can ? '<h3 style="margin-top:1rem">Company messages</h3>' +
        '<p class="muted">Your own messages on the running line, for everyone or for chosen categories, between two dates. Tick <b>Must show</b> for a message nobody can switch off.</p>' +
        '<div class="actions"><button type="button" class="primary" id="rl-add">+ Add a message</button></div><div id="rl-list"></div>' : '');
    $('#rl-mine', el).addEventListener('click', RB.tickerSettings);
    if (!can) return;
    $('#rl-add', el).addEventListener('click', () => edit(el, null));
    await draw(el);
  };

  let cats = [];
  async function draw(el) {
    const list = $('#rl-list', el);
    let rows;
    try {
      [rows, cats] = await Promise.all([
        RB.select('ticker_messages', '*', (q) => q.order('starts_on', { ascending: false }).order('id', { ascending: false })),
        RB.select('user_categories', 'id,name', (q) => q.order('id'))]);
    } catch (e) {
      list.innerHTML = '<div class="msg error">' + esc(/ticker_messages/.test(e.message) ? 'Run sql/12_running_line.sql in Supabase to switch on company messages.' : e.message) + '</div>';
      return;
    }
    const who = (m) => (m.audience && m.audience.length ? m.audience.map((id) => (cats.find((c) => c.id === id) || {}).name || '?').join(', ') : 'Everyone');
    list.innerHTML = rows.length ? '<div class="grid-wrap"><table class="ticks rl-table"><thead><tr><th>Message</th><th>Dates</th><th>Who sees it</th><th>Status</th><th></th></tr></thead><tbody>' +
      rows.map((m) => {
        const [cls, txt] = state(m);
        return '<tr><td>' + (m.must_show ? RB.badge('protected', 'Must show') + ' ' : '') + esc(m.message) +
          (m.link ? '<div class="muted" style="font-size:.8rem">Link: ' + esc(m.link) + '</div>' : '') + '</td>' +
          '<td>' + RB.fmtDate(m.starts_on) + (m.ends_on ? ' to ' + RB.fmtDate(m.ends_on) : ' onwards') + '</td>' +
          '<td>' + esc(who(m)) + '</td><td>' + RB.badge(cls, txt) + '</td>' +
          '<td style="white-space:nowrap"><button type="button" data-ed="' + m.id + '">Change</button> ' +
          (cls === 'inactive' ? '' : '<button type="button" data-end="' + m.id + '">Stop</button> ') +
          '<button type="button" class="danger" data-del="' + m.id + '" title="Remove" aria-label="Remove">✕</button></td></tr>';
      }).join('') + '</tbody></table></div>'
      : '<p class="muted">No company messages yet.</p>';
    $$('[data-ed]', list).forEach((b) => b.addEventListener('click', () => edit(el, rows.find((m) => String(m.id) === b.dataset.ed))));
    $$('[data-end]', list).forEach((b) => b.addEventListener('click', async () => {
      if (!(await RB.confirm('Stop this message?', 'It comes off the running line now. It stays in this list as stopped; open it with Change and save it to run it again.'))) return;
      try { await RB.rpc('rb_end_ticker_message', { p_id: Number(b.dataset.end) }); RB.toast('Message stopped'); after(el); } catch (e) { RB.toast(e.message, true); }
    }));
    $$('[data-del]', list).forEach((b) => b.addEventListener('click', async () => {
      if (!(await RB.confirm('Remove this message?', 'It is taken off the list for good. The audit log keeps a copy.'))) return;
      try { await RB.rpc('rb_delete_ticker_message', { p_id: Number(b.dataset.del) }); RB.toast('Message removed'); after(el); } catch (e) { RB.toast(e.message, true); }
    }));
  }

  const after = (el) => { draw(el); RB.loadTicker(true); };

  function edit(el, m) {
    const aud = (m && m.audience) || [];
    const md = RB.modal('<h2>' + (m ? 'Change the message' : 'Add a message') + '</h2>' +
      '<div class="field"><label for="rl-text">Message</label><textarea id="rl-text" rows="2" maxlength="' + MAX + '">' + esc(m ? m.message : '') + '</textarea>' +
      '<div class="hint" id="rl-count"></div></div>' +
      '<div class="field"><label for="rl-link">Link (optional)</label><input id="rl-link" value="' + esc(m && m.link ? m.link : '') + '" placeholder="https://… or #/invoices">' +
      '<div class="hint">Tapping the message opens this. A web address opens in a new tab; #/ followed by a screen name opens that screen of the app.</div></div>' +
      '<div class="row"><div class="field"><label for="rl-from">First day</label><input type="date" id="rl-from" value="' + esc(m ? String(m.starts_on).slice(0, 10) : RB.today()) + '"></div>' +
      '<div class="field"><label for="rl-to">Last day</label><input type="date" id="rl-to" value="' + esc(m && m.ends_on ? String(m.ends_on).slice(0, 10) : '') + '">' +
      '<div class="hint">Leave blank to run until you stop it.</div></div></div>' +
      '<div class="field"><label>Who sees it</label>' +
      '<label class="check"><input type="radio" name="rl-who" value="all"' + (aud.length ? '' : ' checked') + '> Everyone</label>' +
      '<label class="check"><input type="radio" name="rl-who" value="some"' + (aud.length ? ' checked' : '') + '> Only these categories:</label>' +
      '<div id="rl-cats" style="margin-left:1.5rem">' + cats.map((c) => '<label class="check"><input type="checkbox" data-cat="' + c.id + '"' +
        (aud.includes(c.id) ? ' checked' : '') + '> ' + esc(c.name) + '</label>').join('') + '</div></div>' +
      '<label class="check"><input type="checkbox" id="rl-must"' + (m && m.must_show ? ' checked' : '') + '> <b>Must show</b>: people cannot switch this message off</label>' +
      '<div class="actions"><button class="primary" id="rl-save">Save</button><button data-close>Cancel</button></div>');
    const txt = $('#rl-text', md.el), count = () => { $('#rl-count', md.el).textContent = txt.value.length + ' of ' + MAX + ' characters'; };
    txt.addEventListener('input', count); count();
    const sync = () => { const some = $('input[name=rl-who][value=some]', md.el).checked; $$('#rl-cats input', md.el).forEach((c) => { c.disabled = !some; }); };
    $$('input[name=rl-who]', md.el).forEach((r) => r.addEventListener('change', sync)); sync();
    $('#rl-save', md.el).addEventListener('click', async () => {
      const some = $('input[name=rl-who][value=some]', md.el).checked;
      const audience = some ? $$('#rl-cats input', md.el).filter((c) => c.checked).map((c) => Number(c.dataset.cat)) : [];
      if (some && !audience.length) return RB.toast('Tick at least one category, or choose Everyone.', true);
      try {
        await RB.rpc('rb_save_ticker_message', { p: { id: m ? m.id : null, message: txt.value, link: $('#rl-link', md.el).value,
          starts_on: $('#rl-from', md.el).value, ends_on: $('#rl-to', md.el).value, audience, must_show: $('#rl-must', md.el).checked } });
        md.close(); RB.toast('Message saved'); after(el);
      } catch (e) { RB.toast(e.message, true); }
    });
  }
})();
