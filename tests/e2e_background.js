// App background: own colour from Home, company picture from Settings, sign-in page.
// Run against tests/mock-supabase.js on a fresh database with sql/01 to sql/12.
// Usage: node tests/e2e_background.js <screenshot dir>
'use strict';
const { chromium } = require('playwright');
const zlib = require('zlib');
const OUT = process.argv[2] || '.';
const BASE = 'http://localhost:8787/';

// A small striped PNG to stand in for a photo.
function png(w, h) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * (w * 3 + 1) + 1 + x * 3, s = ((x + y) >> 5) & 1;
    raw[i] = s ? 0xC8 : 0x4F; raw[i + 1] = s ? 0x66 : 0x6B; raw[i + 2] = s ? 0x45 : 0x45;
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const see = async (t) => { await page.getByText(t, { exact: false }).first().waitFor({ timeout: 6000 }); };
  const step = (t) => console.log('• ' + t);
  const shot = (n) => page.screenshot({ path: OUT + '/' + n + '.png' });
  const layer = () => page.evaluate(() => { const l = document.getElementById('rb-bg'); const cs = l && getComputedStyle(l);
    return { has: document.body.classList.contains('has-bg'), light: document.body.classList.contains('bg-light'), hidden: !l || l.hidden, colour: cs && cs.backgroundColor, image: cs && cs.backgroundImage }; });

  await page.goto(BASE); await see('Sign in');
  let L = await layer(); if (L.has) throw new Error('no background expected before any is chosen');
  await page.click('#to-first');
  await page.fill('#li-email', 'info.ruchibuds@gmail.com'); await page.fill('#li-pass', 'DS-secret-123'); await page.fill('#li-pass2', 'DS-secret-123');
  await page.click('button[type=submit]'); await see('Hello, DS');
  step('standard look until a background is chosen');

  // Own background from Home
  await page.click('#home-bg'); await see('My background');
  await page.click('.bg-sw[title="Leaf Green"]');
  L = await layer(); if (L.colour !== 'rgb(79, 107, 69)') throw new Error('live preview not shown: ' + L.colour);
  await shot('bg01-picker-leaf-green');
  await page.click('.modal [data-close]:not(.modal-x)');
  L = await layer(); if (L.has) throw new Error('Cancel should put the old look back');
  step('picking a colour previews it live; Cancel puts it back');
  await page.click('#home-bg'); await page.click('.bg-sw[title="Leaf Green"]'); await page.click('#bg-save'); await see('Your background is saved');
  L = await layer(); if (!L.has || L.colour !== 'rgb(79, 107, 69)' || L.light) throw new Error('own background not applied');
  await shot('bg02-home-leaf-green');
  await page.click('main a[href="#/purchases"]'); await page.locator('#nav-back').waitFor(); await page.waitForTimeout(400);
  L = await layer(); if (!L.has) throw new Error('background lost on another screen');
  await shot('bg03-purchases-leaf-green');
  step('own background saved and shown on every screen');

  // Custom colour
  await page.click('#nav-home'); await see('Hello, DS');
  await page.click('#home-bg'); await page.evaluate(() => { const c = document.getElementById('bg-custom'); c.value = '#123456'; c.dispatchEvent(new Event('input')); });
  L = await layer(); if (L.colour !== 'rgb(18, 52, 86)') throw new Error('custom colour preview ' + L.colour);
  await page.click('#bg-save'); await see('Your background is saved');
  step('custom colour works');

  // Company picture from Settings
  await page.goto(BASE + '#/settings'); await see('Change the company background');
  await page.click('#bg-co'); await see('Company background');
  await page.setInputFiles('#bg-file', { name: 'kitchen.png', mimeType: 'image/png', buffer: png(900, 600) });
  await page.locator('#bg-imgopts:not([hidden])').waitFor();
  await page.fill('#bg-str', '40'); await page.dispatchEvent('#bg-str', 'input');
  await page.selectOption('#bg-fit', 'tile');
  await shot('bg04-picker-picture');
  await page.click('#bg-save'); await see('Company background saved');
  await see('a picture (tiles, 40% strong)');
  step('Director sets a company picture in Settings (tiles, 40%)');
  // My own still wins inside the app; going back to company default shows the picture.
  L = await layer(); if (L.colour !== 'rgb(18, 52, 86)') throw new Error('own background should still win inside the app');
  await page.click('#bg-me'); await page.click('.bg-sw-orig'); await page.click('#bg-save'); await see('Your background is saved');
  L = await layer(); if (!/url\("data:image\/jpeg/.test(L.image)) throw new Error('company picture not shown after Use company default: ' + L.image.slice(0, 60));
  await shot('bg05-settings-company-picture');
  step('"Company default" shows the company picture');

  // Sign-in page uses the company background, also on a fresh device after loading.
  await page.click('#btn-signout'); await see('Sign in');
  L = await layer(); if (!L.has || !/url\(/.test(L.image)) throw new Error('sign-in page should show the company picture');
  await shot('bg06-signin-picture');
  const fresh = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
  fresh.on('pageerror', (e) => errors.push('pageerror(fresh): ' + e.message));
  await fresh.goto(BASE); await fresh.getByText('Sign in').first().waitFor();
  await fresh.waitForFunction(() => document.body.classList.contains('has-bg'), null, { timeout: 5000 });
  await fresh.screenshot({ path: OUT + '/bg07-signin-phone.png' });
  step('sign-in page on a new phone loads the company picture');

  // Reset to original
  await page.fill('#li-email', 'info.ruchibuds@gmail.com'); await page.fill('#li-pass', 'DS-secret-123'); await page.click('button[type=submit]'); await see('Hello, DS');
  await page.goto(BASE + '#/settings'); await see('Change the company background');
  await page.click('#bg-co'); await page.click('.bg-sw[title="Ruchi Yellow"]'); await page.click('#bg-save'); await see('Company background saved');
  L = await layer(); if (!L.light) throw new Error('yellow should count as a light background');
  await page.click('#btn-signout'); await see('Sign in'); await shot('bg08-signin-yellow');
  const pill = await page.evaluate(() => getComputedStyle(document.querySelector('.login-wrap .wordmark')).backgroundColor);
  if (pill !== 'rgb(151, 27, 30)') throw new Error('word mark needs a red panel on a light background: ' + pill);
  step('light background: the word mark gets a red panel so it stays readable');
  await page.fill('#li-email', 'info.ruchibuds@gmail.com'); await page.fill('#li-pass', 'DS-secret-123'); await page.click('button[type=submit]'); await see('Hello, DS');
  await page.goto(BASE + '#/settings'); await see('Change the company background');
  await page.click('#bg-co'); await page.click('.bg-sw-orig'); await page.click('#bg-save'); await see('Company background saved');
  await page.click('#btn-signout'); await see('Sign in');
  L = await layer(); if (L.has) throw new Error('Original should bring back the red sign-in page');
  const red = await page.evaluate(() => getComputedStyle(document.querySelector('.login-wrap')).backgroundColor);
  if (red !== 'rgb(151, 27, 30)') throw new Error('sign-in page not red after reset: ' + red);
  step('Original brings back the red sign-in page');

  if (errors.length) throw new Error(errors.join('\n'));
  console.log('ALL BACKGROUND E2E CHECKS PASSED');
  await browser.close();
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
