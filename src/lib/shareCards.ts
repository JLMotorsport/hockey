import { isBye, opponentName, resultOf } from './form';
import { formationOf } from './formation';
import type { Position } from './scoring';
import { teamOfTheWeek } from './teamOfWeek';

// What goes on the WhatsApp cards and the deadline message (0051). Pure, so
// it can be unit tested; the screens fetch the data and draw the cards.

/** One team's gameweek, from gameweek_summary(). */
export interface TeamWeek {
  user_id: string;
  team_name: string;
  display_name: string;
  side_id: number | null;
  points: number;
  total: number;
  rank_before: number;
  rank_after: number;
  captain_id: number | null;
  /** Points left on the bench that week (0052); missing before it's run. */
  bench_points?: number;
}

export interface Wrap {
  /** The week's top three (ties share by name order). */
  top: TeamWeek[];
  /** Most places up the table this week; none when nobody moved up. */
  climber: { team: TeamWeek; places: number } | null;
  leader: TeamWeek | null;
  /** The gap from the leader to second, in points. */
  leaderBy: number;
  average: number;
}

const byName = (a: TeamWeek, b: TeamWeek) => a.team_name.localeCompare(b.team_name);

/** The gameweek wrap: winner and top three, biggest climber, leader, average. */
export function gameweekWrap(teams: TeamWeek[]): Wrap {
  const top = [...teams].sort((a, b) => b.points - a.points || byName(a, b)).slice(0, 3);
  // A team's first week has no "before" worth climbing from.
  const climbers = teams
    .filter((t) => t.total > t.points)
    .map((t) => ({ team: t, places: t.rank_before - t.rank_after }))
    .filter((c) => c.places > 0)
    .sort((a, b) => b.places - a.places || b.team.points - a.team.points || byName(a.team, b.team));
  const table = [...teams].sort((a, b) => a.rank_after - b.rank_after || byName(a, b));
  const leader = table[0] ?? null;
  return {
    top,
    climber: climbers[0] ?? null,
    leader,
    leaderBy: leader && table[1] ? leader.total - table[1].total : 0,
    average: teams.length ? Math.round(teams.reduce((n, t) => n + t.points, 0) / teams.length) : 0,
  };
}

/**
 * Bench of the week: the team that left the most points on its bench (subs
 * who didn't come on). Ties go to the higher score that week. Null when
 * nobody left a point there.
 */
export function benchOfTheWeek(teams: TeamWeek[]): TeamWeek | null {
  const top = [...teams].sort(
    (a, b) => (b.bench_points ?? 0) - (a.bench_points ?? 0) || b.points - a.points || byName(a, b),
  )[0];
  return top && (top.bench_points ?? 0) > 0 ? top : null;
}

/** A price change, in tenths of a million. */
export interface PriceMove {
  player_id: number;
  old_price: number;
  new_price: number;
}

/** Risers (biggest first) and fallers (biggest drop first). */
export function priceMovers(moves: PriceMove[], up = 4, down = 3) {
  const changed = moves.filter((m) => m.new_price !== m.old_price);
  const delta = (m: PriceMove) => m.new_price - m.old_price;
  return {
    risers: changed
      .filter((m) => delta(m) > 0)
      .sort((a, b) => delta(b) - delta(a) || b.new_price - a.new_price)
      .slice(0, up),
    fallers: changed
      .filter((m) => delta(m) < 0)
      .sort((a, b) => delta(a) - delta(b) || b.new_price - a.new_price)
      .slice(0, down),
  };
}

/** A side's players with their price change: movers first, then by price. */
export function sidePrices<P extends { id: number; price: number }>(
  players: P[],
  moves: PriceMove[],
): { player: P; change: number }[] {
  const change = new Map(moves.map((m) => [m.player_id, m.new_price - m.old_price]));
  return players
    .map((player) => ({ player, change: change.get(player.id) ?? 0 }))
    .sort(
      (a, b) =>
        Number(b.change !== 0) - Number(a.change !== 0) ||
        b.change - a.change ||
        b.player.price - a.player.price,
    );
}

/** "▲ 0.3", "▼ 0.2" or "same". */
export function changeText(tenths: number): string {
  if (!tenths) return 'same';
  return `${tenths > 0 ? '▲' : '▼'} ${(Math.abs(tenths) / 10).toFixed(1)}`;
}

/** "£7.8m" */
export const money = (tenths: number) => `£${(tenths / 10).toFixed(1)}m`;

