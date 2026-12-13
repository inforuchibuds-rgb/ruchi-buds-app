# Ruchi Buds app: Emergency workbook and fallback app, setup guide

Version 1.0 · 28-Nov-2026 · `sql/11_fallback.sql`, `apps-script/Fallback.gs`, `apps-script/FallbackPage.html`

Setup takes about 20 minutes. You paste one file into Supabase, add two files to the Apps Script you already have, and publish the fallback app once. Nothing changes in the app's screens, except one line on **Settings → Backups**.

## What it gives you

**1. The emergency workbook.** This is a Google Sheet called **Ruchi Buds Emergency**, saved in Drive under **Ruchi Buds Backups / Emergency**.
- It is refreshed every night at about 3 AM (India time). Every Sunday night an Excel copy is also saved there, and the last 8 are kept.
- Tabs: **Start here** (the one-page guide for when the app is down), **Owed** (customers, suppliers, and loans due in 30 days), **Cash and bank**, **Stock on hand**, **Customers**, **Suppliers**, **Items and prices**, **Open invoices**, **Open bills**, **Shop orders**, **Loans and leases**, **Trial balance** (this month and the year to date), **Chart of accounts**, **Journals** (the last 3 months) and **Users and roles** (no passwords).
- **Fallback entries** lists every entry made in the fallback app.
- Eight **Type in** tabs (since 12-Dec-2026, replacing the blank App down tabs) let Directors and the FC type entries straight into the Sheet; they get FB numbers and go in with Load into app. See [sheets-backup-app-guide.md](sheets-backup-app-guide.md). The nightly refresh never wipes them.
- Only Directors and the FC can open it. The script shares it with every active Director and FC, and with nobody else.

**2. The fallback app.** This is a simple web page that runs on Google, so it keeps working when the app or its database is down.
- **Sign-in:** staff sign in with the email address they use for the app, and a 6-digit code is emailed to them. They keep the rights they have in the app.
- **Sale:** makes an invoice PDF numbered **FB-2026-0001**, to send by WhatsApp or email or to print. Tick "Online shop order" for online prices.
- **Receipt** and **Payment:** a payment goes to a supplier or to an expense, such as petty cash, gas or transport.
- **Purchase:** goods bought.
- **Stock and cash moves:** production, wastage, and cash moved to or from the bank.
- **Sales return:** makes a credit note **FB-CN-2026-0001**.
- **Shop order:** for orders taken by phone or WhatsApp while the shop is down. "Make the sale" turns a delivered order into an invoice.
- **Journal note:** anything else with money in it, for the FC to post.
- **Balances:** customers, suppliers, cash and bank, and stock, from last night's copy plus the fallback entries.
- **Entries:** shows your own entries, or everyone's for a Director or the FC. You can cancel a mistake here before it is loaded.
- **Load into app** (Directors and the FC, once the app is back): each entry is posted in the app with its FB number, as the person who entered it, checked against their rights. An entry is never posted twice, however often the button is pressed. Anything that cannot be posted is listed with the reason, and the rest still go in.

## Decisions built in (please check them)

