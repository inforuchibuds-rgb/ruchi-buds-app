// Super users (users.js 1.3): a super user stops a Director seeing Users and privileges.
// Run against tests/mock-supabase.js on a fresh database with sql/01 to sql/11, after:
//   insert into app_users (email, full_name, short_name, category_id)
//   select 'dir2@example.com', 'Second Director', 'D2', id from user_categories where name = 'Director';
// Usage: node tests/e2e_super.js <screenshot dir>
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
  const see = async (t) => { await page.getByText(t, { exact: false }).first().waitFor({ timeout: 6000 }); };
  const step = (t) => console.log('• ' + t);
  const shot = (n) => page.screenshot({ path: OUT + '/' + n + '.png' });
  const firstTime = async (email, pw, hello) => {
    await page.goto(BASE); await see('Sign in');
    await page.click('#to-first');
    await page.fill('#li-email', email); await page.fill('#li-pass', pw); await page.fill('#li-pass2', pw);
    await page.click('button[type=submit]'); await see(hello);
  };

  await firstTime('info.ruchibuds@gmail.com', 'DS-secret-123', 'Hello, DS');
  await page.goto(BASE + '#/users'); await see('Second Director');
  await see('Super user'); step('DS is marked Super user in the list');

  await page.getByText('Second Director').first().click(); await page.locator('#um-ua-off').waitFor();
  await shot('s01-user-card');
  await page.click('#um-ua-off'); await page.click('#cf-ok');
  await see('No Users access'); step('DS switches off Users and privileges for the Second Director');
  await shot('s02-list-badges');

  await page.click('.tabs button[data-tab="supers"]'); await see('Directors and FC without Users and privileges');
  await see('There is only one super user'); await shot('s03-super-tab'); step('Super users tab lists who is restricted');

  await page.click('#btn-signout'); await see('Sign in');
  await firstTime('dir2@example.com', 'D2-secret-123', 'Hello');
  if (await page.locator('a[href="#/users"]').count()) throw new Error('Restricted Director still sees the Users tile');
  if (!(await page.locator('a[href="#/accounts"]').count())) throw new Error('Restricted Director lost other screens');
  await shot('s04-restricted-home'); step('Restricted Director: no Users tile, other screens still there');
  await page.goto(BASE + '#/users'); await see('You do not have access to that screen'); step('Typing the address is refused too');

  await browser.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log('E2E SUPER USERS PASSED');
})().catch((e) => { console.error(e); process.exit(1); });
