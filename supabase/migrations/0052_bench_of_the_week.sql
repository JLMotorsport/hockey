-- Bench of the week on the gameweek wrap (0052): gameweek_summary (0051) also
-- returns each team's points left on the bench (subs who didn't come on).
-- Its return type changes, so it's dropped first. Safe to re-run.

drop function if exists public.gameweek_summary(int);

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
  captain_id int,
  bench_points int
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
     limit 1),
    -- Left on the bench: subs who didn't come on, with what they scored.
    (select coalesce(sum(l.points), 0)::int
     from public.squad_lineup(pr.id, p_gameweek) l
     where l.bench_order is not null and not l.counts)
  from sums s
  join public.profiles pr on pr.id = s.user_id;
end;
$$;
revoke execute on function public.gameweek_summary(int) from public;
grant execute on function public.gameweek_summary(int) to anon, authenticated;
