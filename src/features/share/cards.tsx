import { FitText } from '@/components/FitText';
import { Pitch, type PitchSlot } from '@/components/Pitch';
import { shortName } from '@/lib/format';
import { pitchRows } from '@/lib/formation';
import { POSITIONS, type Position } from '@/lib/scoring';
import { ordinal } from '@/lib/home';
import {
  benchOfTheWeek,
  changeText,
  gameweekWrap,
  money,
  priceMovers,
  sidePrices,
  resultLine,
  SEASON_ROWS_MAX,
  seasonCardHeight,
  sideLineup,
  type PriceMove,
  type SideFixture,
  type TeamWeek,
} from '@/lib/shareCards';
import { CardFrame, CardLabel, CardRow, CardTile } from './ShareCard';

// The cards drawn on the design canvas (WhatsApp row), at 540 x 675.

export interface CardPlayer {
  id: number;
  name: string;
  side_id: number;
  price: number;
  position: string;
  active: boolean;
}

const UP = '#9df0c1';
const DOWN = '#ffd0d0';
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Board 3: the gameweek wrap for the club chat. */
export function WrapCard({
  gw,
  date,
  teams,
  points,
  players,
  sideShort,
  playedFor,
}: {
  gw: string;
  date: string;
  teams: TeamWeek[];
  /** Each player's points that gameweek. */
  points: Map<number, number>;
  players: Map<number, CardPlayer>;
  sideShort: Map<number, string>;
  /** The sides each player actually played for that gameweek ("M2/M1" for two games). */
  playedFor: Map<number, number[]>;
}) {
  const w = gameweekWrap(teams);
  // The side(s) they played for that week; their usual side if they only trained.
  const sidesOf = (id: number) =>
    (playedFor.get(id) ?? [players.get(id)?.side_id ?? 0])
      .map((x) => sideShort.get(x))
      .filter(Boolean)
      .join('/');
  const bench = benchOfTheWeek(teams);
  const star = [...points]
    .filter(([id]) => players.has(id))
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  const winner = w.top[0];
  const name = (id: number) => shortName(players.get(id)?.name ?? '');
  return (
    <CardFrame
      kicker="Felixstowe HC Fantasy"
      title={`${gw} wrapped`}
      sub={`${date} · ${plural(teams.length, 'team')}`}
      foot={['Average score', `${w.average} pts`]}
    >
      {winner && (
        <div className="mt-1 flex items-center gap-4 rounded-[20px] bg-black/20 px-4 py-3.5">
          <span className="flex h-[66px] w-[66px] shrink-0 items-center justify-center rounded-full bg-[#ffd400] text-[#14181f]">
            <svg
              aria-hidden="true"
              width="38"
              height="38"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M8 4 H16 V10 A4 4 0 0 1 8 10 Z M12 14 V18 M8 20 H16 M8 6 H4 A3 3 0 0 0 8 10 M16 6 H20 A3 3 0 0 1 16 10" />
            </svg>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span
              className="font-display uppercase"
              style={{ fontSize: 14.5, fontWeight: 800, letterSpacing: '0.12em', opacity: 0.8 }}
            >
              Winner of the week
            </span>
            <span
              className="font-display font-extrabold uppercase leading-none"
              style={{ fontSize: 30 }}
            >
              <FitText lines={2}>{winner.team_name}</FitText>
            </span>
          </span>
          <span className="flex flex-col items-end leading-none">
            <span className="font-display font-extrabold" style={{ fontSize: 54 }}>
              {winner.points}
            </span>
            <span style={{ fontSize: 15, opacity: 0.85 }}>pts</span>
          </span>
        </div>
      )}
      <div className="mt-2 flex flex-col">
        {w.top.slice(1).map((t, i) => (
          <CardRow
            key={t.user_id}
            mark={String(i + 2)}
            name={t.team_name}
            value={String(t.points)}
          />
        ))}
      </div>
      <div className="mt-3 flex gap-2.5">
        <CardTile
          title="Climber"
          big={w.climber ? `▲ ${plural(w.climber.places, 'place')}` : 'Nobody'}
          small={
            w.climber
              ? `${w.climber.team.team_name}, now ${ordinal(w.climber.team.rank_after)}`
              : 'The table stood still'
          }
        />
        <CardTile
          title="Player of the week"
          big={star ? name(star[0]) : '-'}
          small={star ? `${sidesOf(star[0])} · ${star[1]} pts` : ''}
        />
      </div>
      <div className="mt-2.5 flex gap-2.5">
        <CardTile
          title="Bench of the week"
          big={bench ? bench.team_name : 'Nobody'}
          small={
            bench
              ? `${plural(bench.bench_points ?? 0, 'pt')} left on the bench`
              : 'Every bench point was used'
          }
        />
        <CardTile
          title="League leader"
          big={w.leader?.team_name ?? '-'}
          small={
            w.leader ? `${w.leader.total} pts${w.leaderBy ? `, ${w.leaderBy} clear` : ''}` : ''
          }
        />
      </div>
    </CardFrame>
  );
}

