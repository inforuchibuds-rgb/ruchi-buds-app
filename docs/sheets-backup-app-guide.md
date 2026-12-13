# Ruchi Buds app: Google Sheets backup app, setup guide

Version 1.0 · 12-Dec-2026 · `sql/15_books.sql`, `apps-script/Books.gs`, `apps-script/TypeIn.gs`, `apps-script/Fallback.gs` 1.2, `apps-script/FallbackPage.html` 1.1, `apps-script/Code.gs` 1.7

This builds on the emergency workbook and fallback app (see [fallback-setup-guide.md](fallback-setup-guide.md)). Setup takes about 15 minutes: one file in Supabase, then two new files and three updated files in the Apps Script you already have. The app's screens do not change.

## What it gives you

**1. "Ruchi Buds Books"**: a Google Sheet for accounts work, refreshed every night at about 4 AM (India time), in Drive under **Ruchi Buds Backups / Books**.
- **Ledger**: choose any account and the From and To dates at the top. The balance brought forward, every line and a running balance (Dr / Cr) follow by themselves. Your choice stays after each refresh.
- **Day book**: every posted line of every voucher, for last financial year and this one.
- **Trial balance**: year to date and this month, with debit and credit columns and totals.
- **Balance sheet**, **Profit and loss**, **Cash flow**: Indian AS (ICAI) in full, in the Schedule III (Division I) layout, with the cash flow by AS 3 (indirect method). They show this financial year to date beside the same period last year. They match the app's Reports screen, and the accounts behind each line are shown in grey.
- **Sales register** (with credit notes, CGST, SGST and IGST), **Purchase register**, **Expense register**, **Cash and bank book** (running balance per account).
- **Debtors** and **Creditors** (with ageing), **Stock**, **Loans and leases**.
- **Balances b/f** and **Lists** are what the Ledger tab works from.

**2. "Ruchi Buds Data copy"**: every table of the app, one tab each, refreshed every night at about 5 AM, in the same folder. It is like the Excel backup you download, with two changes. Amounts are in rupees, not paise: the column `total_paise` becomes `total ₹`. Names also stand next to ids: `customer_id` is followed by `customer (name)`, and `entered_by` by `entered_by (name)`. The audit log keeps its newest 50,000 rows, because a Google Sheet holds at most 10 million cells. The nightly JSON backup keeps all of it.

**3. "Type in" tabs** in the emergency workbook (**Ruchi Buds Emergency**). These are for when the app is down: Directors and the FC can type entries straight into the Sheet.
- There are eight tabs: **Sales**, **Receipts**, **Supplier payments**, **Expenses**, **Purchases**, **Wastage**, **Cash and bank moves** and **Journal notes**.
- Drop-downs list the customers, items, suppliers, cash and bank accounts and staff emails from last night's copy. Amounts work themselves out, using the trader price for traders. A **Check** column says what is still missing.
- For a sale with several items, use one row per item with the same **Bill ref**. Those rows become one invoice. Purchases work the same way, grouped by supplier bill number. For a purchase with no supplier bill, type `NO BILL` in the bill number column and add a note.
- Every 15 minutes, each new row goes through the same checks as the fallback app: the rights of the person in **Written by**, prices, stock and credit limits. It then gets its FB number in the **Status** column, for example "Queued as FB-2026-0007". If the row fails a check, the Status column says "Not queued: …" with the reason. Fix the row and it is tried again.
- **Load into app** then posts these rows with the fallback app's entries, once only, through the app's own rules, period locks and audit trail.
- With no internet at all, type into the **Type in** tabs of the newest Sunday Excel copy. Paste the rows into the Google Sheet when the internet is back.
- The old blank **App down** tabs are no longer made. If your workbook already has them, they are kept as they are.

**4. The fallback app looks like the app.** It has the maroon banner with the word mark, your initials and role, and the yellow strip. **Home** has tiles. Every screen has **‹ Back**, **⌂ Home**, **⟳ Refresh**, **🖨 Print** and **? Help**. **Load into app** has a new button, **Check rows typed in the Sheet now**.

## Decisions built in (please check them)

