// Go live from Settings: it asks for a backup first, then clears DEMO and training entries.
// Run against tests/mock-supabase.js on a fresh database with sql/01 to sql/10.
// Usage: node tests/e2e_golive.js <screenshot dir>
'use strict';
const { chromium } = require('playwright');
const OUT = process.argv[2] || '.';
const BASE = 'http://localhost:8787/';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true })).newPage(); global.__page = page;
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const see = async (t) => { await page.getByText(t, { exact: false }).first().waitFor({ timeout: 8000 }); };
  const step = (t) => console.log('• ' + t);
  const shot = (n) => page.screenshot({ path: OUT + '/' + n + '.png', fullPage: true });

  await page.goto(BASE); await see('Sign in');
  await page.click('#to-first');
  await page.fill('#li-email', 'info.ruchibuds@gmail.com'); await page.fill('#li-pass', 'DS-secret-123'); await page.fill('#li-pass2', 'DS-secret-123');
  await page.click('button[type=submit]'); await see('Hello, DS');

  await page.goto(BASE + '#/settings'); await page.locator('#gl-go').waitFor();
  await page.fill('#gl-date', '2026-12-01');
  await page.click('#gl-go'); await see('Take a backup first');
  if (await page.locator('#cf-word').count()) throw new Error('Go live should not ask to confirm before a backup');
  await shot('g01-backup-first'); step('Go live asks for a backup first');

  const dl = page.waitForEvent('download');
  await page.click('#bk-json'); await dl; await page.waitForTimeout(800);
  step('Backup now taken');

  await page.click('#gl-go'); await page.locator('#cf-word').waitFor();
  await see('nothing can be dated before the go-live date');
  await page.fill('#cf-word', 'GO LIVE'); await page.click('#cf-yes');
  await see('Live since'); await see('01-Dec-2026'); await shot('g02-live');
  step('Go live done: live since 01-Dec-2026');

  console.log(errors.length ? 'BROWSER ERRORS:\n' + errors.join('\n') : 'No browser errors');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch(async (e) => { console.error('E2E FAILED:', e.message); try { console.error('APP TEXT:', JSON.stringify((await global.__page.innerText('#app')).slice(0, 1500))); await global.__page.screenshot({ path: OUT + '/failure.png' }); } catch (x) { /* ignore */ } process.exit(1); });
