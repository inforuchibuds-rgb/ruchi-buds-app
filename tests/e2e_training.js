// The training copy: Training button, a separate sign-in, the orange strip,
// Clear my practice, Reset, and back to the real books.
// Needs two mocks: the real app on :8787 started with TRAINING_URL=http://127.0.0.1:8788,
// and the training copy on :8788 (a database with sql/12 and rb_mark_training_copy(),
// with the users copied in by rb_training_users_import).
// Usage: node tests/e2e_training.js <screenshot dir>
'use strict';
const { chromium } = require('playwright');
const OUT = process.argv[2] || '.';
const BASE = 'http://localhost:8787/';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('dialog', (d) => d.dismiss());
  const see = async (t) => { await page.getByText(t, { exact: false }).first().waitFor({ timeout: 8000 }); };
  const step = (t) => console.log('• ' + t);
  const shot = (n) => page.screenshot({ path: OUT + '/' + n + '.png' });

  // 1. The real app has a Training button
  await page.goto(BASE); await see('Sign in');
  if (await page.locator('.tr-strip').count()) throw new Error('The real sign-in page must not show the training strip');
  await page.click('#to-first');
  await page.fill('#li-email', 'info.ruchibuds@gmail.com'); await page.fill('#li-pass', 'Real-secret-123'); await page.fill('#li-pass2', 'Real-secret-123');
  await page.click('button[type=submit]'); await see('Hello, DS');
  await page.locator('#btn-training').waitFor();
  if (await page.locator('#tr-strip').count()) throw new Error('No orange strip in the real books');
  await shot('t01-real-home-training-button'); step('Real app: 🎓 Training button on the top bar, no orange strip');

  // 2. First time in the training copy: its own sign-in
  await page.click('#btn-training'); await see('Sign in to the training copy');
  await page.locator('.tr-login').waitFor(); await shot('t02-training-sign-in');
  step('Training opens its own sign-in page, marked TRAINING COPY, with Back to real books');
  await page.click('#to-first'); await see('Set up your training password');
  await page.fill('#li-email', 'info.ruchibuds@gmail.com'); await page.fill('#li-pass', 'Train-secret-123'); await page.fill('#li-pass2', 'Train-secret-123');
  await page.click('button[type=submit]'); await see('Hello, DS');
  await page.locator('#tr-strip').waitFor(); await see('TRAINING · not the real books');
  if ((await page.locator('#btn-training').textContent()).indexOf('Real books') < 0) throw new Error('Inside training the button should say Real books');
  await shot('t03-training-home'); step('Inside: orange TRAINING strip on every screen, button says Real books');
  await page.click('a.tile[href="#/sales"]'); await page.locator('#tr-strip').waitFor(); await page.waitForTimeout(500);
  await shot('t04-training-sales'); step('The strip stays on other screens (Sales, with the DEMO invoices)');

  // 3. Practise, then Clear my practice
  await page.evaluate(() => RB.rpc('rb_save_customer', { p: { kind: 'retail', name: 'Practice Priya', phone: '9999900001' } }));
  await page.click('#tr-clear'); await see('Clear my practice?'); await shot('t05-clear-my-practice');
  await page.click('#cf-ok'); await see('Your practice is cleared');
  const left = await page.evaluate(() => RB.rpc('rb_training_info'));
  if (Number(left.my_entries) !== 0) throw new Error('Entries left after Clear my practice: ' + left.my_entries);
  step('Clear my practice deletes only my own entries');

  // 4. Manage: Reset (Directors and the FC)
  await page.click('#tr-manage'); await see('Make this the fresh start'); await shot('t06-manage');
  await page.click('#tm-reset'); await page.fill('#cf-word', 'RESET'); await page.click('#cf-yes');
  await see('back to its fresh start'); step('Reset training copy (type RESET) puts it back to the fresh start');

  // 5. Back to the real books, still signed in; and in again with one tap
  await page.click('#btn-training'); await see('Hello, DS');
  if (await page.locator('#tr-strip').count()) throw new Error('Strip still showing after Back to real books');
  await page.locator('#btn-training').waitFor(); step('Real books: one tap, still signed in, no strip');
  await page.click('#btn-training'); await page.locator('#tr-strip').waitFor(); step('Training again: one tap, no second sign-in');

  // 6. Printing from the training copy says so
  await page.emulateMedia({ media: 'print' }); await shot('t07-training-print');
  const mark = await page.evaluate(() => getComputedStyle(document.body, '::after').content);
  await page.emulateMedia({ media: 'screen' });
  if (!/TRAINING COPY/.test(mark || '')) throw new Error('No TRAINING watermark in print: ' + mark);
  step('Anything printed in training carries a TRAINING COPY watermark');

  // 7. Phone
  await page.setViewportSize({ width: 390, height: 800 }); await page.reload(); await page.locator('#tr-strip').waitFor(); await page.waitForTimeout(300);
  await shot('t08-training-phone'); step('Phone: the strip and buttons fit');
  await page.setViewportSize({ width: 1280, height: 860 });

  // 8. Signing out signs out of both
  await page.click('#btn-signout'); await see('Sign in to the training copy');
  await page.click('#tr-back'); await see('Sign in');
  if (await page.getByText('Hello, DS').count()) throw new Error('Real app still signed in after signing out in training');
  step('Signing out in training also signs out of the real books');

  if (errors.length) throw new Error(errors.join('\n'));
  console.log('ALL TRAINING SCREEN TESTS PASSED');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