export interface DeadlineFacts {
  gameweek: number;
  /** "Sat 12 Dec, 10:30" */
  deadline: string;
  /** Short names of sides with a game, and those with a bye or none. */
  playing: string[];
  resting: string[];
  out: number;
  doubtful: number;
  /** Teams that have never saved a squad. */
  unsaved: number;
  url: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The deadline reminder for the group chats. WhatsApp bolds *text*. */
export function deadlineMessage(f: DeadlineFacts): string {
  const lines = [`⏰ *GW${f.gameweek} deadline: ${f.deadline}*`, ''];
  if (f.playing.length) lines.push(`Playing this weekend: ${f.playing.join(', ')}`);
  if (f.resting.length)
    lines.push(
      `No game: ${f.resting.join(', ')} (pick ${f.resting.length === 1 ? 'them' : 'those'} at your own risk!)`,
    );
  const notes: string[] = [];
  if (f.out || f.doubtful)
    notes.push(
      [f.out && `${plural(f.out, 'player')} flagged out`, f.doubtful && `${f.doubtful} doubtful`]
        .filter(Boolean)
        .join(', '),
    );
  if (f.unsaved)
    notes.push(
      `${plural(f.unsaved, 'team')} still ${f.unsaved === 1 ? "hasn't" : "haven't"} saved a team`,
    );
  if (notes.length) lines.push('', `${notes.join('. ')}.`);
  lines.push('', `Make your changes: ${f.url}`);
  return lines.join('\n');
}

export interface SideFixture {
  opponent: string;
  is_home: boolean;
  goals_for: number | null;
  goals_against: number | null;
}

/** "Won 3-1 v March Town 1 (H)", "Bye", "No game". */
export function resultLine(fixtures: SideFixture[]): string {
  if (!fixtures.length) return 'No game';
  return fixtures
    .map((f) => {
      if (isBye(f.opponent)) return 'Bye';
      const res = resultOf(f);
      const where = `v ${opponentName(f.opponent)} (${f.is_home ? 'H' : 'A'})`;
      if (!res) return where;
      return `${res === 'W' ? 'Won' : res === 'L' ? 'Lost' : 'Drew'} ${f.goals_for}-${f.goals_against} ${where}`;
    })
    .join(', ');
}

/** One of a side's players that week, for its card. */
export interface SidePlayer {
  id: number;
  name: string;
  position: Position;
  points: number;
}

/**
 * A side's card line-up: `starters` (chosen by a manager) when they make one
 * keeper and an allowed formation, else the best 11 by points in an allowed
 * formation (as Team of the Week). Everyone else is on the bench, best first.
 */
export function sideLineup(
  players: SidePlayer[],
  formations: string[],
  starters?: number[],
): { formation: string; starters: number[]; bench: number[] } {
  const byPoints = [...players].sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
  const chosen = starters && players.filter((p) => starters.includes(p.id));
  if (chosen && isLineup(chosen, formations, players.length)) {
    const ids = new Set(chosen.map((p) => p.id));
    return {
      formation: shapeOf(chosen),
      starters: chosen.map((p) => p.id),
      bench: byPoints.filter((p) => !ids.has(p.id)).map((p) => p.id),
    };
  }
  const team = teamOfTheWeek(
    byPoints.map((p) => ({
      player_id: p.id,
      name: p.name,
      position: p.position,
      points: p.points,
    })),
    formations,
  );
  const ids = new Set(team?.picks.map((p) => p.player_id));
  return {
    formation: team?.formation ?? formations[0] ?? '4-4-2',
    starters: team?.picks.map((p) => p.player_id) ?? [],
    bench: byPoints.filter((p) => !ids.has(p.id)).map((p) => p.id),
  };
}

const shapeOf = (players: { position: Position }[]) => {
  const counts: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
  for (const p of players) counts[p.position] += 1;
  return formationOf(counts);
};

/** Eleven (or everyone, in a smaller squad) with one keeper, in an allowed formation. */
function isLineup(chosen: { position: Position }[], formations: string[], squad: number) {
  if (chosen.length !== Math.min(11, squad)) return false;
  if (chosen.filter((p) => p.position === 'GK').length !== 1) return false;
  return squad < 11 || formations.includes(shapeOf(chosen));
}

/** Swap a bench player on for a starter, if the 11 still makes a line-up; else null. */
export function swapOn(
  players: SidePlayer[],
  formations: string[],
  starters: number[],
  on: number,
  off: number,
): number[] | null {
  const next = starters.map((id) => (id === off ? on : id));
  const chosen = players.filter((p) => next.includes(p.id));
  return isLineup(chosen, formations, players.length) ? next : null;
}

/** One row of a squad that gameweek, as squad_for returns it. */
export interface SquadPointsRow {
  player_id: number;
  points: number;
  counts: boolean;
  bench_order: number | null;
  training: number;
}

/**
 * What a team got from each side's players: per gameweek and in total. A
 * player's points go to the side they played for that week (their usual side
 * if they didn't play); a starter who didn't play keeps their training (0044),
 * as the league table counts it. Side id -> gameweek id -> points.
 */
export function pointsBySide(
  weeks: { gameweek: number; rows: SquadPointsRow[] }[],
  sideFor: (player: number, gameweek: number) => number | undefined,
): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>();
  for (const { gameweek, rows } of weeks)
    for (const r of rows) {
      const pts = r.counts ? r.points : r.bench_order === null ? r.training : 0;
      const side = sideFor(r.player_id, gameweek);
      if (side === undefined) continue;
      const m = out.get(side) ?? new Map<number, number>();
      m.set(gameweek, (m.get(gameweek) ?? 0) + pts);
      out.set(side, m);
    }
  return out;
}
