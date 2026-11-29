-- Hand-made match changes are kept when England Hockey syncs (0050).
-- Before, a manager's goals or cards for a player England Hockey lists were
-- overwritten by the next sync, a player a manager added who has an England
-- Hockey id was removed (with their player of the match), and a player a
-- manager took off came back. Now:
--   * a line a manager adds or changes (goals, cards) is marked edited, and the
--     sync leaves it as it is;
--   * a player a manager takes off is remembered, and the sync doesn't put
--     them back;
--   * player of the match is never removed by the sync.
-- reset_match_edits() hands a match back to England Hockey. Safe to re-run.

alter table public.performances add column if not exists edited boolean not null default false;

create table if not exists public.performances_removed (
  fixture_id int not null references public.fixtures (id) on delete cascade,
  player_id int not null references public.players (id) on delete cascade,
  primary key (fixture_id, player_id)
);
alter table public.performances_removed enable row level security;
revoke all on public.performances_removed from anon, authenticated;
grant select on public.performances_removed to authenticated;
drop policy if exists performances_removed_admin_read on public.performances_removed;
create policy performances_removed_admin_read on public.performances_removed for select to authenticated
  using (public.is_admin());

create or replace function public.save_match_stats(
  p_fixture_id int,
  p_goals_for int,
  p_goals_against int,
  p_stats jsonb,
  p_complete boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fixture public.fixtures;
  v_player_ids int[];
begin
  perform public.require_admin();
  select * into v_fixture from public.fixtures where id = p_fixture_id for update;
  if not found then
    raise exception 'Fixture not found.';
  end if;

  if p_goals_for is not null and p_goals_against is not null then
    if (p_goals_for, p_goals_against) is distinct from (v_fixture.goals_for, v_fixture.goals_against) then
      update public.fixtures
      set goals_for = p_goals_for, goals_against = p_goals_against, score_overridden = true
      where id = p_fixture_id;
    end if;
  elsif p_goals_for is null and p_goals_against is null and v_fixture.score_overridden then
    update public.fixtures set score_overridden = false where id = p_fixture_id;
  end if;

  v_player_ids := array(select (s ->> 'player_id')::int from jsonb_array_elements(coalesce(p_stats, '[]')) s);

  -- Taken off by hand: remember it, so the sync doesn't put them back.
  insert into public.performances_removed (fixture_id, player_id)
  select pf.fixture_id, pf.player_id from public.performances pf
  where pf.fixture_id = p_fixture_id and not (pf.player_id = any (v_player_ids))
  on conflict do nothing;
  delete from public.performances
  where fixture_id = p_fixture_id and not (player_id = any (v_player_ids));
  -- Put back by hand: no longer removed.
  delete from public.performances_removed
  where fixture_id = p_fixture_id and player_id = any (v_player_ids);

  -- A line that's new, or whose goals or cards changed, is the manager's now.
  insert into public.performances as t (
    fixture_id, player_id, goals, assists, green_cards, yellow_cards, red_cards, player_of_match, edited
  )
  select
    p_fixture_id,
    (s ->> 'player_id')::int,
    coalesce((s ->> 'goals')::int, 0),
    coalesce((s ->> 'assists')::int, 0),
    coalesce((s ->> 'green_cards')::int, 0),
    coalesce((s ->> 'yellow_cards')::int, 0),
    coalesce((s ->> 'red_cards')::int, 0),
    coalesce((s ->> 'player_of_match')::boolean, false),
    true
  from jsonb_array_elements(coalesce(p_stats, '[]')) s
  on conflict (player_id, fixture_id) do update set
    goals = excluded.goals,
    assists = excluded.assists,
    green_cards = excluded.green_cards,
    yellow_cards = excluded.yellow_cards,
    red_cards = excluded.red_cards,
    player_of_match = excluded.player_of_match,
    edited = t.edited
      or (t.goals, t.green_cards, t.yellow_cards, t.red_cards)
         is distinct from (excluded.goals, excluded.green_cards, excluded.yellow_cards, excluded.red_cards);

  update public.fixtures set stats_complete = coalesce(p_complete, false) where id = p_fixture_id;
end;
$$;

-- Hand a match's team sheet back to England Hockey: the next sync sets goals,
-- cards and who played again (player of the match stays). Managers only.
create or replace function public.reset_match_edits(p_fixture_id int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  update public.performances set edited = false where fixture_id = p_fixture_id and edited;
  delete from public.performances_removed where fixture_id = p_fixture_id;
end;
$$;
revoke execute on function public.reset_match_edits(int) from public, anon;
grant execute on function public.reset_match_edits(int) to authenticated;

create or replace function public.import_lineup(p_fixture_id int, p_players jsonb, p_withheld int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fixture public.fixtures;
  v_side_short text;
  v_player_id int;
  v_ids int[] := '{}';
  v_created int := 0;
  v_withheld boolean;
  v_close int;
  v_close_n int;
  r jsonb;
begin
  select * into v_fixture from public.fixtures where id = p_fixture_id for update;
  if not found then
    raise exception 'Fixture % not found', p_fixture_id;
  end if;
  if v_fixture.stats_locked then
    return jsonb_build_object('skipped', true);
  end if;
  if jsonb_array_length(coalesce(p_players, '[]')) = 0 then
    return jsonb_build_object('created', 0, 'players', 0);
  end if;
  select short_name into v_side_short from public.sides where id = v_fixture.side_id;

  for r in select * from jsonb_array_elements(p_players)
  loop
    v_player_id := null;
    v_withheld := coalesce((r ->> 'withheld')::boolean, false);
    -- Their England Hockey id, or a second id they're also registered under (0026).
    v_player_id := public.player_for_eh(r ->> 'member_id');

    -- A named player a manager added by hand before the first sync: link by
    -- name rather than create a duplicate. (Withheld players have no name to
    -- match on; a manager merges them instead.)
    if v_player_id is null and not v_withheld then
      select id into v_player_id from public.players
      where eh_member_id is null and lower(trim(name)) = lower(trim(r ->> 'name'))
      order by (side_id = v_fixture.side_id) desc, id
      limit 1;
      -- Or a small spelling difference (Denis / Dennis), when only one
      -- hand-added player is that close (0036).
      if v_player_id is null then
        select min(id), count(*) into v_close, v_close_n from public.players
        where eh_member_id is null and not name_withheld
          and public.names_close(name, r ->> 'name');
        if v_close_n = 1 then
          v_player_id := v_close;
        end if;
      end if;
      if v_player_id is not null then
        update public.players set eh_member_id = r ->> 'member_id' where id = v_player_id;
      end if;
    end if;

    if v_player_id is null then
      insert into public.players (name, position, side_id, price, active, eh_member_id, needs_review, name_withheld)
      values (
        case when v_withheld
          -- Shirt number helps work out who it is; without one, a short id
          -- keeps two placeholders apart.
          then format('Name withheld #%s (%s)',
            coalesce(nullif(r ->> 'shirt', ''), left(r ->> 'member_id', 4)), v_side_short)
          else left(r ->> 'name', 120)
        end,
        case when (r ->> 'is_gk')::boolean then 'GK' else 'MID' end,
        v_fixture.side_id,
        50,
        false,
        r ->> 'member_id',
        true,
        v_withheld
      )
      returning id into v_player_id;
      v_created := v_created + 1;
    end if;

    -- A manager took them off this match's team sheet: they stay off (0050).
    if exists (
      select 1 from public.performances_removed x
      where x.fixture_id = p_fixture_id and x.player_id = v_player_id
    ) then
      v_ids := array_append(v_ids, v_player_id);
      continue;
    end if;

    -- Only goals and cards come from England Hockey; player of the match, and
    -- any line a manager has changed by hand, are kept (0050).
    insert into public.performances (fixture_id, player_id, shirt, goals, green_cards, yellow_cards, red_cards)
    values (
      p_fixture_id,
      v_player_id,
      nullif(r ->> 'shirt', ''),
      least(coalesce((r ->> 'goals')::int, 0), 20),
      least(coalesce((r ->> 'green_cards')::int, 0), 5),
      least(coalesce((r ->> 'yellow_cards')::int, 0), 5),
      least(coalesce((r ->> 'red_cards')::int, 0), 1)
    )
    on conflict (player_id, fixture_id) do update set
      shirt = excluded.shirt,
      goals = excluded.goals,
      green_cards = excluded.green_cards,
      yellow_cards = excluded.yellow_cards,
      red_cards = excluded.red_cards
    where not public.performances.edited;
    v_ids := array_append(v_ids, v_player_id);
  end loop;

  -- Someone England Hockey listed before but has since removed. Players with
  -- no England Hockey id (added by hand), lines a manager changed, and player
  -- of the match are never touched (0050).
  delete from public.performances pf
  using public.players p
  where pf.fixture_id = p_fixture_id
    and p.id = pf.player_id
    and p.eh_member_id is not null
    and not pf.edited
    and not pf.player_of_match
    and not (pf.player_id = any (v_ids));

  update public.fixtures
  set
    lineup_imported_at = now(),
    withheld_count = greatest(coalesce(p_withheld, 0), 0),
    stats_complete = stats_complete or coalesce(p_withheld, 0) = 0
  where id = p_fixture_id;
  return jsonb_build_object('created', v_created, 'players', cardinality(v_ids));
end;
$$;
revoke execute on function public.import_lineup(int, jsonb, int) from public, anon, authenticated;
grant execute on function public.import_lineup(int, jsonb, int) to service_role;