/** Board 9: a side's week on a pitch, everyone who played, top scorer in gold. */
export function SideWeekCard({
  gw,
  side,
  fixtures,
  played,
  ownership,
  teams,
  potm,
  bought,
  formations,
  starters,
}: {
  gw: string;
  side: { id: number; short_name: string };
  fixtures: SideFixture[];
  /** The players who played for the side that week, with their points (training in). */
  played: { player: CardPlayer; points: number; season?: number }[];
  ownership: Map<number, { picked: number; captained: number }>;
  teams: TeamWeek[];
  /** This side's players of the match that week. */
  potm: Set<number>;
  /** How many more teams had each player than the gameweek before. */
  bought: Map<number, number>;
  /** The league's allowed formations ("4-4-2"). */
  formations: string[];
  /** The 11 a manager chose to start; left out, the best 11. */
  starters?: number[];
}) {
  const ranked = [...played].sort(
    (a, b) => b.points - a.points || a.player.name.localeCompare(b.player.name),
  );
  const best = ranked[0]?.points;
  const picked = [...played].sort(
    (a, b) => (ownership.get(b.player.id)?.picked ?? 0) - (ownership.get(a.player.id)?.picked ?? 0),
  )[0];
  const pickedBy = picked ? (ownership.get(picked.player.id)?.picked ?? 0) : 0;
  const theirs = teams.filter((t) => t.side_id === side.id).sort((a, b) => b.points - a.points);
  // Board 10's marks, only when someone earned them: C most captained, ★
  // player of the match, ▲ most bought.
  const most = (n: (id: number) => number) => {
    const top = [...played].sort((a, b) => n(b.player.id) - n(a.player.id))[0];
    return top && n(top.player.id) > 0 ? top.player.id : null;
  };
  const captained = most((id) => ownership.get(id)?.captained ?? 0);
  const boughtMost = most((id) => bought.get(id) ?? 0);
  const starHere = played.some((r) => potm.has(r.player.id));
  const slot = (r: { player: CardPlayer; points: number; season?: number }): PitchSlot => ({
    key: `p${r.player.id}`,
    position: r.player.position as Position,
    name: shortName(r.player.name),
    // This gameweek's points, the season total under it.
    sub:
      r.season === undefined ? (
        String(r.points)
      ) : (
        <>
          <span className="block">{r.points}</span>
          <span className="block text-[0.85em] font-semibold opacity-85">{r.season}</span>
        </>
      ),
    subGold: r.points === best && best > 0,
    badge: r.player.id === captained ? 'C' : potm.has(r.player.id) ? '★' : undefined,
    badgeLeft: r.player.id === captained && potm.has(r.player.id) ? '★' : undefined,
    bought: r.player.id === boughtMost,
  });
  // England Hockey doesn't say who started or where, so the side's best 11 in
  // an allowed formation (as Team of the Week), or the 11 a manager chose; the
  // rest on the bench.
  const byId = new Map(played.map((r) => [r.player.id, r]));
  const lineup = sideLineup(
    played.map((r) => ({
      id: r.player.id,
      name: r.player.name,
      position: r.player.position as Position,
      points: r.points,
    })),
    formations,
    starters,
  );
  // Each line in points order, most on the left, whoever was brought on.
  const laid = pitchRows(
    [...lineup.starters]
      .sort(
        (a, b) =>
          byId.get(b)!.points - byId.get(a)!.points ||
          byId.get(a)!.player.name.localeCompare(byId.get(b)!.player.name),
      )
      .map((id) => ({ id, position: byId.get(id)!.player.position as Position })),
    lineup.formation,
  );
  const rows = Object.fromEntries(
    POSITIONS.map((pos) => [
      pos,
      // A position the side was short of is left out, not an empty "+" shirt.
      laid[pos].flatMap((p) => (p ? [slot(byId.get(p.id)!)] : [])),
    ]),
  ) as Record<Position, PitchSlot[]>;
  const bench = lineup.bench.map((id) => slot(byId.get(id)!));
  return (
    <CardFrame
      kicker={`Felixstowe HC Fantasy · ${gw}`}
      title={`${side.short_name} this week`}
      sub={`${resultLine(fixtures)}${played.some((r) => r.season !== undefined) ? ' · week pts, season below' : ''}`}
      foot={[
        picked && pickedBy
          ? `Most picked: ${shortName(picked.player.name)}`
          : `${side.short_name} managers: ${theirs.length}`,
        theirs[0] ? `Best: ${theirs[0].team_name} - ${theirs[0].points} pts` : '',
      ]}
      footKey={
        played.length ? (
          <>
            {captained && <KeyMark mark="C" text="most captained" />}
            {starHere && <KeyMark mark="★" text="player of the match" />}
            {boughtMost && <KeyMark mark="▲" text="most bought" tag="#1f7a4d" />}
            <KeyMark mark={String(best ?? '')} text="top" tag="#ffd400" dark />
          </>
        ) : undefined
      }
    >
      {played.length ? (
        <div className="-mx-6 mb-0 mt-1 min-h-0 flex-1">
          <Pitch rows={rows} bench={bench.length ? bench : undefined} fit compact />
        </div>
      ) : (
        <p className="mt-6" style={{ fontSize: 22, opacity: 0.9 }}>
          No points for {side.short_name} this gameweek.
        </p>
      )}
    </CardFrame>
  );
}

