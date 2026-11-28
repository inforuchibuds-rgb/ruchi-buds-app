# Ruchi Buds app: buttons on every screen

Version 1.3 · 28-Nov-2026

**New in 1.3:** the running line settings have moved off the yellow strip (no more ⚙) into the menu under your initials, and Directors and the FC can now write the company's own messages on the running line. To switch this on, run `sql/14_running_line.sql` once in the Supabase SQL Editor (it is safe to run again), then reload the app. The other files do not need to be run again for this. Whenever you run all the files again later, run `14_running_line.sql` last, because file 01 resets who may use each database function.

## How to install

1. Merge the pull request.
2. In Supabase **SQL Editor**, run these files again, one after the other, in this order: `01_core_users.sql`, `02_masters.sql`, `03_purchases.sql`, `04_stock_production.sql`, `05_sales_invoices.sql`, `06_cash_bank.sql`, `07_loans_leases.sql`, `08_reports.sql`, `09_backup.sql`, `10_shop.sql` (and `11_fallback.sql` if you have installed the emergency fallback), then `13_background.sql`, then `14_running_line.sql`. Each should end with **Success. No rows returned**. File 01 adds the automatic sign-out setting, and file 08 adds Quick search. The other files must follow because each one puts back its own rules after the earlier file. If `10_shop.sql` is left out, the online shop page and the Online shop orders screen stop working.
3. Reload the app. On a computer press **Ctrl + Shift + R**. On a phone close the app fully and open it again.

The buttons work as soon as the app is reloaded. Quick search and the sign-out setting need step 2.

## The buttons

| Button | Where | What it does |
|---|---|---|
| **‹ Back** | Top left of every screen | Goes to the screen you were on before. If the app was just opened, it goes up one level: from a record (for example a purchase) to its list, and from a list to Home. Useful in the installed phone app, which has no browser Back button. |
| **‹ Purchases**, **‹ Sales** … | Next to Back, on a single record | Goes straight to that list. |
| **⌂ Home** | Top left of every screen | The home menu. Tapping the Ruchi Buds logo does the same. |
| **⟳ Refresh** | Right of the screen title | Loads the figures again without leaving the screen. |
| **🖨 Print** | Right of the screen title | Prints what is on the screen. Lists print every row that passes your filters, not only the first page. Buttons are left off the paper. |
| **⬇ Excel** | Right of the screen title | Downloads every list and table on the screen (or in the open window) into one Excel file, one sheet each. It uses the filters you have set. This replaces the separate **Download to Excel** buttons the lists used to have. Pop-up windows (such as a supplier ledger) and the financial statements keep their own, because they shape the file differently. |
| **? Help** | Right of the screen title | A short note on what the screen is for and how to use it. |
| **✕** | Top right of every pop-up window | Closes the window without saving. **Esc** on a keyboard does the same. |
| **🔍 Search** | Top bar | Finds an invoice, purchase, journal, customer or supplier by its number, name or phone. Tap a result to open it. Each person only sees results from the screens they may open. Keyboard: **Ctrl + K**. |
| **🙈 Hide** | Top bar | Blurs the whole screen so people nearby cannot read it. Tap or click anywhere (or press any key) to show it again. Keyboard: **Ctrl + Shift + H**. The screen also hides by itself after 3 minutes without use, and when you switch to another app. |
| **Sign out** | Top bar | Signs out now. The app also signs out by itself after **30 minutes** without use. Change this in **Settings → Sign out automatically after this many minutes** (0 means never, up to 480). |

On a phone, Search and Hide show only their icons (🔍 and 🙈) to save space, and so do Refresh, Print, Excel and Help (⟳ 🖨 ⬇ ?).

## The same layout on every screen

Every screen's heading has two rows, in the same order everywhere:

1. **‹ Back**, **⌂ Home** and the screen's title on the left; **⟳ Refresh**, **🖨 Print**, **⬇ Excel** and **? Help** on the right.
2. The screen's own buttons, such as **+ New order (PO)**, **+ Add supplier** or **Reverse batch**. Screens with none skip this row.

Below that come the screen's tabs (if any), and then each tab's own filters and buttons. On a phone the title moves under the Back and Home row so nothing is squeezed.

## The running line on the yellow strip

The yellow strip under the top bar is a running line. It can show:

