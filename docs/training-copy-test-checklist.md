# Ruchi Buds app: Training copy test checklist

Version 1.0 · 28-Nov-2026

Tick each line on the real app after the setup guide. You need DS's login, one staff login (or a new staff member) and a phone.

## A. Getting in

- [ ] In the real app, the top bar shows **🎓 Training** on every screen.
- [ ] Tap it. The page reloads on **Sign in to the training copy**, with the orange **TRAINING COPY** strip and **‹ Back to real books**.
- [ ] **First time here?** Set a training password with DS's email. You land on Home.
- [ ] The top bar is brown-orange, the orange **TRAINING · not the real books** strip shows, and the button says **↩ Real books**.
- [ ] Open **Sales**, **Purchases** and **Reports**. The strip shows on each, and the DEMO records are there.
- [ ] Tap **↩ Real books**. You are back on the real Home, still signed in, with no orange strip.
- [ ] Tap **🎓 Training** again. You go straight in, with no second sign-in.

## B. Practising and clearing

- [ ] In training, make a sale to a walk-in customer and add a customer.
- [ ] Sign in to training on the phone as the staff member (First time here? the first time). Make one sale too.
- [ ] As DS, press **Clear my practice**. It says how many rows will go. Press **Yes**. Your sale and customer are gone. The staff member's sale and the DEMO invoices stay.
- [ ] Print any screen in training (or Print preview). **TRAINING COPY · NOT A REAL DOCUMENT** runs across the page.

## C. Reset and fresh start (Directors and the FC)

- [ ] As the staff member, there is no **Manage…** button on the strip.
- [ ] As DS, **Manage…** shows when the fresh start was saved and when users were last copied.
- [ ] **Reset training copy…**, type RESET. Everyone's practice is gone and the DEMO records are as at the start. DS and the staff member can still sign in.
- [ ] **Make this the fresh start…**, type FRESH START. Make a sale, then Reset. The sale is gone and everything else is as when you saved the fresh start.
- [ ] In training, **Settings → Go live** is refused with "This is the training copy".

## D. People

- [ ] In the **real** app, add a new staff member. In the Apps Script, run **syncTrainingUsers** (or wait up to an hour). The log says 1 added.
- [ ] The new person opens Training, uses **First time here?** and gets in, with the same screens as in the real app.
- [ ] In the real app, switch the person off. After the next copy, they cannot sign in to training either.

## E. Signing out and the real books

- [ ] In training, press **Sign out**. Then **‹ Back to real books**. The real app asks you to sign in too.
- [ ] In the real app, the reports, the trial balance and the backups show none of the training entries.
- [ ] In the Apps Script, run **restoreDrill**. It passes, and the log says the training copy was put back. Your practice entries are still there.
