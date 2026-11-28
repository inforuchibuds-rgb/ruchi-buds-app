// =====================================================================
// RUCHI BUDS APP · background.js · Version 1.0 · 28-Nov-2026
// The colour or picture behind the screens (sql/13_background.sql).
//   * Company background: a Director or the FC sets it in Settings.
//     Everyone sees it, including behind the sign-in page.
//   * My background: anyone can pick their own from Home → Background
//     (or Settings). It follows them to any device. "Use company default"
//     goes back to the company one.
// Forms, lists and buttons keep their white cards; the heading row and
// tabs get a light panel so text stays readable on any colour or photo.
// Without a background the app looks as before: red sign-in page, cream screens.
// =====================================================================
(function () {
  'use strict';
  const RB = window.RB, $ = RB.$, $$ = RB.$$, esc = RB.esc;

  RB.BG_SWATCHES = [
    ['Ruchi Red', '#971B1E'], ['Ruchi Yellow', '#FCB315'], ['White', '#FFFFFF'], ['Leaf Green', '#4F6B45'],
    ['Warm Cream', '#FFF3D6'], ['Deep Brown', '#4A2923'], ['Terracotta', '#C86645'],
  ];

  // The company background is remembered on this device so the sign-in page draws it straight away.
  const key = () => 'rb.bg.company.' + ((window.RB_CONFIG || {}).SUPABASE_URL || '');
  const remembered = () => { try { return JSON.parse(localStorage.getItem(key()) || 'null'); } catch (e) { return null; } };
  const remember = (b) => { try { if (b) localStorage.setItem(key(), JSON.stringify(b)); else localStorage.removeItem(key()); } catch (e) { /* storage full or blocked */ } };

  RB.bg = { company: remembered(), mine: null, canCompany: false, loaded: false };

  // How light a background looks, 0 (black) to 1 (white).
  const lumOfHex = (hex) => {
    const n = parseInt(String(hex).slice(1), 16);
    const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  };
  const lumOf = (b) => {
    if (!b) return 0;
    if (b.type === 'colour') return lumOfHex(b.colour);
    const s = (b.strength || 60) / 100;   // the rest is a white veil over the picture
    return (b.lum == null ? 0.5 : b.lum) * s + (1 - s);
  };

  // Paints a background onto an element (the page layer or the preview box).
  const paint = (el, b, fallback) => {
    el.style.backgroundColor = ''; el.style.backgroundImage = ''; el.style.backgroundSize = '';
    el.style.backgroundRepeat = ''; el.style.backgroundPosition = '';
    if (!b) { if (fallback) el.style.backgroundColor = fallback; return; }
    if (b.type === 'colour') { el.style.backgroundColor = b.colour; return; }
    const veil = (1 - (b.strength || 60) / 100).toFixed(2);
    el.style.backgroundColor = '#FFFFFF';
    el.style.backgroundImage = 'linear-gradient(rgba(255,255,255,' + veil + '),rgba(255,255,255,' + veil + ')),url("' + b.image + '")';
    el.style.backgroundSize = b.fit === 'tile' ? 'auto, 320px auto' : 'cover';
    el.style.backgroundRepeat = b.fit === 'tile' ? 'repeat' : 'no-repeat';
    el.style.backgroundPosition = 'center';
  };

  // where: 'login' (company background) or 'app' (mine, else the company one).
  // A third argument shows that background instead, for the live preview.
  RB.bgApply = (where, preview) => {
    const b = preview !== undefined ? preview : (where === 'app' ? (RB.bg.mine || RB.bg.company) : RB.bg.company);
    let layer = $('#rb-bg');
    if (!layer) { layer = document.createElement('div'); layer.id = 'rb-bg'; layer.setAttribute('aria-hidden', 'true'); document.body.prepend(layer); }
    paint(layer, b);
    layer.hidden = !b;
    document.body.classList.toggle('has-bg', !!b);
    document.body.classList.toggle('bg-light', !!b && lumOf(b) > 0.18);
    RB.bg.where = where;
  };

  // Before sign-in: ask for the company background and redraw if it changed.
  RB.bgLoadPublic = async () => {
    try {
      const { data, error } = await RB.sb.rpc('rb_public_background');
      if (error) return;   // sql/13 not run yet: keep the standard look
      if (JSON.stringify(data || null) !== JSON.stringify(RB.bg.company || null)) {
        RB.bg.company = data || null; remember(RB.bg.company);
        if (RB.bg.where === 'login') RB.bgApply('login');
      }
    } catch (e) { /* offline */ }
  };

  // After sign-in: the company background, my own, and whether I may change the company one.
  RB.bgLoad = async () => {
    try {
      const r = await RB.rpc('rb_my_background');
      RB.bg.company = r.company || null; RB.bg.mine = r.mine || null; RB.bg.canCompany = !!r.can_company; RB.bg.loaded = true;
      remember(RB.bg.company);
    } catch (e) { RB.bg.loaded = false; }   // sql/13 not run yet
  };

  // Turns a chosen photo into a JPEG of at most 1600 px a side, and measures how light it is.
  const shrink = (file) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const out = (max, q) => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d'); g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', q);
      };
      let data = out(1600, 0.8);
      if (data.length > 1400000) data = out(1280, 0.7);
      if (data.length > 1400000) data = out(1024, 0.6);
      const t = document.createElement('canvas'); t.width = 24; t.height = 24;
      const g = t.getContext('2d'); g.drawImage(img, 0, 0, 24, 24);
      const px = g.getImageData(0, 0, 24, 24).data; let sum = 0;
      for (let i = 0; i < px.length; i += 4) sum += lumOfHex('#' + ((1 << 24) | (px[i] << 16) | (px[i + 1] << 8) | px[i + 2]).toString(16).slice(1));
      resolve({ image: data, lum: Math.round(1000 * sum / (px.length / 4)) / 1000 });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This picture could not be opened. Please try a JPEG or PNG photo.')); };
    img.src = url;
  });

  // The picker. mode 'mine' or 'company'. onSaved runs after a save.
  RB.bgPicker = (mode, onSaved) => {
    const company = mode === 'company';
    const start = company ? RB.bg.company : RB.bg.mine;
    let cur = start ? Object.assign({}, start) : null, saved = false, lastImage = start && start.type === 'image' ? start : null;
    const originalLabel = company ? 'Original' : 'Company default';
    const m = RB.modal(
      '<h2>' + (company ? 'Company background' : 'My background') + '</h2>' +
      '<p class="muted">' + (company
        ? 'Everyone sees this behind the screens and the sign-in page, unless they choose their own. Forms and lists stay on white cards.'
        : 'Only you see this, on any phone or computer you sign in on. Forms and lists stay on white cards.') + '</p>' +
      '<div class="field"><label>Colour</label><div class="bg-swatches" id="bg-sw">' +
        '<button type="button" class="bg-sw bg-sw-orig" data-sw="" title="' + originalLabel + '"><span>' + originalLabel + '</span></button>' +
        RB.BG_SWATCHES.map(([n, c]) => '<button type="button" class="bg-sw" data-sw="' + c + '" title="' + esc(n) + '" aria-label="' + esc(n) + '" style="background:' + c + '"></button>').join('') +
        '<label class="bg-sw bg-sw-custom" title="Any other colour">Custom<input type="color" id="bg-custom" value="#971B1E"></label>' +
      '</div></div>' +
      '<div class="field"><label>Picture</label><div class="actions" style="margin:0"><label class="btn" for="bg-file" style="margin:0">Choose a picture…</label>' +
        '<input id="bg-file" type="file" accept="image/jpeg,image/png,image/webp,image/*" class="hidden">' +
        '<button type="button" id="bg-useimg" hidden>Use the picture again</button></div>' +
        '<div class="hint">A photo of the kitchen or your food works well. It is made smaller automatically so the app stays quick.</div></div>' +
      '<div id="bg-imgopts" hidden><div class="row">' +
        '<div class="field"><label for="bg-fit">Show the picture</label><select id="bg-fit"><option value="cover">Fill the screen</option><option value="tile">Repeat as tiles</option></select></div>' +
        '<div class="field"><label for="bg-str">How strong it looks <span id="bg-strv"></span></label><input id="bg-str" type="range" min="10" max="100" step="5"></div>' +
      '</div></div>' +
      '<div class="field"><label>Preview</label><div class="bg-preview" id="bg-prev"><div class="bg-prev-mark"><img src="' + esc((RB.cache.settings || {}).wordmark_url || 'assets/wordmark.png') + '" alt=""></div>' +
        '<div class="bg-prev-head">Purchases</div><div class="bg-prev-card"><b>Sample screen</b><br><span class="muted">Forms and lists look like this.</span></div></div></div>' +
      '<div class="actions"><button class="primary" id="bg-save">Save</button><button data-close>Cancel</button></div>');
    const el = m.el;
    const draw = () => {
      const shown = cur || (company ? null : RB.bg.company);
      paint($('#bg-prev', el), shown, '#FBF8F2');
      $('#bg-prev', el).classList.toggle('bg-light', !!shown && lumOf(shown) > 0.18);
      $('#bg-prev', el).classList.toggle('has-bg', !!shown);
      RB.bgApply(RB.bg.where || 'app', shown);
      $$('[data-sw]', el).forEach((b) => b.setAttribute('aria-pressed', String(cur ? (cur.type === 'colour' && cur.colour === b.dataset.sw.toUpperCase()) : b.dataset.sw === '')));
      $('.bg-sw-custom', el).setAttribute('aria-pressed', String(!!cur && cur.type === 'colour' && !RB.BG_SWATCHES.some(([, c]) => c === cur.colour)));
      const img = !!cur && cur.type === 'image';
      $('#bg-imgopts', el).hidden = !img;
      $('#bg-useimg', el).hidden = img || !lastImage;
      if (img) { $('#bg-fit', el).value = cur.fit || 'cover'; $('#bg-str', el).value = cur.strength || 60; $('#bg-strv', el).textContent = '(' + (cur.strength || 60) + '%)'; }
    };
    $$('[data-sw]', el).forEach((b) => b.addEventListener('click', () => { cur = b.dataset.sw ? { type: 'colour', colour: b.dataset.sw.toUpperCase() } : null; draw(); }));
    $('#bg-custom', el).addEventListener('input', (e) => { cur = { type: 'colour', colour: e.target.value.toUpperCase() }; draw(); });
    $('#bg-file', el).addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 25 * 1024 * 1024) { RB.toast('That picture is over 25 MB. Please choose a smaller one.', true); return; }
      try {
        const r = await shrink(f);
        cur = { type: 'image', image: r.image, lum: r.lum, fit: 'cover', strength: r.lum < 0.35 ? 50 : 70 };
        lastImage = cur; draw();
      } catch (x) { RB.toast(x.message, true); }
      e.target.value = '';
    });
    $('#bg-useimg', el).addEventListener('click', () => { cur = Object.assign({}, lastImage); draw(); });
    $('#bg-fit', el).addEventListener('change', (e) => { cur.fit = e.target.value; lastImage = cur; draw(); });
    $('#bg-str', el).addEventListener('input', (e) => { cur.strength = Number(e.target.value); lastImage = cur; draw(); });
    $('#bg-save', el).addEventListener('click', async () => {
      const btn = $('#bg-save', el); btn.disabled = true;
      try {
        const v = await RB.rpc(company ? 'rb_save_company_background' : 'rb_save_my_background', { p: cur || { type: 'default' } });
        if (company) { RB.bg.company = v || null; remember(RB.bg.company); } else RB.bg.mine = v || null;
        saved = true; m.close(); RB.bgApply(RB.bg.where || 'app');
        RB.toast(company ? 'Company background saved' : 'Your background is saved');
        if (onSaved) onSaved();
      } catch (x) { btn.disabled = false; RB.toast(RB.friendly ? RB.friendly(x) : x.message, true); }
    });
    // Closing without saving puts the old background back.
    const watch = new MutationObserver(() => {
      if (!document.body.contains(el)) { watch.disconnect(); if (!saved) RB.bgApply(RB.bg.where || 'app'); }
    });
    watch.observe(document.body, { childList: true });
    draw();
  };

  const describe = (b) => !b ? null : b.type === 'colour'
    ? ((RB.BG_SWATCHES.find(([, c]) => c === b.colour) || [b.colour])[0])
    : 'a picture (' + (b.fit === 'tile' ? 'tiles' : 'fills the screen') + ', ' + b.strength + '% strong)';

  // The Background card on the Settings screen.
  RB.bgSettingsCard = async (el) => {
    if (!el) return;
    if (!RB.bg.loaded) await RB.bgLoad();
    if (!RB.bg.loaded) {
      el.innerHTML = '<h2>Background</h2><div class="msg info">To choose a background, run <b>sql/13_background.sql</b> in Supabase first (see the setup guide).</div>';
      return;
    }
    el.innerHTML = '<h2>Background</h2>' +
      '<p class="muted">The colour or picture behind the screens. Forms, lists and buttons stay on their white cards. Changes here save straight away; you do not need Save settings.</p>' +
      '<p>Company background: <b>' + esc(describe(RB.bg.company) || 'Original (red sign-in page, cream screens)') + '</b><br>' +
      'Your own: <b>' + esc(describe(RB.bg.mine) || 'Company default') + '</b></p>' +
      '<div class="actions">' + (RB.bg.canCompany ? '<button type="button" id="bg-co">Change the company background…</button>' : '') +
      '<button type="button" id="bg-me">Change my own background…</button></div>' +
      (RB.bg.canCompany ? '' : '<p class="muted">Only a Director or the FC can change the company background.</p>');
    const redraw = () => RB.bgSettingsCard(el);
    if ($('#bg-co', el)) $('#bg-co', el).addEventListener('click', () => RB.bgPicker('company', redraw));
    $('#bg-me', el).addEventListener('click', () => RB.bgPicker('mine', redraw));
  };

  // Home → Background: everyone can choose their own, even without Settings.
  // The button is added to the Home heading here, so core.js's Home markup stays untouched.
  const showHome = RB.showHome;
  RB.showHome = async (...args) => {
    await showHome.apply(RB, args);
    const head = $('#page-body .page-head');
    if (!head || $('#home-bg')) return;
    head.insertAdjacentHTML('beforeend', '<button type="button" id="home-bg">Background</button>');
    $('#home-bg').addEventListener('click', () => RB.bgOpenMine());
  };

  RB.bgOpenMine = async () => {
    if (!RB.bg.loaded) await RB.bgLoad();
    if (!RB.bg.loaded) return RB.toast('Backgrounds are not set up yet. Ask a Director to run sql/13_background.sql.', true);
    RB.bgPicker('mine');
  };
})();
