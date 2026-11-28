-- =====================================================================
-- RUCHI BUDS APP · App background
-- File: 13_background.sql · Version 1.0 · 28-Nov-2026
--
-- What this file sets up:
--   The picture or colour behind the screens.
--   * Company background: set by a Director or the FC. Everyone sees it,
--     including on the sign-in page.
--   * My background: each person can choose their own for inside the app.
--     It follows them to any phone or computer. "Use company default"
--     removes it.
--   Forms, lists and buttons stay on their white cards; only the space
--   behind them changes.
--
-- How to run: Supabase -> SQL Editor -> New query -> paste this whole
-- file -> Run. Run it after the other numbered files. It is safe to run again.
-- Re-running 01_core_users.sql removes this file's rights, so run this
-- file again after any re-run of 01.
-- =====================================================================

-- One row per owner: 'company', or a person's app_users id.
-- No link to app_users, so a restore can replace that table freely.
create table if not exists bg_prefs (
  owner       text primary key,
  background  jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);

alter table bg_prefs enable row level security;
revoke all on bg_prefs from anon, authenticated;
grant all on bg_prefs to service_role;
-- Nobody reads the table directly; the functions below hand out what each person may see.

-- Checks a background sent from the screen and keeps only the known parts.
-- { type: 'colour', colour: '#RRGGBB' }
-- { type: 'image', image: 'data:image/jpeg;base64,...', fit: 'cover'|'tile', strength: 10..100, lum: 0..1 }
-- null or { type: 'default' } means "no background of my own".
create or replace function rb_bg_clean(p jsonb)
returns jsonb language plpgsql immutable set search_path = public as $$
declare v_type text := p->>'type'; v_str int; v_lum numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' or v_type is null or v_type = 'default' then
    return null;
  end if;
  if v_type = 'colour' then
    if coalesce(p->>'colour', '') !~ '^#[0-9A-Fa-f]{6}$' then
      raise exception 'Pick a colour such as #971B1E.';
    end if;
    return jsonb_build_object('type', 'colour', 'colour', upper(p->>'colour'));
  elsif v_type = 'image' then
    if coalesce(p->>'image', '') !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then
      raise exception 'The background must be a JPEG, PNG or WebP picture.';
    end if;
    if length(p->>'image') > 1500000 then
      raise exception 'That picture is too large. Please choose a smaller one.';
    end if;
    v_str := greatest(10, least(100, coalesce((p->>'strength')::int, 60)));
    v_lum := greatest(0, least(1, coalesce((p->>'lum')::numeric, 0.5)));
    return jsonb_build_object('type', 'image', 'image', p->>'image',
      'fit', case when p->>'fit' = 'tile' then 'tile' else 'cover' end,
      'strength', v_str, 'lum', round(v_lum, 3));
  end if;
  raise exception 'Unknown background type %.', v_type;
end $$;

-- A short description for the audit log, without the picture itself.
create or replace function rb_bg_note(p jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select case
    when p is null then null
    when p->>'type' = 'image' then (p - 'image') || jsonb_build_object('image', 'image ' || left(md5(p->>'image'), 8))
    else p end
$$;

-- The company background, for the sign-in page (readable before sign-in).
create or replace function rb_public_background()
returns jsonb language sql stable security definer set search_path = public as $$
  select background from bg_prefs where owner = 'company'
$$;

-- Everything the screens need: the company background, my own, and
-- whether I may change the company one (Directors and the FC).
create or replace function rb_my_background()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_me uuid := rb_current_user_id();
begin
  if v_me is null then
    raise exception 'You are not signed in, or your account is locked or switched off.';
  end if;
  return jsonb_build_object(
    'company', (select background from bg_prefs where owner = 'company'),
    'mine', (select background from bg_prefs where owner = v_me::text),
    'can_company', exists (select 1 from app_users u join user_categories c on c.id = u.category_id
                           where u.id = v_me and c.is_protected) and rb_has('settings.edit'));
end $$;

create or replace function rb_save_company_background(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me uuid := rb_require('settings.edit', 'change the company background');
        v_new jsonb := rb_bg_clean(p); v_old jsonb;
begin
  if not exists (select 1 from app_users u join user_categories c on c.id = u.category_id
                 where u.id = v_me and c.is_protected) then
    raise exception 'Only a Director or the FC can change the company background.';
  end if;
  select background into v_old from bg_prefs where owner = 'company';
  if v_new is null then
    delete from bg_prefs where owner = 'company';
  else
    insert into bg_prefs (owner, background, updated_at, updated_by) values ('company', v_new, now(), v_me)
    on conflict (owner) do update set background = excluded.background, updated_at = now(), updated_by = v_me;
  end if;
  perform rb_audit_write('BACKGROUND', 'bg_prefs', 'company', rb_bg_note(v_old), rb_bg_note(v_new),
                         case when v_new is null then 'Company background reset to the original' end);
  return v_new;
end $$;

create or replace function rb_save_my_background(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_me uuid := rb_current_user_id(); v_new jsonb := rb_bg_clean(p);
begin
  if v_me is null then
    raise exception 'You are not signed in, or your account is locked or switched off.';
  end if;
  if v_new is null then
    delete from bg_prefs where owner = v_me::text;
  else
    insert into bg_prefs (owner, background, updated_at, updated_by) values (v_me::text, v_new, now(), v_me)
    on conflict (owner) do update set background = excluded.background, updated_at = now(), updated_by = v_me;
  end if;
  return v_new;
end $$;

revoke execute on function rb_bg_clean(jsonb), rb_bg_note(jsonb), rb_public_background(), rb_my_background(),
  rb_save_company_background(jsonb), rb_save_my_background(jsonb) from public, anon, authenticated;
grant execute on function rb_bg_clean(jsonb), rb_bg_note(jsonb), rb_public_background(), rb_my_background(),
  rb_save_company_background(jsonb), rb_save_my_background(jsonb) to service_role;
grant execute on function rb_public_background() to anon, authenticated;
grant execute on function rb_my_background(), rb_save_company_background(jsonb), rb_save_my_background(jsonb)
  to authenticated;
