# Super users and who can see Users and privileges

Version 1.0 · 29-Nov-2026 · goes with sql/01 version 1.3 and users.js version 1.3

## What this adds

- **Super user** is a mark on chosen Directors or the FC. A super user always has full access, and nobody can restrict them.
- **Only a super user** can stop a Director or the FC seeing **Users and privileges**. When this is switched off, that person:
  - does not see the Users screen or its tile on the home screen;
  - cannot read the tick grid, and does not see lines about users, ticks, passwords or super users in the Audit log;
  - cannot add or change users, change ticks, unlock accounts, give temporary passwords or approve password resets.
  - Everything else stays full for them: accounts, reports, settings, go-live, backups and so on.
- **Other staff** work as before. To stop them seeing Users, untick **Users > View** on their category, or open the person and use **Change this person's ticks**. Only Director, FC and Accountant have it by default.
- Since this change, the tick grid can only be read by people with Users > View, even outside the screens.

## Safety rules

1. Nobody can change their own access, or remove their own super-user mark.
2. There is always at least one super user. The last one cannot be removed.
3. Making someone a super user, or removing the mark, needs a **second super user** to approve, on the **Super users** tab. The person whose mark is being removed may approve it themselves. While there is only one super user, they can add the second one straight away.
4. A super user must be a Director or the FC. To move a super user to another category, or to switch them off, remove the mark first.
5. A temporary password for a super user only works after **another super user** approves it.
6. Every change goes into the Audit log.

Two super users are strongly suggested, so each can approve the other's password reset.

## Installing

1. Supabase → SQL Editor. Run **sql/01** to **sql/11** in order, then **sql/13_background.sql**, as usual. Running 01 or 02 again resets the function permissions, so the later files must follow.
2. **The first super user.** If there is no super user yet, sql/01 marks DS (info.ruchibuds@gmail.com) as the first one.
3. **Choose other super users.** DS signs in, opens **Users**, taps the person (a Director or the FC) and taps **Make super user**. The second one is added straight away. From the third on, another super user approves on the **Super users** tab.

   Or set them in the SQL Editor (change the emails to the real ones):

   ```sql
   update app_users set is_super_user = true, users_access_off = false
   where lower(email) in ('first.person@example.com', 'second.person@example.com')
     and category_id in (select id from user_categories where is_protected);
   ```

## Using it

- **Stop a Director or the FC seeing Users and privileges:** as a super user, go to Users, tap the person, then tap **Stop them seeing Users and privileges** and **Yes**. Their name shows **No Users access**. The database blocks it straight away. The Users tile disappears the next time they sign in.
- **Give it back:** tap the person, then tap **Let them see Users and privileges**.
- **See who is restricted:** use the **Super users** tab.

## If the only super user is locked out

If the only super user forgot their password and no other super user exists:

- **The account is fine, only the password is lost:** a Director or the FC gives a temporary password as usual. Because the target is a super user, another super user must approve it, and there is none. So mark a second super user in the SQL Editor (step 3 above), then that person approves the reset.
- **The person has left the firm:** in the SQL Editor, mark the new super user first, then remove the old mark:

  ```sql
  update app_users set is_super_user = true, users_access_off = false
  where lower(email) = 'new.person@example.com';
  update app_users set is_super_user = false
  where lower(email) = 'old.person@example.com';
  ```

Only the owner of the Supabase account can do this, because it needs the Supabase dashboard.

## Test checklist

- [ ] After installing, Users → Super users tab shows DS as super user.
- [ ] DS marks a second Director or the FC as super user. It works straight away.
- [ ] DS taps a third Director → **Stop them seeing Users and privileges**. The list shows **No Users access**.
- [ ] That Director signs in. There is no Users tile, and typing `#/users` says "You do not have access to that screen". Other screens still work.
- [ ] As that Director, the Audit log shows no lines about users.
- [ ] A Director who is not a super user opens a Director and sees no Stop/Make super user buttons.
- [ ] DS tries to remove their own mark. There is no button for it.
- [ ] Super user A asks to remove super user B's mark. Request shows on the Super users tab. B or another super user approves.
- [ ] DS gives the restricted Director access back.
