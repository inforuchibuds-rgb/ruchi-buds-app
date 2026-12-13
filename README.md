# Ruchi Buds app

Operations and accounts for Ruchi Buds (entity E002): purchases, stock, production, sales, invoices and the ledgers behind them. It runs on free services only: Supabase for the database and logins, GitHub Pages for the screens and the online shop page, and Google Apps Script for backups.

**App link:** https://inforuchibuds-rgb.github.io/ruchi-buds-app/

## Modules

| # | Module | Database file | Screens | Status |
|---|---|---|---|---|
| 1 | Core and users | `sql/01_core_users.sql` | `core.js`, `users.js`, `settings.js` | Signed off |
| 2 | Masters, COA and ledger | `sql/02_masters.sql` | `masters.js`, `accounts.js` | Signed off |
| 3 | Purchases and AP | `sql/03_purchases.sql` | `purchases.js` | Signed off |
| 4 | Stock and production | `sql/04_stock_production.sql` | `stock.js` | Signed off |
| 5 | Sales, invoices and AR | `sql/05_sales_invoices.sql` | `sales.js`, `invoices.js` | Signed off |
| 6 | Cash, bank and expenses (with the month-end steps) | `sql/06_cash_bank.sql` | `cashbank.js` | Signed off |
| 7 | Loans and leases (AS 19) | `sql/07_loans_leases.sql` | `loans.js` | Signed off |
| 8 | Reports and Sheets copy | `sql/08_reports.sql` | `reports.js`, `apps-script/Code.gs` (weekly Sheets copy) | Signed off |
| 9 | Backup and restore | `sql/09_backup.sql` | `backup.js`, `apps-script/Code.gs` (restore and restore drill) | Signed off |
| 10 | Online shop | `sql/10_shop.sql` | `shop.html`, `shopfront.js` (public shop), `shop.js` (orders), `apps-script/Code.gs` (email alerts) | Signed off |
| 11 | Emergency workbook and fallback app (for when the app is down) | `sql/11_fallback.sql` | `apps-script/Fallback.gs`, `apps-script/FallbackPage.html` | Built, awaiting sign-off |
| – | Training copy (practise at any time, in a second Supabase project) | `sql/12_training.sql` (both projects) | `training.js`, `apps-script/Code.gs` (hourly user copy) | Built, awaiting sign-off |
| – | Google Sheets backup app: Books, Data copy, Type in tabs, fallback app in the app's look | `sql/15_books.sql` | `apps-script/Books.gs`, `apps-script/TypeIn.gs`, `apps-script/Fallback.gs`, `apps-script/FallbackPage.html` | Built, awaiting test |
| – | Running line: company messages | `sql/14_running_line.sql` | `runningline.js` (Settings → Running line), `core.js` (the strip) | Built, awaiting test |

## Setting up and testing

- [Go-live checklist](docs/go-live-checklist.md): every step for the day the app goes live, in order
- [Buttons on every screen (Back, Home, Close, Hide, Refresh, Print, Excel, Help, Search, automatic sign-out)](docs/app-buttons.md)
- [Super users: who can see Users and privileges](docs/super-users-guide.md)
- [Google Sheets backup app: Books, Data copy and Type in tabs](docs/sheets-backup-app-guide.md)
- [App background (company colour or picture, and each person's own)](docs/background-guide.md): `sql/13_background.sql`, `background.js`
- [Module 1 setup guide](docs/module-1-setup-guide.md)
- [Module 1 test checklist](docs/module-1-test-checklist.md)
- [Module 2 setup guide](docs/module-2-setup-guide.md)
- [Module 2 test checklist](docs/module-2-test-checklist.md)
- [Module 3 setup guide](docs/module-3-setup-guide.md)
- [Module 3 test checklist](docs/module-3-test-checklist.md)
- [Module 4 setup guide](docs/module-4-setup-guide.md)
- [Module 4 test checklist](docs/module-4-test-checklist.md)
- [Module 5 setup guide](docs/module-5-setup-guide.md)
- [Module 5 test checklist](docs/module-5-test-checklist.md)
- [Module 6 setup guide](docs/module-6-setup-guide.md)
- [Module 6 test checklist](docs/module-6-test-checklist.md)
- [Module 7 setup guide](docs/module-7-setup-guide.md)
- [Module 7 test checklist](docs/module-7-test-checklist.md)
- [Module 8 setup guide](docs/module-8-setup-guide.md)
- [Module 8 test checklist](docs/module-8-test-checklist.md)
- [Module 9 setup guide](docs/module-9-setup-guide.md)
- [Module 9 test checklist](docs/module-9-test-checklist.md)
- [Module 10 setup guide](docs/module-10-setup-guide.md)
- [Module 10 test checklist](docs/module-10-test-checklist.md)
- [Emergency workbook and fallback app setup guide](docs/fallback-setup-guide.md)
- [Emergency workbook and fallback app test checklist](docs/fallback-test-checklist.md)
- [Training copy setup guide](docs/training-copy-setup-guide.md)
- [Training copy test checklist](docs/training-copy-test-checklist.md)

Run the SQL files in number order. If an earlier file is ever run again, run every later file again straight after it.

## Rules every module follows

- Each SQL file can be run twice without harm, and starts with its module name, version and date.
- Screens never write to tables directly. Every change goes through an `rb_` database function that checks the person's ticks and writes the audit log.
- Every record carries `is_demo` (and later `is_training`), so "Remove demo data" and go-live are one safe step each.
- Dates show as dd-mmm-yyyy. Money is stored in whole paise.
- `config.js` holds only the public Project URL and publishable key. The secret key lives only in the Apps Script's Script Properties.

## For developers

`tests/` holds a Supabase stand-in (`supabase_stub.sql`), SQL behaviour tests (`test_core.sql`, `test_masters.sql`, `test_purchases.sql`, `test_stock.sql`, `test_sales.sql`, `test_cashbank.sql`, `test_loans.sql`, `test_reports.sql`, `test_backup.sql`, `test_shop.sql`, `test_fallback.sql`, `test_training_live.sql` + `test_training.sql`, `test_running_line.sql`), a local mock of the Supabase API (`mock-supabase.js`) and Playwright walk-throughs (`e2e.js`, `e2e_running_line.js`, `e2e_masters.js`, `e2e_purchases.js`, `e2e_stock.js`, `e2e_sales.js`, `e2e_cashbank.js`, `e2e_loans.js`, `e2e_reports.js`, `e2e_backup.js`, `e2e_shop.js`, `e2e_share.js`, and `e2e_fallback.js`, `e2e_books.js` and `e2e_typein.js`, which run the Apps Script with the Google services simulated by `gas-mock.js`, and `e2e_training.js` with two mocks: the real one started with `TRAINING_URL=http://127.0.0.1:8788`, the training copy on port 8788). Run them against a throwaway local Postgres only. Third-party libraries are copied into `vendor/` (supabase-js 2.119.0, Tabulator 6.3.1, SheetJS 0.18.5, qrcode-generator 2.0.4) so the app doesn't depend on a CDN; their licences are alongside.
