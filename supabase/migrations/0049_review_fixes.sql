-- Fixes from the code review. Safe to re-run.

-- 1. Training ticked by hand (0048) survives re-uploading that week: an upload
--    replaces only the check-ins that came from a file.
alter table public.training_attendance add column if not exists manual boolean not null default false;

create or replace function public.apply_training(p_days date[], p_rows jsonb, p_aliases jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not public.is_admin() then
    raise exception 'Only managers can upload training.';
  end if;
  insert into public.player_aliases (alias, player_id)
  select a.alias, a.player_id
  from jsonb_to_recordset(coalesce(p_aliases, '[]')) as a(alias text, player_id int)
  where a.alias <> '' and exists (select 1 from public.players p where p.id = a.player_id)
  on conflict (alias) do update set player_id = excluded.player_id;
  delete from public.training_attendance
  where trained_on = any (coalesce(p_days, '{}')) and not manual;
  insert into public.training_attendance (player_id, trained_on, session)
  select distinct r.player_id, r.trained_on, coalesce(r.session, 1)::smallint
  from jsonb_to_recordset(coalesce(p_rows, '[]')) as r(player_id int, trained_on date, session int)
  where r.trained_on = any (coalesce(p_days, '{}'))
    and coalesce(r.session, 1) between 1 and 9
    and exists (select 1 from public.players p where p.id = r.player_id)
  on conflict do nothing; -- a session ticked by hand stays
  get diagnostics v_count = row_count;
  insert into public.upload_log (kind) values ('training');
  return v_count;
end;
$$;
revoke execute on function public.apply_training(date[], jsonb, jsonb) from public, anon;
grant execute on function public.apply_training(date[], jsonb, jsonb) to authenticated;

create or replace function public.set_training_session(p_player int, p_day date, p_session int, p_trained boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only managers can change training.';
  end if;
  if p_session not between 1 and 9 then
    raise exception 'That isn''t a training session.';
  end if;
  if p_trained then
    insert into public.training_attendance (player_id, trained_on, session, manual)
    values (p_player, p_day, p_session, true)
    on conflict (player_id, trained_on, session) do update set manual = true;
  else
    delete from public.training_attendance
    where player_id = p_player and trained_on = p_day and session = p_session;
  end if;
end;
$$;
revoke execute on function public.set_training_session(int, date, int, boolean) from public, anon;
grant execute on function public.set_training_session(int, date, int, boolean) to authenticated;

-- 2. A manager's flag that has run out (its back-by day has come) no longer
--    blocks a Pitchero flag for that player.
create or replace function public.apply_pitchero_availability(p_flags jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  if not public.is_admin() then
    raise exception 'Only managers can upload availability.';
  end if;
  delete from public.player_status where source = 'pitchero';
  delete from public.player_status
  where source = 'manager'
    and back_by is not null
    and back_by <= (now() at time zone 'Europe/London')::date;
  insert into public.player_status (player_id, status, note, back_by, set_at, set_by, source)
  select f.player_id, f.status, left(f.note, 80), f.back_by, now(), auth.uid(), 'pitchero'
  from jsonb_to_recordset(coalesce(p_flags, '[]')) as f(player_id int, status text, note text, back_by date)
  where f.status in ('doubtful', 'out')
    and exists (select 1 from public.players p where p.id = f.player_id)
  on conflict (player_id) do nothing; -- a manager's own flag stays
  get diagnostics v_count = row_count;
  insert into public.upload_log (kind) values ('availability');
  return v_count;
end;
$$;
revoke execute on function public.apply_pitchero_availability(jsonb) from public, anon;
grant execute on function public.apply_pitchero_availability(jsonb) to authenticated;
