import { isBye, opponentName, resultOf } from './form';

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
 * Captain fail: of the players captained this week, the one who scored least
 * (their own points, before doubling). Ties go to the one most teams
 * captained. Null when nobody had a captain.
 */
export function captainFail(
  teams: TeamWeek[],
  points: Map<number, number>,
): { player_id: number; points: number; teams: number } | null {
  const count = new Map<number, number>();
  for (const t of teams)
    if (t.captain_id) count.set(t.captain_id, (count.get(t.captain_id) ?? 0) + 1);
  const worst = [...count]
    .map(([player_id, n]) => ({ player_id, points: points.get(player_id) ?? 0, teams: n }))
    .sort((a, b) => a.points - b.points || b.teams - a.teams || a.player_id - b.player_id);
  return worst[0] ?? null;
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