| Notice | Who sees it |
|---|---|
| **Training mode** | Everyone, until go-live |
| **Entries waiting for approval**: journals, direct purchases, expenses, sales returns, stock write-offs | People with the **Approve** tick on that screen |
| **Customers with overdue invoices** (how many, and how much) | People with **See money totals** and the Invoices, Receipts or Customers screen |
| **Supplier bills past their credit days** | People who can open Purchases |
| **Prepared stock past its shelf life** | People who can open Stock or Production |
| **Backup warnings**: the last backup failed, or none has worked for 36 hours | People who can open Settings |
| **Online shop**: UPI payments to check, orders to pack or dispatch, cash on delivery to collect | People who can open the Online shop |
| **Company messages**: the firm's own messages, written in Settings → Running line | Everyone, or only the categories chosen for that message |

Directors and the FC have every right, so they see every notice. The Accountant and other users see the notices their category's ticks allow (Users → Categories and access).

**Choosing what you see.** Tap your initials at the top right (for example **DS ▾**) and choose **Running line**. People who can open Settings also find it under **Settings → Running line → Choose what I see**. Untick any notice you do not want, or untick **Show the running line** to hide the strip altogether. The choice is kept on that phone or computer, for that user. The same menu under your initials also has **Change my password**, and on a phone it also holds **Sign out**, so the top bar fits the screen.

**Company messages.** Directors and the FC (and anyone given the new **Company messages** right in Users → Categories and access) write these in **Settings → Running line**. Press **+ Add a message** and fill in:

- **Message**: up to 200 characters.
- **Link** (optional): a web address starting with `https://`, which opens in a new tab, or a screen of the app such as `#/invoices`.
- **First day** and **Last day**: the message runs from the first day to the last day. Leave the last day blank to run it until you stop it. A first day in the future plans it ahead.
- **Who sees it**: everyone, or only the categories you tick.
- **Must show**: tick this for a message nobody can switch off. It runs in bold even for people who have unticked company messages or the whole running line.

Each message in the list has **Change**, **Stop** (takes it off the strip at once; save it again with Change to run it again) and **✕** (remove for good). Every change is in the audit log.

Tap an underlined notice to go to its screen. The line stops while the mouse is over it or a finger is on it. If the phone or computer is set to reduce motion, the notices stand still instead. When there is nothing to say, the strip disappears. Alerts are checked again every 5 minutes, or straight away after you save your choice.

## Test checklist

- [ ] Open Purchases, then a purchase. **‹ Back** returns to the list, and **⌂ Home** goes to the home menu.
- [ ] On a phone (installed app), open a purchase, close the app, then open it again on that purchase. Press **‹ Back** twice: purchase → list → Home.
- [ ] Open **+ New journal** and press **✕**. The window closes and nothing is saved. Do it again with **Esc**.
- [ ] Press **🙈 Hide**. The screen blurs. Tap it and the screen shows again.
- [ ] Leave the app untouched for 3 minutes. It hides itself.
- [ ] In **Accounts → Journals**, press **⟳ Refresh**, **? Help** and **⬇ Excel**. The list reloads, a help note opens, and an Excel file downloads.
- [ ] Press **🖨 Print** on a long list. Every row is on the paper, and no buttons are.
- [ ] Open Purchases, Suppliers, Customers and a production batch. On each, Back, Home and the title are on the first row with Refresh, Print, Excel and Help on the right, and the screen's own buttons are on the second row. Try the same on a phone.
- [ ] Watch the yellow strip: the training notice and any alerts run across it, with no ⚙ at the end. Put the mouse on it and it stops. Tap your initials at the top right, choose **Running line**, untick one notice and Save: it no longer appears.
- [ ] Tap your initials again: the menu shows **Running line** and **Change my password**. Tap elsewhere and it closes. Try it on a phone too.
- [ ] In **Settings → Running line**, add a message for everyone with a web link. It runs on the strip; tapping it opens the page in a new tab.
- [ ] Add a message only for **Staff**, and one with **Must show** ticked. Sign in as a Staff user: both run. Sign in as the Accountant: only the Must show one runs (if it is for everyone).
- [ ] As the Staff user, untick **Show the running line**: the Must show message still runs.
- [ ] Press **Stop** on a message: it leaves the strip at once and shows **Stopped** in the list. Press **✕** on it: it is gone, and the Audit log shows who removed it.
- [ ] Add a message with a first day next week: the list says **Starts** with that date, and it does not run yet.
- [ ] Sign in as a Staff user: only the notices their ticks allow appear.
- [ ] Press **🔍 Search** and type an invoice number. Tap the result and the invoice opens. Try a supplier's name, then a journal number.
- [ ] Sign in as someone without Accounts access. Search does not show journals.
- [ ] **Settings**: set automatic sign-out to 1 minute and save. Leave the app for a minute and it signs out with a note. Set it back to 30.
