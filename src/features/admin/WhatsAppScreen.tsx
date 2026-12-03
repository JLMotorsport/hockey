import { useState } from 'react';
import { Loading } from '@/components/ui';
import { formatDeadline, formatShortDate, gameweekLabel, shortName } from '@/lib/format';
import { isBye } from '@/lib/form';
import { DEFAULT_FORMATIONS } from '@/lib/formation';
import { isActive } from '@/lib/playerStatus';
import {
  lockedGameweeks,
  nextOpenGameweek,
  useFixtures,
  useGameweekOwnership,
  useGameweekPotm,
  useGameweekPricing,
  useGameweeks,
  useGameweekScores,
  useGameweekSides,
  useGameweekSummary,
  useGameweekTraining,
  useSettings,
  usePlayerFlags,
  usePlayerMarket,
  usePlayers,
  usePriceMoves,
  useScoredGameweeks,
  useSeasonPoints,
  useAllGameweekPoints,
  useSideGames,
  useSides,
  useTeamsWithoutSquad,
} from '@/lib/queries';
import {
  deadlineMessage,
  seasonCardHeight,
  sideLineup,
  swapOn,
  type SidePlayer,
  type TeamWeek,
} from '@/lib/shareCards';
import { points as scorePoints, type Position } from '@/lib/scoring';
import { CardSheet } from '@/features/share/ShareCard';
import {
  PricesCard,
  SidePricesCard,
  SideSeasonCard,
  SideWeekCard,
  WrapCard,
  type CardPlayer,
} from '@/features/share/cards';
import { PageHead, panel } from './adminUi';

type Open =
  | { kind: 'wrap' }
  | { kind: 'prices' }
  | { kind: 'side'; side: number }
  | { kind: 'sideSeason'; side: number }
  | { kind: 'sidePrices'; side: number };

const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));

/**
 * Managers, WhatsApp (board 1): the deadline message written for you, and
 * every card to share in the group chats, the club's and each side's.
 */
