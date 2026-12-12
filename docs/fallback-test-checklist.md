# Emergency workbook and fallback app: test checklist

Version 1.0 · 28-Nov-2026. Use DEMO data (training mode on). Tick each line.

## The workbook

- [ ] Run **emergencyWorkbook**. Drive → Ruchi Buds Backups → Emergency has **Ruchi Buds Emergency**.
- [ ] **Start here** is the first tab, with the date and time of the copy and the fallback app's link.
- [ ] **Owed** shows the customers who owe money (oldest first), the suppliers you owe, and loans due in 30 days. The figures match Invoices → Customers, and Purchases → Suppliers in the app.
- [ ] **Cash and bank** and **Stock on hand** match the app.
- [ ] **Trial balance** (this month and the year to date) matches Accounts → Trial balance.
- [ ] **Users and roles** shows names, roles and rights, and no passwords.
- [ ] Type something in **Type in - Journal notes**, then run emergencyWorkbook again. It is still there. (See [sheets-backup-app-guide.md](sheets-backup-app-guide.md) for the Type in tabs.)
- [ ] A second Director or the FC can open the Sheet. A Staff member cannot.
- [ ] Run **weeklyEmergencyExcel**. The .xlsx file opens in Excel with the same tabs.
- [ ] **Settings → Backups** in the app shows "Last emergency workbook: OK".

## The fallback app

- [ ] Open the link on a phone. Sign in with your email, and the code arrives within a minute.
- [ ] An email that is not in the app cannot sign in.
- [ ] **Sale**: choose a customer and a DEMO pack. The price and the stock left show. Save it. Invoice **FB-2026-0001** opens as a PDF, with the logo, maroon and yellow.
- [ ] **Send by WhatsApp** opens WhatsApp with the customer's number and the invoice link. **Email** sends the PDF.
- [ ] A sale of more than the stock left is refused. A walk-in sale on credit is refused.
- [ ] Sign in as a Sales person. They cannot change a price unless they have Sales → Edit, and the forms they have no right to are not shown.
- [ ] **Receipt**, **Payment** (to a supplier, and an expense such as gas) and **Purchase**: each saves with its own number (FB-RCT-…, FB-PAY-…, FB-EXP-…, FB-PUR-…).
- [ ] **Stock and cash moves**: production of a few packs, wastage of a raw material with a reason, and cash to bank.
- [ ] **Sales return** against FB-2026-0001. Credit note **FB-CN-2026-0001** opens as a PDF.
- [ ] **Shop order** (pickup, cash on delivery). Then a second order, and press **Make the sale** on it in Entries: it becomes an invoice at online prices, and the order shows "Became sale".
- [ ] **Journal note**: "Partner paid the electrician ₹500".
- [ ] **Balances** show the customer owing more after the sale, and less after the receipt. Cash goes up or down with each entry.
- [ ] **Entries**: cancel one sale with a reason. Staff see only their own entries. A Director sees everyone's.

## Load into app

- [ ] As a Sales person there is no **Load into app** tab.
- [ ] As a Director: **Load into app**. All entries are posted except the cancelled one and the order that became a sale. Each shows "Loaded" with its number in the app.
- [ ] Press it again: nothing more is posted.
- [ ] In the app: invoice FB-2026-0001 is in Invoices; the receipt settles it; the return is credit note FB-CN-2026-0001 (approved by you); the production batch and the wastage are in Stock; cash to bank is in Cash and bank; the order is in Online shop orders; the journal note is a draft journal.
- [ ] Make an entry that the app will refuse (for example, switch the customer off in the app first). It is listed as failed, with the reason. Fix it in the app and press **Done by hand** in Entries.
- [ ] **Settings → Backups** shows the last fallback load.
