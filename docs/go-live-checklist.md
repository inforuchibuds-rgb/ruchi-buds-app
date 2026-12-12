# Ruchi Buds app: go-live checklist

Version 1.0 · 28-Nov-2026

Use this list once, on the day the app goes live. It brings together the go-live steps from the ten module guides. Do the steps in order and tick each one. Allow about half a day, plus the 30-minute restore drill, which you can do a day or two before.

**Two rules to know before you start**

- **Go live cannot be undone.** It deletes every DEMO record and every training entry for good.
- **The books start on the go-live date.** Once the app is live, nothing can be dated before that date. Date every opening balance **on the go-live date** itself, for example 01-Apr-2027.

Only a Director or the FC can do steps 6 to 9.

## 1. Install the latest version (about 15 minutes)

- [ ] Merge any pull requests that are waiting.
- [ ] In Supabase **SQL Editor**, run every SQL file again, one after the other, in number order: `01_core_users.sql` to `10_shop.sql`, then `11_fallback.sql` if you have installed the emergency fallback, then `13_background.sql`, then `14_running_line.sql`, then `15_books.sql` if you have installed the Google Sheets backup app. Each should end with **Success. No rows returned**.
- [ ] Reload the app. On a computer press **Ctrl + Shift + R**. On a phone close the app fully and open it again.

## 2. Settings that must be right before go-live

- [ ] **Settings → Firm details:** firm name, Firm Reg. no., FSSAI no. and address. **Partners and profit share:** the three partners, 1 : 1 : 1.
- [ ] **Settings → Firm details → GSTIN:** leave blank while the firm has no GSTIN. When it registers later, enter the GSTIN and the date it starts. Nothing else needs to change.
- [ ] **Settings → Word mark:** the final word mark, if the designer has delivered it.
- [ ] **Settings → Expenses and month-end → Provision for doubtful debts:** the CA's percentage for each age band. Blank counts as 0%.
- [ ] **Cash, bank and expenses → Set-up → Normal monthly output (kg):** the CA's figure for AS 2. If you leave it blank, all kitchen overheads are shared on actual output.
- [ ] **Online shop set-up:** your UPI ID, the products that show online, cash-on-delivery ticks and the real delivery charges by PIN code.

## 3. Real masters

DEMO records are deleted at go-live. Anything entered **without** the DEMO tag stays, including customers, suppliers and items that staff created while practising.

- [ ] **Masters → Items:** every real raw material, prepared item, finished good, by-product and packaging item, with units and shelf life.
- [ ] **Masters → Packs:** the bottles and pouches, and the quantity each holds per product, with selling prices.
- [ ] **Customers and Suppliers:** at least those with a balance on the go-live date. Others can be added later from the sales and purchase screens.
- [ ] **Masters → Departments:** check the list. The starting CC001 to CC005 were a guess.
- [ ] Delete or switch off any test records that staff made by hand and that you do not want to keep.

## 4. Real users

- [ ] **Users:** every staff member is invited, in the right category, with their learning-phase end date.
- [ ] Remove the DEMO categories you do not need. "Remove demo data" and go-live remove the DEMO users.
- [ ] Every Director and the FC can sign in.

## 5. The restore drill (once, 30 minutes, a day or two before)

- [ ] Follow **Step 5** of the [Module 9 setup guide](module-9-setup-guide.md). It proves last night's backup can be loaded into a test copy.

## 6. Go live

- [ ] **Settings → Backups and keep-awake → Backup now (file for restore).** Keep the file. The Go live button asks for a good backup from the last 24 hours, and stops if there is none.
- [ ] **Settings → Training mode and go-live:** choose the go-live date, press **Go live…** and type **GO LIVE**.

This deletes every training entry and then every DEMO record. Training mode switches off. Months from the go-live month on are unlocked, in case a trainee locked one.

- [ ] If you set the Apps Script property `BOOKS_INCLUDE_DEMO` to try out the Books workbook, delete it now (Apps Script → Project Settings → Script Properties).

## 7. Opening balances, all dated on the go-live date

Get the figures from the CA. Enter each one on the go-live date.

| What | Where in the app | How |
|---|---|---|
| Partners' capital (₹30,000 received in cash, ₹10,000 from each partner) | **Accounts and journals → + New journal**, kind **Opening balance** | Cash in hand debit, each partner's capital account credit |
| Cash in hand and each bank account | **Accounts and journals → + New journal**, kind **Opening balance** | Cash or bank account debit, account 97010105 credit |
| Customers who owe the firm | **Accounts and journals → + New journal**, kind **Opening balance** | Customer receivable account (pick the customer) debit, 97010105 credit. It shows as "Earlier balance (not on an invoice)" and can be paid off from Customer receipts. |
| Suppliers the firm owes | **Accounts and journals → + New journal**, kind **Opening balance** | 97010105 debit, supplier payable account (pick the supplier) credit |
| Stock on hand | **Stock → + Opening stock** | Each item's quantity, with what it cost |
| Loans and leases already running | **Loans and leases**, tick **already running** | Balance still owed, instalments left and the next due date. Then press **Start**. |

If the second-person rule is on in Ledger settings, someone other than the person who entered an opening journal must post it.

## 8. Check the opening balances

- [ ] **Accounts and journals → Trial balance** on the go-live date: account **97010105 Opening Balance Migration Clearing** must be **nil**. If it is not, an opening figure is missing or wrong. Until it is nil, the running line shows "Opening balances are not cleared" to the FC and Directors, and the balance sheet shows a note.
- [ ] **Reports → Financial statements → Balance sheet** on the go-live date: it balances and agrees with the CA's opening figures.
- [ ] **Cash, bank and expenses:** each cash and bank balance agrees with the cash count and the bank statement.
- [ ] **Customers** and **Suppliers:** each balance agrees with the CA's list.
- [ ] **Stock:** quantities and values agree with the count.

## 9. After go-live

- [ ] Tell staff the app is live. Real numbers start at Inv/YYMM/00001, PO/YYMM/00001 and so on.
- [ ] Check the next morning that the nightly backup ran (**Settings → Backups and keep-awake**).
- [ ] Sign the spec's sign-off table (Director and FC).
- [ ] At the end of the first month, run the month-end steps in **Cash, bank and expenses**, then lock the month.
