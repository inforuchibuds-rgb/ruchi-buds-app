-- =====================================================================
-- RUCHI BUDS APP · Running line: company messages
-- File: 12_running_line.sql · Version 1.0 · 28-Nov-2026
--
-- What this file sets up:
--   Messages that Directors and the FC write themselves for the yellow
--   running line under the top bar. Each message has its text, an
--   optional link, a first and last day, who sees it (everyone or
--   chosen categories) and a "Must show" tick that staff cannot switch
--   off. Every change is in the audit log.
--
-- Needs: 01_core_users.sql. Run after it (and after 09_backup.sql if
-- you use backups; the new table is then backed up like any other).
--
-- How to run: Supabase -> SQL Editor -> New query -> paste this whole
-- file -> Run. It is safe to run again; nothing is lost on a re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Table
-- ---------------------------------------------------------------------
create table if not exists ticker_messages (
  id          bigserial primary key,
  message     text not null check (length(btrim(message)) between 1 and 200),
  link        text check (link is null or link ~* '^(https?://|#/)'),
  starts_on   date not null,
  ends_on     date check (ends_on is null or ends_on >= starts_on),
  -- Category ids that see it. Empty = everyone.
  audience    smallint[] not null default '{}',
  must_show   boolean not null default false,
  -- Set by Stop: the message comes off the line at once. Saving it again clears this.
  stopped_at  timestamptz,
  created_at  timestamptz not null default now(),
  created_by  uuid references app_users(id),
  updated_at  timestamptz,
  updated_by  uuid references app_users(id)
);

alter table ticker_messages add column if not exists stopped_at timestamptz;

-- ---------------------------------------------------------------------
-- 2. New right: write company messages. Directors and the FC always
--    have every right; no other category gets it by default.
-- ---------------------------------------------------------------------
insert into powers (code, name, description, sort) values
  ('running_line', 'Company messages', 'Write, change and remove the company''s own messages on the running line', 115)
on conflict (code) do update set name = excluded.name, description = excluded.description, sort = excluded.sort;
insert into permissions (code, kind, power_code, sort) values ('power.running_line', 'power', 'running_line', 10115)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------
-- 3. Functions
-- ---------------------------------------------------------------------

-- Today in India (the database clock runs on UTC).
create or replace function rb_today_in()
returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- The messages the signed-in person should see today.
create or replace function rb_ticker_messages_now()
returns table (id bigint, message text, link text, must_show boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.message, m.link, m.must_show
  from ticker_messages m
  join app_users u on u.id = rb_current_user_id()
  where m.starts_on <= rb_today_in()
    and (m.ends_on is null or m.ends_on >= rb_today_in())
    and m.stopped_at is null
    and (cardinality(m.audience) = 0 or u.category_id = any (m.audience))
  order by m.must_show desc, m.starts_on desc, m.id desc
$$;

-- Add (no id) or change (with id) a message.
-- p: { id, message, link, starts_on, ends_on, audience: [category ids], must_show }
create or replace function rb_save_ticker_message(p jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := rb_require('power.running_line', 'write company messages on the running line');
  v_id bigint := nullif(p->>'id', '')::bigint;
  v_msg text := btrim(coalesce(p->>'message', ''));
  v_link text := nullif(btrim(coalesce(p->>'link', '')), '');
  v_from date := coalesce(nullif(p->>'starts_on', '')::date, rb_today_in());
  v_to date := nullif(p->>'ends_on', '')::date;
  v_aud smallint[] := coalesce((select array_agg(distinct x::smallint) from jsonb_array_elements_text(coalesce(p->'audience', '[]'::jsonb)) x), '{}');
begin
  if v_msg = '' then raise exception 'Write the message first.'; end if;
  if length(v_msg) > 200 then raise exception 'Keep the message to 200 characters or fewer (it is %).', length(v_msg); end if;
  if v_link is not null and v_link !~* '^(https?://|#/)' then
    raise exception 'The link must be a web address starting with https:// (or a screen of this app starting with #/).';
  end if;
  if v_to is not null and v_to < v_from then raise exception 'The last day cannot be before the first day.'; end if;
  if exists (select 1 from unnest(v_aud) a where a not in (select c.id from user_categories c)) then
    raise exception 'One of the chosen categories no longer exists. Open the message again.';
  end if;
  if v_id is null then
    insert into ticker_messages (message, link, starts_on, ends_on, audience, must_show, created_by)
    values (v_msg, v_link, v_from, v_to, v_aud, coalesce((p->>'must_show')::boolean, false), v_me)
    returning id into v_id;
  else
    update ticker_messages set message = v_msg, link = v_link, starts_on = v_from, ends_on = v_to, audience = v_aud,
           must_show = coalesce((p->>'must_show')::boolean, false), stopped_at = null, updated_at = now(), updated_by = v_me
    where id = v_id;
    if not found then raise exception 'That message has been removed. Refresh the screen.'; end if;
  end if;
  return v_id;
end $$;

-- Take a message off the line now (it stays in the list as stopped).
create or replace function rb_end_ticker_message(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := rb_require('power.running_line', 'stop company messages');
begin
  update ticker_messages set stopped_at = now(), updated_at = now(), updated_by = v_me where id = p_id;
  if not found then raise exception 'That message has been removed. Refresh the screen.'; end if;
end $$;

-- Remove a message for good (the audit log keeps a copy).
create or replace function rb_delete_ticker_message(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := rb_require('power.running_line', 'remove company messages');
begin
  delete from ticker_messages where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- 4. Audit and access
-- ---------------------------------------------------------------------
drop trigger if exists rb_audit on ticker_messages;
create trigger rb_audit after insert or update or delete on ticker_messages
  for each row execute function rb_audit_trigger();

alter table ticker_messages enable row level security;
revoke all on ticker_messages from anon, authenticated;
grant select on ticker_messages to authenticated;
grant all on ticker_messages to service_role;
revoke all on sequence ticker_messages_id_seq from anon, authenticated;
-- The full list (including planned and ended messages) is for the people
-- who write them. Everyone else gets today's messages through
-- rb_ticker_messages_now().
drop policy if exists rb_read on ticker_messages;
create policy rb_read on ticker_messages for select to authenticated using (rb_has('power.running_line'));

revoke execute on function rb_ticker_messages_now(), rb_save_ticker_message(jsonb),
  rb_end_ticker_message(bigint), rb_delete_ticker_message(bigint) from public, anon;
grant execute on function rb_ticker_messages_now(), rb_save_ticker_message(jsonb),
  rb_end_ticker_message(bigint), rb_delete_ticker_message(bigint), rb_today_in() to authenticated;
