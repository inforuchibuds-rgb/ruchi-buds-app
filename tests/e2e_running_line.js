// Running line: choices in the menu under your initials (no ⚙ on the strip) and company messages.
// Run against tests/mock-supabase.js on a fresh database with sql/01 to sql/14.
// Usage: node tests/e2e_running_line.js <screenshot dir>
'use strict';
const { chromium } = require('playwright');
const OUT = process.argv[2] || '.';
const BASE = 'http://localhost:8787/';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const see = async (t) => { await page.getByText(t, { exact: false }).first().waitFor({ timeout: 6000 }); };
  const step = (t) => console.log('• ' + t);
  const shot = (n, p) => (p || page).screenshot({ path: OUT + '/' + n + '.png' });
  const ticker = (p) => (p || page).locator('#ticker').innerText();

  await page.goto(BASE); await see('Sign in');
  await page.click('#to-first');
  await page.fill('#li-email', 'info.ruchibuds@gmail.com'); await page.fill('#li-pass', 'DS-secret-123'); await page.fill('#li-pass2', 'DS-secret-123');
  await page.click('button[type=submit]'); await see('Hello, DS');
  await page.locator('#ticker:not([hidden])').waitFor();
  if (await page.locator('.ticker-set').count()) throw new Error('The ⚙ should be gone from the strip');
  if (await page.locator('#home-ticker').count()) throw new Error('The Running line button should be gone from Home');
  await shot('r01-home-no-gear');
  step('The strip has no ⚙, and Home has no Running line button');

  // The menu under the initials
  await page.click('#btn-me'); await page.locator('#me-menu:not([hidden])').waitFor(); await shot('r02-initials-menu');
  await page.mouse.click(600, 500); await page.locator('#me-menu[hidden]').waitFor({ state: 'attached' });
  await page.click('#btn-me'); await page.keyboard.press('Escape'); await page.locator('#me-menu[hidden]').waitFor({ state: 'attached' });
  await page.click('#btn-me'); await page.click('#me-menu [data-me=ticker]'); await see('Choose what scrolls'); await shot('r03-choices');
  await page.click('.modal [data-close]');
  await page.click('#btn-me'); await page.click('#me-menu a[href="#/password"]'); await page.waitForFunction(() => location.hash === '#/password');
  step('Tapping the initials opens Running line and Change my password; it closes on Esc or a tap elsewhere');

  // Settings, Running line: add messages
  await page.goto(BASE + '#/settings'); await page.locator('#rl-add').waitFor(); await see('No company messages yet');
  await page.click('#rl-add'); await page.fill('#rl-text', 'Diwali order book is open'); await page.fill('#rl-link', 'https://example.com/diwali');
  await shot('r04-add-message'); await page.click('#rl-save'); await see('Message saved');
  await page.click('#rl-add'); await page.fill('#rl-text', 'Stock count on Saturday'); await page.check('#rl-must');
  await page.click('#rl-save'); await page.locator('#rl-list tr', { hasText: 'Stock count' }).waitFor();
  await page.click('#rl-add'); await page.fill('#rl-text', 'For staff only');
  await page.check('input[name=rl-who][value=some]'); await page.click('#rl-save'); await see('Tick at least one category');
  await page.getByRole('checkbox', { name: 'Staff', exact: true }).check(); await page.click('#rl-save');
  await page.locator('#rl-list tr', { hasText: 'For staff only' }).waitFor();
  await page.waitForFunction(() => /Diwali order book/.test(document.querySelector('#ticker').innerText));
  let t = await ticker();
  if (!/Stock count on Saturday/.test(t) || /For staff only/.test(t)) throw new Error('Director strip wrong: ' + t);
  if ((await page.locator('#ticker a[href="https://example.com/diwali"]').getAttribute('target')) !== '_blank') throw new Error('Web link should open in a new tab');
  await page.locator('#rl-list').scrollIntoViewIfNeeded(); await shot('r05-settings-list');
  step('Company messages are added in Settings and run on the strip; a web link opens in a new tab');

  // Switch everything off: only the must-show message keeps running
  await page.click('#btn-me'); await page.click('#me-menu [data-me=ticker]'); await page.uncheck('#tk-all'); await page.click('#tk-save');
  await page.waitForFunction(() => !/Diwali/.test(document.querySelector('#ticker').innerText));
  t = await ticker();
  if (!/Stock count on Saturday/.test(t)) throw new Error('Must-show message should still run: ' + t);
  await shot('r06-must-show-only');
  step('With the running line switched off, the Must show message still runs');
  await page.click('#btn-me'); await page.click('#me-menu [data-me=ticker]'); await page.check('#tk-all'); await page.click('#tk-save');

  // Change, stop and remove
  await page.locator('#rl-list tr', { hasText: 'Diwali' }).locator('[data-ed]').click();
  await page.fill('#rl-text', 'Diwali orders close Friday'); await page.click('#rl-save');
  await page.locator('#rl-list tr', { hasText: 'Diwali orders close Friday' }).waitFor();
  await page.locator('#rl-list tr', { hasText: 'Diwali' }).locator('[data-end]').click(); await page.click('#cf-ok');
  await page.locator('#rl-list tr', { hasText: 'Diwali' }).getByText('Stopped').waitFor();
  await page.waitForFunction(() => !/Diwali/.test(document.querySelector('#ticker').innerText));
  await page.locator('#rl-list tr', { hasText: 'Diwali' }).locator('[data-del]').click(); await page.click('#cf-ok');
  await page.locator('#rl-list tr', { hasText: 'Diwali' }).waitFor({ state: 'detached' });
  step('A message can be changed, stopped (off the strip at once) and removed');

  // Phone width: the initials menu fits
  const ph = await (await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() })).newPage();
  ph.on('pageerror', (e) => errors.push('phone: ' + e.message));
  await ph.goto(BASE + '#/'); await ph.locator('#btn-me').click(); await ph.locator('#me-menu:not([hidden])').waitFor();
  const box = await ph.locator('#me-menu').boundingBox();
  await shot('r07-phone-menu', ph);
  if (box.x < 0 || box.x + box.width > 390) throw new Error('Menu spills off a phone screen: ' + JSON.stringify(box));
  const fit = await ph.evaluate(() => { const h = document.querySelector('header.banner'); return h.scrollWidth <= h.clientWidth; });
  if (!fit) throw new Error('Top bar is wider than a phone screen');
  if (await ph.locator('#btn-signout').isVisible()) throw new Error('On a phone, Sign out should be in the menu');
  if (!(await ph.locator('#me-menu .me-signout').isVisible())) throw new Error('Sign out missing from the phone menu');
  if (await page.locator('#me-menu .me-signout').count() && await page.evaluate(() => getComputedStyle(document.querySelector('#me-menu .me-signout')).display) !== 'none') throw new Error('Computer menu should not repeat Sign out');
  await ph.click('#me-menu .me-signout'); await ph.getByText('Sign in').first().waitFor();
  step('On a phone the top bar fits, the menu fits on screen, and Sign out is in the menu');

  if (errors.length) throw new Error(errors.join('\n'));
  await browser.close();
  console.log('ALL RUNNING LINE SCREEN TESTS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
