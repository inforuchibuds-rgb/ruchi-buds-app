# Ruchi Buds app: Training copy setup guide

Version 1.0 · 28-Nov-2026 · Training copy (practice at any time, also after go-live)

This takes about 30 minutes, once. You make a second free Supabase project, paste the SQL files into it, add two lines to `config.js` and update the Apps Script. Nothing in the real books changes.

## What the training copy gives you

- **A separate copy of the app where anyone can practise**, at any time, also long after go-live. It holds the DEMO data of every module: customers, suppliers, purchases, batches, invoices, expenses, loans and shop orders. Nothing entered there can reach the real books, reports, backups or the Sheets copy.
- **🎓 Training** on the top bar of every screen. One tap opens the training copy. Inside, the top bar turns brown-orange, an **orange TRAINING strip** shows on every screen, and the same button says **↩ Real books**.
- **Its own sign-in.** The first time someone opens the training copy, they set a training password with **First time here?**. The browser then keeps both sign-ins, so switching is one tap each way. Signing out of either signs out of both.
- **Clear my practice** (on the orange strip, for everyone): deletes everything that person entered in the training copy. Other people's practice and the DEMO records stay.
- **Manage…** (on the orange strip, Directors and the FC only):
  - **Reset training copy** (type RESET): deletes everyone's practice and puts every record back to the fresh start. People and their training passwords stay.
  - **Make this the fresh start** (type FRESH START): the training copy as it is now becomes what Reset goes back to. Use it after you set up practice records you want every new joiner to start from.
- **New staff can practise from day one.** Every hour the Apps Script copies the real app's users and categories, with their ticks, into the training copy. Add a person in the real app, and within the hour they can open Training and set their training password.
- **Printing** from the training copy puts **TRAINING COPY · NOT A REAL DOCUMENT** across every page.

## Decisions built in (please check them)

| Topic | What the app does | Why |
|---|---|---|
| Where it lives | A second free Supabase project, which is also the test copy for the module 9 restore drill. | The free plan allows two projects. Real books and practice can never mix. |
| What is in it | DEMO data only. No real figures, customers or suppliers. | Trainees practise without seeing real figures. |
| Who can enter | Everyone with a login in the real app, with the same category and ticks. Directors and the FC have full access there too. | Same screens and rights as their real work. |
| Clear my practice | Deletes the rows the person made. Changes they made to a DEMO record (for example receiving a DEMO order) stay until a Reset. | The training copy records who made each row, not who changed it. |
| Reset | Directors and the FC only, typed RESET. No automatic reset. | You decide when everyone starts again. |
| People | Kept in step with the real app every hour. Someone switched off in the real app is switched off here too. People added only in the training copy are switched off at the next copy. | Add staff in the real app only. |
| Go live and Remove demo data | Refused in the training copy. | It stays a practice copy for good. |
| Restore drill | Still runs in this project. The Apps Script puts the training data back straight after its check. | Real data never stays in the training copy. |
| Keep-awake | The daily ping also wakes the training copy. | Free projects pause after 7 quiet days. |

## Step 1. Make the training project (10 minutes)

The free plan allows two projects: the real one and this one.

- **If you have no test project yet**, go on to point 1 below.
- **If you made `ruchi-buds-test` for the restore drill**, delete it first. It may hold a copy of the real data from the drill. In Supabase, open **ruchi-buds-test** and check the name at the top of the screen. Then go to **Project Settings → General → Delete project**. Never delete **the real project**.

1. At [supabase.com/dashboard](https://supabase.com/dashboard), press **New project**. Name it **ruchi-buds-training** and choose the **Mumbai** region. Keep its database password somewhere safe.
2. In the new project, go to **Authentication → Sign In / Providers → Email** and switch **Confirm email** OFF, as you did for the real project in module 1.
3. Open the new project's **SQL Editor**. Run each SQL file in a new query, in number order: `sql/01_core_users.sql` to the last one (`sql/13_background.sql` at the moment), including `sql/12_training.sql`.
4. Still in the **training** project's SQL Editor, run this one line:
   `select rb_mark_training_copy();`
   It answers **This database is now the training copy**. It refuses to run in a database that has real entries or where someone has signed in, so it cannot harm the real project.
5. Go to **Project Settings → API Keys**. Copy the training project's **Project URL**, its **publishable** key (`sb_publishable_…`) and its **secret** key (`sb_secret_…`).

## Step 2. The real project (2 minutes)

In the **real** project's SQL Editor, run `sql/12_training.sql` once. It changes nothing in the real books. It only lets the app ask "is this the training copy?" and lets the Apps Script read the user list.

## Step 3. config.js (3 minutes)

On GitHub, open `config.js`, press the ✏️ pencil, and fill in the two training lines:

```
  TRAINING_SUPABASE_URL: 'https://xxxxxxxx.supabase.co',
  TRAINING_SUPABASE_ANON_KEY: 'sb_publishable_…'
```

Use the **training** project's URL and **publishable** key. Both are public, like the real ones. Never put a secret key here. Press **Commit changes**. GitHub Pages updates the app within a few minutes. You can also post the two values in the project chat and Claude will make the change.

## Step 4. Apps Script (10 minutes)

1. Open the Apps Script project. Replace the whole of `Code.gs` with `apps-script/Code.gs` from the repository (version 1.5) and press **Save**.
2. **Project Settings → Script Properties**: set (or change, if you had a test project):
   - `TEST_SUPABASE_URL` = the **training** project's URL;
   - `TEST_SUPABASE_SERVICE_KEY` = the **training** project's secret key.
3. In the Editor, choose **setupTriggers** and press **Run**. This adds the hourly user copy.
4. Choose **syncTrainingUsers** and press **Run**. The log says how many users were added.
5. Choose **keepAwake** and press **Run**. The log says that both databases are awake.

## Step 5. Try it (5 minutes)

Tick the lines in `docs/training-copy-test-checklist.md`.

## If something goes wrong

- **No Training button**: `config.js` still has `PASTE_…` in it, or GitHub Pages has not updated yet. Wait a few minutes and reload. Until it is set up, only Directors and the FC see the button, and it shows these steps.
- **"Training copy not ready"**: the training address in `config.js` is not a training copy. Check that it is the training project's URL, and that `select rb_mark_training_copy();` was run there.
- **"This email has not been invited yet"** on the training sign-in page: the user list has not been copied yet. Run **syncTrainingUsers** in the Apps Script, or wait for the hourly copy.
- **Someone forgot their training password**: a Director or the FC opens Training → **Users** and gives a temporary one, as in the real app.
- **After a later update**: run the new SQL files in the training project too, in order, then `sql/12_training.sql` once more (it gives any new tables the "who made it" column). Then, if you want the new DEMO records in the fresh start, press **Manage… → Make this the fresh start**.

## Files

| File | What it is | Where it goes |
|---|---|---|
| `sql/12_training.sql` | The training copy's database functions | Both projects' SQL Editors (steps 1 and 2) |
| `training.js` | The Training button, the orange strip, Clear my practice and Manage | Already in the repository, served by GitHub Pages |
| `config.js` | Version 1.1: two new lines for the training project | Fill in on GitHub (step 3) |
| `index.html`, `ruchi.css` | Updated (loads training.js; the orange strip and the print mark) | Served by GitHub Pages |
| `apps-script/Code.gs` | Version 1.5: syncTrainingUsers, keep-awake for both, and the drill puts the training data back | Google Apps Script (step 4) |
| `docs/training-copy-test-checklist.md` | What to tick | Read and tick |