| Topic | What it does | Why |
|---|---|---|
| Add only | The Sheets can only add new entries. Nothing typed in a Sheet changes or deletes what is already in the app. Mistakes are put right in the app afterwards with **Reverse and correct**. | Editing old rows from a Sheet would skip the app's approvals, period locks, Dr = Cr checks and audit trail. If both were used on the same day, changes would also clash or post twice. |
| Read-only Books and Data copy | These tabs warn anyone who types in them, and the next refresh replaces them. Only the Ledger tab's account and dates are yours to change. | The figures always match the app. |
| DEMO entries | They are left out of the Books. To try the Books before go-live, add the Script Property `BOOKS_INCLUDE_DEMO` = `yes`, then remove it at go-live. The Data copy keeps every row, and DEMO rows show TRUE in `is_demo`. | The Books are for real accounts work. |
| Who types in the Sheet | Only Directors and the FC can open the emergency workbook. Each row's **Written by** must be an active app user. That person's rights are checked, and the entry goes into the app as theirs. | Staff use the fallback app, which signs them in. |
| Sharing | Both new workbooks are shared with the active Directors and FC only, as the emergency workbook is. | Same rule as before. |
| Production, returns, shop orders | These stay in the fallback app only. They have no Type in tab. | They need several linked lines (inputs and outputs, invoice lines) that the fallback app's screens handle better. |

## Step 1. Supabase (2 minutes)

1. Supabase → **SQL Editor** → **New query**.
2. Paste the whole of `sql/15_books.sql` and press **Run**. You should see "Success. No rows returned".

It needs 01 to 14 (11 above all). If an earlier file is ever run again, run 15 again after the others.

## Step 2. Apps Script (8 minutes)

Open the Apps Script you already use for the backups (script.google.com → **Ruchi Buds**).

1. **Code.gs**: replace all of it with `apps-script/Code.gs` (version 1.7).
2. **Fallback.gs**: replace all of it with `apps-script/Fallback.gs` (version 1.2).
3. **FallbackPage.html**: replace all of it with `apps-script/FallbackPage.html` (version 1.1). If your project still has an HTML file named `Fallback`, delete it after adding `FallbackPage`: Apps Script does not allow it next to `Fallback.gs`, and the script now looks for `FallbackPage`.
4. Click **+** next to Files → **Script**, name it `Books`, and paste all of `apps-script/Books.gs`.
5. Click **+** → **Script**, name it `TypeIn`, and paste all of `apps-script/TypeIn.gs`.
6. Press **Save**.
7. Choose **setupTriggers** in the function list and press **Run**. It adds the Books timer at 4 AM, the Data copy timer at 5 AM, and the Type in timer every 15 minutes. It keeps the timers you already have.
8. Run **emergencyWorkbook** once. The emergency workbook gets its Type in tabs.
9. Run **booksWorkbook** once, then **dataCopyWorkbook** once. The two new Sheets appear in Drive under **Ruchi Buds Backups / Books**.
10. Deploy → **Manage deployments** → edit (pencil) → Version: **New version** → **Deploy**. The fallback app's link stays the same.

If Google asks for permission again, allow it. No new kinds of permission are added.

## Step 3. Try it (10 minutes)

1. Open **Ruchi Buds Books** → **Ledger**. Click B3, pick **10010110 · Cash on Hand**, and check that the closing balance matches the app's trial balance. (Before go-live it is empty unless `BOOKS_INCLUDE_DEMO` is `yes`.)
2. Check that **Balance sheet** totals agree, and that **Profit and loss** shows the same profit as the app's Reports screen.
3. Open **Ruchi Buds Data copy** → **sales**. Amounts are in ₹, and the customer's name stands next to `customer_id`.
4. Open **Ruchi Buds Emergency** → **Type in - Journal notes**. Type today's date, "Test note", and your email in **Written by**. Within 15 minutes, or after pressing **Check rows typed in the Sheet now** on the fallback app's Load page, the Status shows "Queued as FB-JN-…".
5. In the fallback app, open **Entries** and cancel that test note, with the reason "Test".

## Limits to know

- Google Sheets holds 10 million cells per workbook. The Day book covers two financial years, so it stays well within that for years. If it ever gets close, the Day book can be cut to one year.
- Each run has 6 minutes. A very large database may need the Data copy split over two nights. The run log is in **Settings → Backups**, and a failed run sends the usual alert email.
- The Ledger tab uses Google Sheets' FILTER, SCAN and LAMBDA functions. They work in Google Sheets. In a downloaded Excel file they work in Microsoft 365 or Excel 2021 and later.