/** Board 7: the club's price changes. */
export function PricesCard({
  gw,
  date,
  moves,
  players,
  sideShort,
  nextDeadline,
}: {
  gw: string;
  date: string;
  moves: PriceMove[];
  players: Map<number, CardPlayer>;
  sideShort: Map<number, string>;
  nextDeadline: [string, string];
}) {
  const { risers, fallers } = priceMovers(moves);
  const row = (m: PriceMove, up: boolean) => {
    const p = players.get(m.player_id);
    return (
      <CardRow
        key={m.player_id}
        name={p?.name ?? ''}
        note={sideShort.get(p?.side_id ?? 0)}
        value={`${up ? '▲' : '▼'} ${money(m.old_price)} to ${money(m.new_price)}`}
        valueColour={up ? UP : DOWN}
      />
    );
  };
  return (
    <CardFrame
      kicker="Felixstowe HC Fantasy"
      title="Price changes"
      sub={`After ${gw} · ${date}`}
      foot={nextDeadline}
    >
      {risers.length + fallers.length === 0 ? (
        <p className="mt-6" style={{ fontSize: 22, opacity: 0.9 }}>
          No price changes this week.
        </p>
      ) : (
        <>
          {risers.length > 0 && <CardLabel>Going up</CardLabel>}
          {risers.map((m) => row(m, true))}
          {fallers.length > 0 && <CardLabel>Going down</CardLabel>}
          {fallers.map((m) => row(m, false))}
        </>
      )}
    </CardFrame>
  );
}