| Topic | What it does | Why |
|---|---|---|
| Sign-in | Email address plus a code that works for 10 minutes. You stay signed in for 12 hours on that device. Only people active in the app (as at last night's copy) can sign in. | Works with any Gmail or other address. Staff never see a Google warning screen or give access to their own Drive. |
| Numbers | FB-2026-0001 (invoices), FB-RCT, FB-PAY, FB-EXP, FB-PUR, FB-PRD, FB-WO, FB-CTR, FB-CN, FB-ORD, FB-JN. Each kind has its own running number per year, which is never reused, even if the entry is cancelled. In the app the entry keeps this number. | The numbers can never clash with the app's, and the customer's copy matches the app. |
| Prices | Masters prices from last night's copy. Only people with **Sales → Edit** can change a price. When loaded, the invoice keeps the price on it. | It matches the app's rule, and the customer was already given the invoice. |
| Stock and credit | A sale cannot go beyond the stock left, or beyond the customer's credit limit. A walk-in sale must be paid in full. | Otherwise the app would refuse the entry when it is loaded. |
| GST | Fallback invoices are "Invoice" with no GST, as now. | The firm has no GSTIN yet. Change this when it registers. |
| Receipts and payments | When loaded, they are set against the oldest unpaid invoices or bills first. | That is what is usually done by hand. |
| Returns | When loaded, the return is entered as the person who took it, and approved by the Director or FC who presses Load. | It keeps the app's two-person rule, and the credit note keeps its FB-CN number. |
| Journal notes | They are loaded as a **draft journal** for the FC to complete and post. | The person writing the note does not need to know the accounts. |
| Shop orders | Orders not yet delivered go into **Online shop orders** in the app, after everything else. This needs the shop to be open in Settings. | It sets the packs aside as usual. Sales already made come first. |
| Order of loading | By the time each entry was made, with shop orders last. | Sales before their receipts and returns. |

## Step 1. Supabase: add the fallback functions (3 minutes)

1. Supabase → **SQL Editor** → **New query**.
2. Paste the whole of `sql/11_fallback.sql` and press **Run**. You should see "Success. No rows returned".

Run 01 to 10 first, as before. If an earlier file is ever run again, run 11 again after it.

## Step 2. Apps Script: add the two new files (5 minutes)

Open the Apps Script you already use for the backups (script.google.com → **Ruchi Buds**).

1. **Code.gs**: replace all of it with the new `apps-script/Code.gs` (version 1.4).
2. Click **+** next to Files → **Script**, and name it `Fallback`. Paste all of `apps-script/Fallback.gs`.
3. Click **+** → **HTML**, and name it `FallbackPage` (not `Fallback`: Apps Script does not allow two files with the same name). Paste all of `apps-script/FallbackPage.html`.
4. **Project Settings** → tick "Show appsscript.json". Open `appsscript.json` and replace it with `apps-script/appsscript.json`. It adds the Google Sheets permission and the web app settings.
5. Press **Save**.

## Step 3. Make the first copy (3 minutes)

1. Choose **setupTriggers** in the function list and press **Run**. Allow the permissions it asks for: Google now also asks for Sheets. This adds the 3 AM emergency workbook timer.
2. Choose **emergencyWorkbook** and press **Run**. It takes a minute or two.
3. Open Drive → **Ruchi Buds Backups → Emergency**. You should see **Ruchi Buds Emergency** (the Sheet) and `_fallback_data.json`. Open the Sheet and look at **Start here**.
4. Optional: run **weeklyEmergencyExcel** once to see the Excel copy.

The emergency copy needs at least one active Director or FC who has signed in to the app. The app's own reports are read as that person.

## Step 4. Publish the fallback app (5 minutes)

1. **Deploy → New deployment**. Click the gear and choose **Web app**.
2. Description: `Fallback app`. **Execute as: Me**. **Who has access: Anyone**.
3. Press **Deploy** and copy the **Web app URL** (it ends in `/exec`).
4. **Project Settings → Script Properties → Add property**: `FALLBACK_APP_URL` = that URL. Run **emergencyWorkbook** again so the link appears on **Start here**.
5. Save the link on the shop phone and on the office computer's home screen. Give it to staff with this note: "If the app is down, open this and sign in with your email."

"Anyone" means anyone with the link can see the sign-in page. Only people active in the app can get a code, and every action checks their rights.

**When you change Fallback.gs or FallbackPage.html later:** go to Deploy → Manage deployments → edit (pencil) → Version: **New version** → Deploy. The link stays the same.

## Step 5. Try it (10 minutes, with DEMO data)

Follow `docs/fallback-test-checklist.md`.

## Optional Script Properties

| Property | Effect |
|---|---|
| `FALLBACK_APP_URL` | The fallback app's link, shown on **Start here**. |
| `EMERGENCY_AUTO_SHARE` = `no` | Stop sharing the workbook with Directors and the FC automatically. |
| `EMERGENCY_EXCEL_EVERY_NIGHT` = `yes` | Save an Excel copy every night, not only on Sundays. |
| `EMERGENCY_SHEET_ID` | Set by the script itself. Delete it to start a new workbook. |

## Limits to know

- The copy is at most one day old. Anything entered in the app after it was made does not show in the fallback app.
- Google's free email limit is about 100 emails a day. That covers sign-in codes and invoices together. If it runs out, send invoices by WhatsApp.
- WhatsApp cannot be given a file by another app, so the message carries a link to the PDF in Drive. Anyone with that link can open that one invoice.
- The fallback app needs the internet. With no internet at all, use the newest Excel copy and its **Type in** tabs (paste the rows into the Google Sheet later), or paper.
