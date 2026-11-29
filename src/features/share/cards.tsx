import { shortName } from '@/lib/format';
import { ordinal } from '@/lib/home';
import {
  captainFail,
  changeText,
  gameweekWrap,
  money,
  priceMovers,
  sidePrices,
  resultLine,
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
}: {
  gw: string;
  date: string;
  teams: TeamWeek[];
  /** Each player's points that gameweek. */
  points: Map<number, number>;
  players: Map<number, CardPlayer>;
  sideShort: Map<number, string>;
}) {
  const w = gameweekWrap(teams);
  const fail = captainFail(teams, points);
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
              className="truncate font-display font-extrabold uppercase leading-none"
              style={{ fontSize: winner.team_name.length > 12 ? 24 : 30 }}
            >
              {winner.team_name}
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
          small={
            star
              ? `${sideShort.get(players.get(star[0])?.side_id ?? 0) ?? ''} · ${star[1]} pts`
              : ''
          }
        />
      </div>
      <div className="mt-2.5 flex gap-2.5">
        <CardTile
          title="Captain fail"
          big={fail ? `${name(fail.player_id)} (C)` : '-'}
          small={
            fail ? `${plural(fail.points, 'pt')}, captained by ${plural(fail.teams, 'team')}` : ''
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

/** Board 4: a side's week, for that team's own chat. */
export function SideWeekCard({
  gw,
  side,
  fixtures,
  played,
  ownership,
  teams,
}: {
  gw: string;
  side: { id: number; short_name: string };
  fixtures: SideFixture[];
  /** The players who played for the side that week, with their points. */
  played: { player: CardPlayer; points: number }[];
  ownership: Map<number, { picked: number; captained: number }>;
  teams: TeamWeek[];
}) {
  const ranked = [...played].sort(
    (a, b) => b.points - a.points || a.player.name.localeCompare(b.player.name),
  );
  const top = ranked[0];
  const picked = [...played].sort(
    (a, b) => (ownership.get(b.player.id)?.picked ?? 0) - (ownership.get(a.player.id)?.picked ?? 0),
  )[0];
  const pickedBy = picked ? (ownership.get(picked.player.id)?.picked ?? 0) : 0;
  const theirs = teams.filter((t) => t.side_id === side.id).sort((a, b) => b.points - a.points);
  const shown = ranked.slice(0, 6);
  const note = (id: number) => {
    const c = ownership.get(id)?.captained ?? 0;
    return c ? `captained by ${c}` : '';
  };
  return (
    <CardFrame
      kicker={`Felixstowe HC Fantasy · ${gw}`}
      title={`${side.short_name} this week`}
      sub={resultLine(fixtures)}
      foot={[
        `${side.short_name} managers: ${theirs.length}`,
        theirs[0] ? `Best: ${theirs[0].team_name}, ${theirs[0].points}` : '',
      ]}
    >
      {played.length ? (
        <>
          <div className="mt-1 flex gap-2.5">
            <CardTile
              title="Top scorer"
              big={top ? shortName(top.player.name) : '-'}
              small={top ? `${top.points} pts` : ''}
            />
            <CardTile
              title="Most picked"
              big={picked && pickedBy ? shortName(picked.player.name) : '-'}
              small={picked && pickedBy ? `in ${pickedBy} of ${plural(teams.length, 'team')}` : ''}
            />
          </div>
          <CardLabel>Every {side.short_name} player&apos;s points</CardLabel>
          <div className="flex flex-col">
            {shown.map((r, i) => (
              <CardRow
                key={r.player.id}
                mark={String(i + 1)}
                name={r.player.name}
                note={note(r.player.id)}
                value={String(r.points)}
              />
            ))}
          </div>
          {ranked.length > shown.length && (
            <span className="mt-2" style={{ fontSize: 16, opacity: 0.9 }}>
              and {ranked.length - shown.length} more
            </span>
          )}
        </>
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
}) {
  return (
    <CardFrame
      kicker={`Felixstowe HC Fantasy · ${gw}`}
      title={team}
      sub={`Managed by ${manager}`}
      foot={['Season', season]}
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
