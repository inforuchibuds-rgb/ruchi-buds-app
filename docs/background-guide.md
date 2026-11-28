# App background

You can change the colour or picture behind the screens. Forms, lists and buttons stay on their white cards. Only the space behind them changes. The maroon top bar, the yellow running line and the Training strip stay as they are.

## Install (once)

1. Supabase → SQL Editor → New query → paste the whole of `sql/12_background.sql` → **Run**.
2. Re-running `sql/01_core_users.sql` removes this file's rights. Whenever you re-run 01 (and the files after it), run 12 again at the end.

Until the file is run, the app looks as before and Settings shows a note asking for it.

## Company background (Directors and the FC)

Settings → **Background** → **Change the company background…**

- **Colour:** tap one of the brand colours (Ruchi Red, Ruchi Yellow, White, Leaf Green, Warm Cream, Deep Brown, Terracotta) or **Custom** for any colour.
- **Picture:** **Choose a picture…** (JPEG, PNG or WebP). It is made smaller automatically (at most 1600 pixels a side) so the app stays quick on phones.
  - **Show the picture:** *Fill the screen* or *Repeat as tiles*.
  - **How strong it looks:** lower makes the picture fainter, so text is easier to read.
- **Original** brings back the standard look: a red sign-in page and cream screens.
- The preview shows the result, and the screen behind changes as you choose. **Cancel** puts the old one back.

Everyone sees the company background, and it also shows behind the sign-in page. Each change is written to the audit log. The log keeps a short fingerprint of the picture, not the picture itself.

## My own background (everyone)

Home → **Background**, or Settings → **Change my own background…**

Only you see it, inside the app, on any phone or computer you sign in on. **Company default** goes back to the company background. The sign-in page always shows the company background, because nobody is signed in yet.

## Keeping text readable

- Headings, tabs and loose hints get a light panel on any background.
- On a light colour or a light picture, the sign-in page puts the word mark on a red panel.
- Printing ignores the background.

## Training copy

The training copy has its own database, so its background is set separately there.
