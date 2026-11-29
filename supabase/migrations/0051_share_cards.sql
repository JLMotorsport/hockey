-- Data for the WhatsApp cards (0051): a gameweek's summary for every team, and
-- how many teams picked and captained each player that gameweek. Both only
-- once that gameweek's deadline has passed (squads are hidden before), and
-- both read-only. Safe to re-run.

-- Each team's points that gameweek, its rank before and after it, and its
-- captain (the armband as saved; the vice may have taken over).
create or replace function public.gameweek_summary(p_gameweek int)
returns table (
  user_id uuid,
  team_name text,
  display_name text,
  side_id int,
  points int,
  total int,
  rank_before int,
  rank_after int,
  captain_id int
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_gw public.gameweeks;
begin
  select * into v_gw from public.gameweeks g where g.id = p_gameweek;
  if not found or v_gw.deadline > now() then
    return;
  end if;
  -- Builds the cache the table reads from, if it's out of date.
  perform public.league_table();
  return query
  with sums as (
    select c.user_id,
      coalesce(sum(c.points) filter (where g.start_date < v_gw.start_date), 0) as before,
      coalesce(sum(c.points) filter (where g.start_date <= v_gw.start_date), 0) as after,
      coalesce(sum(c.points) filter (where g.id = p_gameweek), 0) as this
    from public.league_cache c
    join public.gameweeks g on g.id = c.gameweek_id
    group by c.user_id
  )
  select pr.id, pr.team_name, pr.display_name, pr.side_id,
    s.this::int, s.after::int,
    (rank() over (order by s.before desc))::int,
    (rank() over (order by s.after desc))::int,
    (select p.player_id from public.picks p
     where p.user_id = pr.id
       and p.gameweek_id = public.squad_source_gameweek(pr.id, p_gameweek)
       and p.is_captain
     limit 1)
  from sums s
  join public.profiles pr on pr.id = s.user_id;
end;
$$;
revoke execute on function public.gameweek_summary(int) from public;
grant execute on function public.gameweek_summary(int) to anon, authenticated;

-- How many teams had each player, and captained them, that gameweek.
create or replace function public.gameweek_ownership(p_gameweek int)
returns table (player_id int, picked int, captained int)
language sql
stable
security definer
set search_path = ''
as $$
  select p.player_id, count(*)::int, (count(*) filter (where p.is_captain))::int
  from public.profiles pr
  join public.picks p
    on p.user_id = pr.id
   and p.gameweek_id = public.squad_source_gameweek(pr.id, p_gameweek)
  where exists (
    select 1 from public.gameweeks g where g.id = p_gameweek and g.deadline <= now()
  )
  group by p.player_id;
$$;
revoke execute on function public.gameweek_ownership(int) from public;
grant execute on function public.gameweek_ownership(int) to anon, authenticated;