export function WhatsAppScreen() {
  const gameweeks = useGameweeks();
  const players = usePlayers();
  const sides = useSides();
  const fixtures = useFixtures();
  const flags = usePlayerFlags();
  const unsaved = useTeamsWithoutSquad();
  const scored = useScoredGameweeks();
  const pricing = useGameweekPricing();
  const market = usePlayerMarket();
  const [open, setOpen] = useState<Open | null>(null);
  const [side, setSide] = useState<number | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // A side card's starting 11 chosen by hand (keyed side:gameweek), and the
  // bench player picked to bring on.
  const [starters, setStarters] = useState(new Map<string, number[]>());
  const [bringOn, setBringOn] = useState<number | null>(null);
  const [swapNote, setSwapNote] = useState<string | null>(null);

  const all = [...(gameweeks.data ?? [])].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const next = nextOpenGameweek(all);
  // The cards are for the last gameweek with points in.
  const last = lockedGameweeks(all)
    .filter((g) => scored.data?.has(g.id))
    .at(-1);
  // Prices: the last gameweek they were set after.
  const priced = all.filter((g) => pricing.data?.some((p) => p.gameweek_id === g.id)).at(-1);
  const pricedAt = pricing.data?.find((p) => p.gameweek_id === priced?.id)?.applied_at;
  const summary = useGameweekSummary(last?.id);
  const ownership = useGameweekOwnership(last?.id);
  // Most bought: the biggest rise in teams having a player since the week before.
  const before = last
    ? lockedGameweeks(all)
        .filter((g) => g.start_date < last.start_date)
        .at(-1)
    : undefined;
  const ownedBefore = useGameweekOwnership(before?.id);
  const potm = useGameweekPotm(last?.id);
  // Each player's season total (match points plus training), under the week's.
  const seasonPoints = useSeasonPoints();
  // Every side's games, for the season cards (one side's, or all with the wrap).
  const sideGames = useSideGames(open?.kind === 'sideSeason' || open?.kind === 'wrap');
  // Each player's highest gameweek score this season (training in).
  const allWeeks = useAllGameweekPoints();
  const bestWeekOf = new Map<number, number>();
  for (const r of allWeeks.data ?? [])
    bestWeekOf.set(r.player_id, Math.max(bestWeekOf.get(r.player_id) ?? 0, r.points));
  const scores = useGameweekScores(last?.id);
  const settings = useSettings();
  // Training counts in a player's points, as it does in the game (0048).
  const training = useGameweekTraining(last, all, settings.data?.training_from);
  const played = useGameweekSides(last?.id);
  const moves = usePriceMoves(priced?.id);

  if (gameweeks.isLoading || players.isLoading || sides.isLoading || fixtures.isLoading)
    return <Loading />;

  const sideList = sides.data ?? [];
  const sideShort = new Map(sideList.map((s) => [s.id, s.short_name]));
  const cardPlayers: CardPlayer[] = (players.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    side_id: p.side_id,
    price: p.price,
    position: p.position,
    active: p.active,
  }));
  const byId = new Map(cardPlayers.map((p) => [p.id, p]));
  const label = (g: { id: number; start_date: string; deadline: string }) =>
    gameweekLabel(g, all).split(' ')[0]!;
  const nextDeadline: [string, string] = next
    ? [
        `Transfers for ${label(next)}`,
        `Deadline ${formatDeadline(next.deadline).replace(' at ', ', ')}`,
      ]
    : ['', ''];

  // The deadline message, from the next gameweek's fixtures.
  const nextGames = (fixtures.data ?? []).filter((f) => f.gameweek_id === next?.id);
  const playing = sideList.filter((s) =>
    nextGames.some((f) => f.side_id === s.id && !isBye(f.opponent)),
  );
  const flagged = [...(flags.data?.values() ?? [])].filter((f) => isActive(f));
  const message = next
    ? deadlineMessage({
        gameweek: all.indexOf(next) + 1,
        deadline: formatDeadline(next.deadline).replace(' at ', ', '),
        playing: playing.map((s) => s.short_name),
        resting: sideList.filter((s) => !playing.includes(s)).map((s) => s.short_name),
        out: flagged.filter((f) => f.status === 'out').length,
        doubtful: flagged.filter((f) => f.status === 'doubtful').length,
        unsaved: unsaved.data?.size ?? 0,
        url: `${window.location.origin}/squad`,
      })
    : null;

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setCopied(null);
    }
  }

  const teams = (summary.data ?? []) as TeamWeek[];
  // Match points plus that gameweek's training, for everyone with either (0048).
  const points = new Map<number, number>();
  for (const r of scores.data ?? [])
    points.set(r.player_id ?? 0, (points.get(r.player_id ?? 0) ?? 0) + (r.points ?? 0));
  for (const [id, pts] of training.data ?? []) points.set(id, (points.get(id) ?? 0) + pts);
  const lastLabel = last ? label(last) : '';
  const picked = sideList.find((s) => s.id === side);
  const pricedDate = pricedAt ? dayOf(pricedAt) : '';
  const invite = window.location.origin;

  /**
   * A side's season card: everyone who has played for it this season,
   * whichever side they're with now, with their games and match points for it.
   */
  const seasonCard = (s: { id: number; short_name: string }) => {
    const forSide = new Map<number, { games: number; points: number }>();
    for (const r of sideGames.data ?? []) {
      if (r.fixture.side_id !== s.id) continue;
      const position = byId.get(r.player_id)?.position as Position | undefined;
      if (!position) continue;
      const pts = scorePoints({
        position,
        goals: r.goals,
        green_cards: r.green_cards,
        yellow_cards: r.yellow_cards,
        red_cards: r.red_cards,
        player_of_match: r.player_of_match,
        goals_for: r.fixture.goals_for,
        goals_against: r.fixture.goals_against,
        is_home: r.fixture.is_home,
        walkover: Boolean(r.fixture.walkover),
      });
      const cur = forSide.get(r.player_id) ?? { games: 0, points: 0 };
      forSide.set(r.player_id, { games: cur.games + 1, points: cur.points + pts });
    }
    const squad = cardPlayers.filter((p) => forSide.has(p.id));
    return {
      fileName: `fhc-${s.short_name.toLowerCase()}-season-${lastLabel.toLowerCase()}.png`,
      height: seasonCardHeight(squad.length),
      card: (
        <SideSeasonCard
          gw={lastLabel}
          side={s}
          rows={squad.map((p) => ({
            name: p.name,
            position: p.position,
            games: forSide.get(p.id)?.games ?? 0,
            team: forSide.get(p.id)?.points ?? 0,
            // This week's points (training in); a dash with no game and no training.
            week: points.has(p.id) ? (points.get(p.id) ?? 0) : null,
            best: bestWeekOf.get(p.id) ?? 0,
            season: seasonPoints.data?.get(p.id) ?? 0,
          }))}
        />
      ),
    };
  };

  const row = (title: string, sub: string, onClick: () => void, disabled = false) => (
    <div className="flex min-h-[64px] items-center gap-3 border-t border-line px-4 py-2 first:border-0">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-bold">{title}</span>
        <span className="text-xs text-ink-soft">{sub}</span>
      </span>
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className="min-h-tap shrink-0 rounded-full bg-[#1f7a4d] px-5 font-extrabold text-white disabled:opacity-40"
      >
        Share
      </button>
    </div>
  );

  return (
    <>
      <PageHead
        title="WhatsApp"
        sub="For the group chats: the deadline message written for you, and the cards to share."
      />

      <section className={`${panel} mb-4 flex flex-col gap-2.5 p-4`}>
        <h2 className="m-0 font-display text-base font-extrabold uppercase">Deadline message</h2>
        {message ? (
          <>
            <p className="m-0 whitespace-pre-line rounded-xl rounded-bl-sm bg-[#e6f4ec] px-3.5 py-3 text-[0.92rem] leading-relaxed text-[#14332a] dark:bg-[#134d37] dark:text-[#e9f5ee]">
              {message.replace(/\*/g, '')}
            </p>
            <div className="grid grid-cols-2 gap-2 lg:max-w-md">
              <button
                type="button"
                onClick={() => void copy(message, 'message')}
                className="min-h-[48px] rounded-full bg-[#d91414] font-extrabold text-white"
              >
                {copied === 'message' ? 'Copied' : 'Copy message'}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noreferrer"
                className="flex min-h-[48px] items-center justify-center rounded-full bg-[#1f7a4d] font-extrabold text-white no-underline"
              >
                Open WhatsApp
              </a>
            </div>
          </>
        ) : (
          <p className="m-0 text-sm text-ink-soft">No gameweek to come yet.</p>
        )}
      </section>

      <section className={`${panel} mb-4 overflow-hidden`}>
        <h2 className="m-0 px-4 pt-4 font-display text-base font-extrabold uppercase">
          Images{lastLabel && ` · ${lastLabel}`}
        </h2>
        {row(
          'Gameweek wrap',
          last
            ? 'Winner, top three, climber, player of the week, bench of the week'
            : 'Once a gameweek has points in',
          () => setOpen({ kind: 'wrap' }),
          !last || !teams.length,
        )}
        {row(
          'Price changes',
          priced ? `After ${label(priced)}, set ${pricedDate}` : 'Once Monday prices are set',
          () => setOpen({ kind: 'prices' }),
          !priced,
        )}
        <div className="flex flex-col gap-2.5 border-t border-line px-4 py-3">
          <span className="font-bold">
            A side&apos;s cards{' '}
            <span className="text-xs font-normal text-ink-soft">for each team&apos;s own chat</span>
          </span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Side">
            {sideList.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={side === s.id}
                onClick={() => setSide(s.id)}
                className={`min-h-tap min-w-[3.5rem] rounded-full px-3 font-extrabold ${side === s.id ? 'bg-ink text-surface' : 'ring-1 ring-line'}`}
              >
                {s.short_name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 lg:max-w-md">
            <button
              type="button"
              disabled={!picked || !last}
              onClick={() => picked && setOpen({ kind: 'side', side: picked.id })}
              className="min-h-[48px] rounded-full bg-[#1f7a4d] font-extrabold text-white disabled:opacity-40"
            >
              {picked ? `${picked.short_name}'s week` : 'Pick a side'}
            </button>
            <button
              type="button"
              disabled={!picked || !priced}
              onClick={() => picked && setOpen({ kind: 'sidePrices', side: picked.id })}
              className="min-h-[48px] rounded-full bg-[#1f7a4d] font-extrabold text-white disabled:opacity-40"
            >
              {picked ? `${picked.short_name}'s prices` : 'Pick a side'}
            </button>
            <button
              type="button"
              disabled={!picked || !last}
              onClick={() => picked && setOpen({ kind: 'sideSeason', side: picked.id })}
              className="col-span-2 min-h-[48px] rounded-full bg-[#1f7a4d] font-extrabold text-white disabled:opacity-40"
            >
              {picked ? `${picked.short_name}'s season` : 'Pick a side'}
            </button>
          </div>
        </div>
      </section>

      <section className={`${panel} mb-4 flex flex-col gap-2.5 p-4`}>
        <h2 className="m-0 font-display text-base font-extrabold uppercase">Invite link</h2>
        <p className="m-0 text-sm text-ink-soft">
          The link to the game. In WhatsApp it shows the club badge and what the game is.
        </p>
        <div className="grid grid-cols-2 gap-2 lg:max-w-md">
          <button
            type="button"
            onClick={() => void copy(invite, 'invite')}
            className="min-h-[48px] rounded-full ring-1 ring-line font-extrabold"
          >
            {copied === 'invite' ? 'Copied' : 'Copy link'}
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`Join Felixstowe HC Fantasy Hockey: pick 15 club players, captain one, beat your teammates. ${invite}`)}`}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-[48px] items-center justify-center rounded-full bg-[#1f7a4d] font-extrabold text-white no-underline"
          >
            Send in WhatsApp
          </a>
        </div>
      </section>

      {open?.kind === 'wrap' && last && (
        <CardSheet
          title={`${lastLabel} wrapped`}
          fileName={`fhc-${lastLabel.toLowerCase()}-wrapped.png`}
          onClose={() => setOpen(null)}
          // Every side's season card goes with the wrap, one share (sides
          // with nobody played yet left out).
          more={sideList
            .filter((sd) => sideGames.data?.some((r) => r.fixture.side_id === sd.id))
            .map((sd) => {
              const c = seasonCard(sd);
              return { fileName: c.fileName, card: c.card };
            })}
          renderKey={`${sideGames.dataUpdatedAt}`}
        >
          <WrapCard
            gw={lastLabel}
            date={formatShortDate(last.start_date)}
            teams={teams}
            points={points}
            players={byId}
            sideShort={sideShort}
            playedFor={played.data ?? new Map()}
          />
        </CardSheet>
      )}
      {open?.kind === 'prices' && priced && (
        <CardSheet
          title="Price changes"
          fileName={`fhc-prices-after-${label(priced).toLowerCase()}.png`}
          onClose={() => setOpen(null)}
        >
          <PricesCard
            gw={label(priced)}
            date={pricedDate}
            moves={moves.data ?? []}
            players={byId}
            sideShort={sideShort}
            nextDeadline={nextDeadline}
          />
        </CardSheet>
      )}
      {open?.kind === 'side' &&
        last &&
        (() => {
          const s = sideList.find((x) => x.id === open.side)!;
          const theirs = cardPlayers
            .filter((p) => played.data?.get(p.id)?.includes(s.id))
            .map((p) => ({
              player: p,
              points: points.get(p.id) ?? 0,
              season: seasonPoints.data?.get(p.id) ?? 0,
            }));
          const formations = settings.data?.formations?.length
            ? settings.data.formations
            : DEFAULT_FORMATIONS;
          const squad: SidePlayer[] = theirs.map((r) => ({
            id: r.player.id,
            name: r.player.name,
            position: r.player.position as Position,
            points: r.points,
          }));
          const key = `${s.id}:${last.id}`;
          const lineup = sideLineup(squad, formations, starters.get(key));
          const nameOf = (id: number) => shortName(squad.find((p) => p.id === id)?.name ?? '');
          const chip = (id: number, on: boolean, onClick: () => void) => (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={onClick}
              className={`min-h-tap rounded-full px-3 text-sm font-bold ${on ? 'bg-[#1f7a4d] text-white' : 'ring-1 ring-line'}`}
            >
              {nameOf(id)}{' '}
              <span className="opacity-70">{squad.find((p) => p.id === id)?.points}</span>
            </button>
          );
          const chooser = lineup.bench.length > 0 && (
            <div className="flex w-full flex-col gap-2 rounded-xl bg-paper p-3 text-sm">
              <span className="font-bold">
                {bringOn === null
                  ? 'Change the bench: tap who comes on'
                  : `Bring on ${nameOf(bringOn)} for:`}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {bringOn === null
                  ? lineup.bench.map((id) =>
                      chip(id, false, () => {
                        setBringOn(id);
                        setSwapNote(null);
                      }),
                    )
                  : lineup.starters.map((id) =>
                      chip(id, false, () => {
                        const next = swapOn(squad, formations, lineup.starters, bringOn, id);
                        if (next) {
                          setStarters(new Map(starters).set(key, next));
                          setSwapNote(null);
                        } else {
                          setSwapNote(
                            `${nameOf(bringOn)} for ${nameOf(id)} isn't an allowed formation (or leaves no keeper).`,
                          );
                        }
                        setBringOn(null);
                      }),
                    )}
              </div>
              {swapNote && <span className="text-[#b3261e] dark:text-[#ff8a97]">{swapNote}</span>}
              <div className="flex gap-3">
                {bringOn !== null && (
                  <button
                    type="button"
                    onClick={() => setBringOn(null)}
                    className="min-h-tap font-semibold text-ink-soft"
                  >
                    Cancel
                  </button>
                )}
                {starters.has(key) && bringOn === null && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = new Map(starters);
                      next.delete(key);
                      setStarters(next);
                    }}
                    className="min-h-tap font-semibold text-brand underline"
                  >
                    Back to the top scorers
                  </button>
                )}
              </div>
            </div>
          );
          return (
            <CardSheet
              title={`${s.short_name} this week`}
              fileName={`fhc-${s.short_name.toLowerCase()}-${lastLabel.toLowerCase()}.png`}
              onClose={() => {
                setOpen(null);
                setBringOn(null);
                setSwapNote(null);
              }}
              extra={chooser}
              renderKey={lineup.starters.join(',')}
            >
              <SideWeekCard
                gw={lastLabel}
                side={s}
                fixtures={(fixtures.data ?? []).filter(
                  (f) => f.gameweek_id === last.id && f.side_id === s.id,
                )}
                played={theirs}
                ownership={ownership.data ?? new Map()}
                teams={teams}
                formations={formations}
                starters={lineup.starters}
                potm={
                  new Set(
                    (potm.data ?? []).filter((r) => r.side_id === s.id).map((r) => r.player_id),
                  )
                }
                bought={
                  new Map(
                    theirs.map((r) => [
                      r.player.id,
                      before
                        ? (ownership.data?.get(r.player.id)?.picked ?? 0) -
                          (ownedBefore.data?.get(r.player.id)?.picked ?? 0)
                        : 0,
                    ]),
                  )
                }
              />
            </CardSheet>
          );
        })()}
      {open?.kind === 'sideSeason' &&
        last &&
        (() => {
          const s = sideList.find((x) => x.id === open.side)!;
          const c = seasonCard(s);
          return (
            <CardSheet
              title={`${s.short_name} season so far`}
              fileName={c.fileName}
              onClose={() => setOpen(null)}
              height={c.height}
            >
              {c.card}
            </CardSheet>
          );
        })()}
      {open?.kind === 'sidePrices' &&
        priced &&
        (() => {
          const s = sideList.find((x) => x.id === open.side)!;
          const bought = cardPlayers
            .filter((p) => p.side_id === s.id)
            .map((p) => ({ p, n: market.data?.get(p.id)?.transfers_in ?? 0 }))
            .sort((a, b) => b.n - a.n)[0];
          return (
            <CardSheet
              title={`${s.short_name} prices`}
              fileName={`fhc-${s.short_name.toLowerCase()}-prices-${label(priced).toLowerCase()}.png`}
              onClose={() => setOpen(null)}
            >
              <SidePricesCard
                gw={label(priced)}
                date={pricedDate}
                side={s}
                players={cardPlayers}
                moves={moves.data ?? []}
                mostBought={
                  bought && bought.n > 0 ? { name: bought.p.name, teams: bought.n } : null
                }
                nextDeadline={nextDeadline}
              />
            </CardSheet>
          );
        })()}
    </>
  );
}
