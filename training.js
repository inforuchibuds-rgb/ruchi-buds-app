// =====================================================================
// RUCHI BUDS APP · training.js · Version 1.0 · 28-Nov-2026
// The training copy: a separate database where anyone can practise.
//   - The 🎓 Training button on the top bar of every screen opens it.
//     Inside, the same button says "Real books" and goes back.
//   - Inside, an orange strip on every screen says TRAINING, with
//     Clear my practice (everyone) and Manage (Directors and the FC:
//     Reset training copy, Make this the fresh start).
//   - The training copy has its own sign-in. The browser keeps both, so
//     after the first time switching is one tap. Signing out of either
//     signs out of both.
// It needs TRAINING_SUPABASE_URL and TRAINING_SUPABASE_ANON_KEY in
// config.js, and sql/12_training.sql in both projects. Without them the
// button shows only to Directors and the FC, with the set-up steps.
// =====================================================================
(function () {
  'use strict';
  const C = window.RB_CONFIG || {};
  const set = (v) => !!v && !/PASTE_/.test(v);
  const available = set(C.TRAINING_SUPABASE_URL) && set(C.TRAINING_SUPABASE_ANON_KEY) &&
    C.TRAINING_SUPABASE_URL.replace(/\/+$/, '') !== String(C.SUPABASE_URL || '').replace(/\/+$/, '');
  const KEY = 'rb.where';
  let where = 'real';
  try { where = localStorage.getItem(KEY) || 'real'; } catch (e) { /* private window */ }
  // A customer's statement link always opens the real app.
  if (/^#\/s\//.test(location.hash)) where = 'real';
  const active = available && where === 'training';
  const realUrl = C.SUPABASE_URL;
  if (active) {
    // From here on the whole app talks to the training copy.
    C.SUPABASE_URL = C.TRAINING_SUPABASE_URL;
    C.SUPABASE_ANON_KEY = C.TRAINING_SUPABASE_ANON_KEY;
  }
  const otherUrl = active ? realUrl : C.TRAINING_SUPABASE_URL;
  // supabase-js keeps each project's sign-in under its own key.
  const storageKey = (url) => { try { return 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token'; } catch (e) { return ''; } };

  const T = (RB.training = { available, active, info: null });
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (v) => RB.esc(v);

  // Switch to the training copy or back. The page loads again on the home screen.
  T.go = (to) => {
    try { localStorage.setItem(KEY, to); } catch (e) { /* private window: stays where it is */ }
    location.replace(location.pathname + location.search);
  };
  T.isCopy = () => !!(T.info && T.info.is_training_copy);

  if (active) document.documentElement.classList.add('in-training');

  // ---------- after sign-in: make sure the database is what the app thinks it is ----------
  const afterSignIn = RB.afterSignIn;
  RB.afterSignIn = async function () {
    try { T.info = await RB.rpc('rb_training_info'); } catch (e) { T.info = null; }
    if (active && !T.isCopy()) {
      // The training address in config.js is not a training copy: never let anyone type into it.
      await RB.sb.auth.signOut();
      try { localStorage.setItem(KEY, 'real'); } catch (e) { /* ignore */ }
      $('#app').innerHTML = '<div class="login-wrap"><img class="wordmark" src="assets/wordmark.png" alt="Ruchi Buds"><div class="login-card">' +
        '<h1>Training copy not ready</h1><p>The training address in <b>config.js</b> is not a training copy, so nothing can be entered there. ' +
        'A Director or the FC should check the steps in the training copy setup guide.</p>' +
        '<button class="primary" id="tr-real">Back to real books</button></div></div>';
      $('#tr-real').addEventListener('click', () => T.go('real'));
      return;
    }
    if (T.isCopy()) {
      document.documentElement.classList.add('in-training');
      // The yellow "cleared at go-live" notice and backup warnings do not apply here.
      RB.tickerSources.forEach((s) => {
        if ((s.key === 'training' || s.key === 'backups') && !s.trOff) { const can = s.can; s.trOff = true; s.can = () => !T.isCopy() && can(); }
      });
    }
    return afterSignIn.apply(this, arguments);
  };

  // ---------- signing out of one signs out of both ----------
  const signOut = RB.signOut;
  RB.signOut = async function () {
    const wasIn = !!RB.profile;
    await signOut.apply(this, arguments);
    if (wasIn && otherUrl) { try { localStorage.removeItem(storageKey(otherUrl)); } catch (e) { /* ignore */ } }
  };

  // ---------- the sign-in page inside the training copy ----------
  const showLogin = RB.showLogin;
  RB.showLogin = function () {
    showLogin.apply(this, arguments);
    if (!active) return;
    const wrap = $('.login-wrap');
    if (!wrap) return;
    wrap.insertAdjacentHTML('afterbegin', '<div class="tr-strip tr-login">🎓 TRAINING COPY · not the real books</div>');
    const h1 = $('.login-card h1');
    if (h1) h1.textContent = /Set up/.test(h1.textContent) ? 'Set up your training password' : 'Sign in to the training copy';
    const links = $('.login-card .links');
    if (links) {
      links.insertAdjacentHTML('afterbegin', '<p class="muted">Your training password is separate from your real one. ' +
        'First time in the training copy? Use "First time here?" below.</p>');
      links.insertAdjacentHTML('beforeend', '<br><br><a href="#" id="tr-back">‹ Back to real books</a>');
      $('#tr-back').addEventListener('click', (e) => { e.preventDefault(); T.go('real'); });
    }
  };

  // ---------- the button on the top bar, and the orange strip ----------
  const frame = RB.frame;
  RB.frame = function () {
    const body = frame.apply(this, arguments);
    try { decorate(); } catch (e) { /* never block a screen */ }
    return body;
  };

  function decorate() {
    const banner = $('header.banner');
    if (!banner || $('#btn-training', banner)) return;
    const copy = T.isCopy();
    const canManage = RB.has('power.training_reset');
    if (!copy && !available && !canManage) return;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.id = 'btn-training'; btn.className = 'tr-btn';
    btn.title = copy ? 'Back to the real books' : 'Practise in the training copy (nothing here touches the real books)';
    btn.innerHTML = copy ? '↩ <span class="lbl">Real books</span>' : '🎓 <span class="lbl">Training</span>';
    btn.addEventListener('click', () => {
      if (copy) return T.go('real');
      if (available) return T.go('training');
      notReady();
    });
    const before = $('#btn-search', banner) || $('#btn-signout', banner);
    banner.insertBefore(btn, before);
    if (!copy) return;
    banner.insertAdjacentHTML('afterend', '<div class="tr-strip" id="tr-strip" role="note">' +
      '<span class="tr-say">🎓 TRAINING · not the real books. Practise freely.</span>' +
      '<span class="tr-acts"><button type="button" id="tr-clear">Clear my practice</button>' +
      (canManage ? '<button type="button" id="tr-manage">Manage…</button>' : '') +
      '<button type="button" id="tr-back2">↩ Real books</button></span></div>');
    $('#tr-clear').addEventListener('click', clearMine);
    if (canManage) $('#tr-manage').addEventListener('click', manage);
    $('#tr-back2').addEventListener('click', () => T.go('real'));
  }

  function notReady() {
    RB.modal('<h2>Training copy</h2><p>The training copy is not set up yet. It is a second free Supabase project where anyone can practise ' +
      'without touching the real books.</p><p>Follow <b>docs/training-copy-setup-guide.md</b> (about 30 minutes, once). ' +
      'Until then only Directors and the FC see this button.</p><div class="actions"><button data-close>Close</button></div>');
  }

  async function refreshInfo() { try { T.info = await RB.rpc('rb_training_info'); } catch (e) { /* keep the last */ } }

  async function clearMine() {
    await refreshInfo();
    const n = Number((T.info && T.info.my_entries) || 0);
    if (!n) { RB.toast('You have no practice entries here'); return; }
    const ok = await RB.confirm('Clear my practice?',
      'This deletes everything <b>you</b> entered in the training copy (' + n + ' row' + (n === 1 ? '' : 's') + ': sales, purchases, journals, stock and so on). ' +
      'Other people\'s practice and the DEMO records stay. Changes you made to DEMO records (for example a DEMO order you received) stay as they are; ' +
      'a Director or the FC can reset the whole training copy for that.');
    if (!ok) return;
    try {
      const r = await RB.rpc('rb_training_clear_mine');
      RB.toast(Number(r.left) ? 'Cleared. ' + r.left + ' rows stay because someone else\'s practice uses them.' : 'Your practice is cleared');
      RB.route();
    } catch (e) { RB.toast(e.message, true); }
  }

  async function manage() {
    await refreshInfo();
    const i = T.info || {};
    const m = RB.modal('<h2>Training copy</h2>' +
      '<p class="muted">Fresh start saved ' + esc(RB.fmtDateTime(i.clean_saved_at) || 'not yet') + (i.clean_saved_by ? ' by ' + esc(i.clean_saved_by) : '') + '.<br>' +
      'Users last copied from the real app: ' + esc(RB.fmtDateTime(i.users_synced_at) || 'not yet (the Apps Script does this every hour)') + '.</p>' +
      '<div class="msg info">Add or change staff in the <b>real</b> app. Within the hour they appear here too, with the same category and rights.</div>' +
      '<h3>Reset training copy</h3><p>Deletes <b>everyone\'s</b> practice and puts every record back to the fresh start. ' +
      'People and their training passwords stay.</p><div class="actions"><button class="danger" id="tm-reset">Reset training copy…</button></div>' +
      '<h3>Make this the fresh start</h3><p>The training copy as it is now becomes what Reset goes back to. Use it after you set up practice records you want everyone to start from.</p>' +
      '<div class="actions"><button id="tm-fresh">Make this the fresh start…</button><button data-close>Close</button></div>');
    $('#tm-reset', m.el).addEventListener('click', async () => {
      m.close();
      const w = await RB.confirmTyped('Reset the training copy?', 'Everyone\'s practice is deleted. This cannot be undone. The real books are not touched.', 'RESET');
      if (!w) return;
      try { await RB.rpc('rb_training_reset', { p_confirm: w }); RB.toast('Training copy is back to its fresh start'); location.hash = '#/'; RB.route(); }
      catch (e) { RB.toast(e.message, true); }
    });
    $('#tm-fresh', m.el).addEventListener('click', async () => {
      m.close();
      const w = await RB.confirmTyped('Make this the fresh start?', 'From now on, Reset puts the training copy back to how it is right now.', 'FRESH START');
      if (!w) return;
      try { await RB.rpc('rb_training_save_clean', { p_confirm: w }); RB.toast('Saved as the fresh start'); }
      catch (e) { RB.toast(e.message, true); }
    });
  }
})();