/** Board 8: a side's prices, every player, so a quiet week isn't empty. */
export function SidePricesCard({
  gw,
  date,
  side,
  players,
  moves,
  mostBought,
  nextDeadline,
}: {
  gw: string;
  date: string;
  side: { id: number; short_name: string };
  players: CardPlayer[];
  moves: PriceMove[];
  mostBought: { name: string; teams: number } | null;
  nextDeadline: [string, string];
}) {
  const rows = sidePrices(
    players.filter((p) => p.side_id === side.id && p.active),
    moves,
  );
  const up = rows.filter((r) => r.change > 0).length;
  const down = rows.filter((r) => r.change < 0).length;
  const shown = rows.slice(0, 8);
  return (
    <CardFrame
      kicker={`Felixstowe HC Fantasy · after ${gw}`}
      title={`${side.short_name} prices`}
      sub={`${date} · ${up} up, ${down} down`}
      foot={nextDeadline}
    >
      <div className="flex flex-col">
        {shown.map((r) => (
          <CardRow
            key={r.player.id}
            mark={r.player.position}
            name={r.player.name}
            note={money(r.player.price)}
            value={changeText(r.change)}
            valueColour={r.change > 0 ? UP : r.change < 0 ? DOWN : 'rgba(255,255,255,0.75)'}
          />
        ))}
      </div>
      <span className="mt-2" style={{ fontSize: 16, opacity: 0.9 }}>
        {[
          rows.length > shown.length && `and ${rows.length - shown.length} more`,
          mostBought && `most bought: ${mostBought.name}, into ${plural(mostBought.teams, 'team')}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </CardFrame>
  );
}

/** Board 5: anyone's own week. */
export function MyWeekCard({
  gw,
  team,
  manager,
  points,
  rank,
  moved,
  captain,
  bestBuy,
  top,
  season,
  value,
}: {
  gw: string;
  team: string;
  manager: string;
  points: number;
  rank: number | null;
  /** Places up (+) or down (-) this week. */
  moved: number;
  captain: { name: string; points: number } | null;
  bestBuy: { name: string; points: number } | null;
  top: { name: string; side: string; points: number; captain: boolean }[];
  season: string;
  /** "Value £101.4m ▲ £1.4m" (board 4). */
  value?: string;
}) {
  return (
    <CardFrame
      kicker={`Felixstowe HC Fantasy · ${gw}`}
      title={team}
      sub={`Managed by ${manager}`}
      foot={value ? [season, value] : ['Season', season]}
    >
      <div className="mt-1 flex items-center justify-between rounded-[20px] bg-black/20 px-5 py-3.5">
        <span className="flex flex-col leading-none">
          <span
            className="font-display uppercase"
            style={{ fontSize: 14.5, fontWeight: 800, letterSpacing: '0.12em', opacity: 0.8 }}
          >
            This week
          </span>
          <span className="font-display font-extrabold" style={{ fontSize: 74 }}>
            {points}
          </span>
        </span>
        {rank !== null && (
          <span className="flex flex-col items-end leading-tight">
            <span
              className="font-display uppercase"
              style={{ fontSize: 14.5, fontWeight: 800, letterSpacing: '0.12em', opacity: 0.8 }}
            >
              Rank
            </span>
            <span className="font-display font-extrabold uppercase" style={{ fontSize: 44 }}>
              {ordinal(rank)}
            </span>
            {moved !== 0 && (
              <span style={{ fontSize: 18, fontWeight: 800, color: moved > 0 ? '#ffd400' : DOWN }}>
                {moved > 0 ? '▲' : '▼'} {plural(Math.abs(moved), 'place')}
              </span>
            )}
          </span>
        )}
      </div>
      <div className="mt-3 flex gap-2.5">
        <CardTile
          title="Captain"
          big={captain ? captain.name : '-'}
          small={captain ? `${captain.points} pts` : ''}
        />
        <CardTile
          title="Best buy"
          big={bestBuy ? bestBuy.name : 'No transfers'}
          small={bestBuy ? `in this week, ${bestBuy.points} pts` : 'Same squad as last week'}
        />
      </div>
      <CardLabel>Top of the team</CardLabel>
      <div className="flex flex-col">
        {top.map((t) => (
          <CardRow
            key={t.name}
            mark={t.captain ? 'C' : ''}
            name={t.name}
            note={t.side}
            value={String(t.points)}
          />
        ))}
      </div>
    </CardFrame>
  );
}

/** One entry in a card's key: a mark and what it means. */
function KeyMark({
  mark,
  text,
  tag,
  dark,
}: {
  mark: string;
  text: string;
  /** A coloured tag instead of the white circle. */
  tag?: string;
  dark?: boolean;
}) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <b
        className={`flex items-center justify-center font-display ${tag ? 'rounded px-1.5' : 'h-[17px] w-[17px] rounded-full bg-white text-[#16181d]'}`}
        style={{
          fontSize: 11,
          ...(tag ? { background: tag, color: dark ? '#14181f' : '#fff', lineHeight: '17px' } : {}),
        }}
      >
        {mark}
      </b>
      {text}
    </span>
  );
}

/** A side's season card: everyone who has played for it, most points for it first. */
export function SideSeasonCard({
  gw,
  side,
  rows,
}: {
  gw: string;
  side: { short_name: string };
  /** Each player: games played, this gameweek's points (null: no game), season points. */
  rows: {
    name: string;
    position: string;
    /** Games played for this side. */
    games: number;
    /** Match points earned playing for this side. */
    team: number;
    week: number | null;
    /** Their highest score in one gameweek this season. */
    best: number;
    season: number;
  }[];
}) {
  const ranked = [...rows].sort(
    (a, b) => b.team - a.team || b.season - a.season || a.name.localeCompare(b.name),
  );
  // 17 fit the 4:5 card; more make it taller, a row each, up to 9:16 (a
  // phone screen, about 27). Beyond that, a line saying how many more.
  const shown = ranked.slice(
    0,
    ranked.length > SEASON_ROWS_MAX ? SEASON_ROWS_MAX - 1 : ranked.length,
  );
  const total = rows.reduce((n, r) => n + r.team, 0);
  const top = ranked[0];
  // The side's best single gameweek, highlighted in the Best column.
  const bestWeek = Math.max(0, ...rows.map((r) => r.best));
  const cell = 'shrink-0 text-center';
  return (
    <CardFrame
      height={seasonCardHeight(ranked.length)}
      kicker={`Felixstowe HC Fantasy · after ${gw}`}
      title={`${side.short_name} season so far`}
      sub={`Everyone who has played for ${side.short_name} · best week ${bestWeek} pts`}
      foot={[
        `For ${side.short_name}: ${total} pts`,
        top ? `Top: ${shortName(top.name)} ${top.team}` : '',
      ]}
    >
      <div
        className="flex items-end gap-2 pb-1 font-display font-extrabold uppercase"
        style={{ fontSize: 12.5, letterSpacing: '0.08em', opacity: 0.75 }}
      >
        <span style={{ width: 22 }} />
        <span className="flex-1">Player</span>
        <span className={cell} style={{ width: 38 }}>
          Pos
        </span>
        {/* Games played for this side (not the whole season). */}
        <span className={cell} style={{ width: 44 }}>
          {side.short_name} games
        </span>
        <span className={cell} style={{ width: 50 }}>
          This week
        </span>
        <span className={cell} style={{ width: 40 }}>
          Best
        </span>
        <span className={cell} style={{ width: 48 }}>
          {side.short_name} pts
        </span>
        <span className="shrink-0 text-right" style={{ width: 48 }}>
          Total
        </span>
      </div>
      {shown.map((r, i) => (
        <div
          key={r.name + i}
          className="flex items-center gap-2 border-b border-white/20"
          style={{ minHeight: 27, fontSize: 16 }}
        >
          <span
            className="font-display font-extrabold"
            style={{ width: 22, fontSize: 14, opacity: 0.8 }}
          >
            {i + 1}
          </span>
          <span className="min-w-0 flex-1 font-bold">
            <FitText>{r.name}</FitText>
          </span>
          <span
            className={`${cell} font-display font-extrabold`}
            style={{ width: 38, fontSize: 12.5, opacity: 0.8 }}
          >
            {r.position}
          </span>
          <span className={cell} style={{ width: 44, fontSize: 14, opacity: 0.85 }}>
            {r.games}
          </span>
          <span
            className={`${cell} font-display font-extrabold`}
            style={{ width: 50, fontSize: 18, opacity: r.week === null ? 0.55 : 1 }}
          >
            {r.week === null ? '-' : r.week}
          </span>
          <span
            className={`${cell} font-display font-extrabold`}
            style={{
              width: 40,
              fontSize: 16,
              color: r.best === bestWeek && bestWeek > 0 ? '#ffd400' : undefined,
              opacity: r.best === bestWeek && bestWeek > 0 ? 1 : 0.85,
            }}
          >
            {r.best || '-'}
          </span>
          <span
            className={`${cell} font-display font-extrabold`}
            style={{ width: 48, fontSize: 21, color: i === 0 ? '#ffd400' : undefined }}
          >
            {r.team}
          </span>
          <span
            className="shrink-0 text-right font-display font-extrabold"
            style={{ width: 48, fontSize: 16, opacity: 0.85 }}
          >
            {r.season}
          </span>
        </div>
      ))}
      {ranked.length > shown.length && (
        <span className="mt-1.5" style={{ fontSize: 15, opacity: 0.9 }}>
          and {ranked.length - shown.length} more
        </span>
      )}
    </CardFrame>
  );
}
