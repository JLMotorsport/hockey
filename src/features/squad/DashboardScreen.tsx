import { chipName } from '@/lib/chips';
import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { defaultGameweek } from '@/lib/gameweek';
import { liveGameweek, ordinal, weekSpread } from '@/lib/home';
import { useWide } from '@/lib/useWide';
import { ArrowButton } from './ArrowButton';
import { ErrorText, Loading } from '@/components/ui';
import { useAuth } from '@/lib/auth/AuthProvider';
import { formatWeekdayTime, gameweekLabel, shortName } from '@/lib/format';
import {
  keys,
  scoringGameweeks,
  nextOpenGameweek,
  useGameweeks,
  useLeagueTable,
  usePlayers,
  useSides,
  useSeasonPoints,
  squadTotal,
  useChips,
  useSettings,
  useSquad,
  useFixtures,
  useGameweekSides,
  usePlayedSides,
  useGameweekSummary,
  useTransferHits,
} from '@/lib/queries';
import { useTransitionClick } from '@/lib/navTransition';
import { requireSupabase } from '@/lib/supabase';
import { SquadPitch } from './SquadPitch';
import { formatPrice } from '@/lib/squad';
import { useTeamValue } from '@/lib/teamValue';
import { CardSheet } from '@/features/share/ShareCard';
import { MyWeekCard } from '@/features/share/cards';
import { pointsBySide } from '@/lib/shareCards';
import { isBye } from '@/lib/form';

export function DashboardScreen() {
  const { session, profile } = useAuth();
  const gameweeks = useGameweeks();
  const players = usePlayers();
  const sides = useSides();
  const table = useLeagueTable();
  const seasonPoints = useSeasonPoints();
  const all = gameweeks.data ?? [];
  const next = nextOpenGameweek(all);
  const settings = useSettings(); // also loaded now so Pick Team opens straight away
  const locked = scoringGameweeks(all, settings.data?.scoring_from);
  const last = locked.at(-1);
  const userId = session?.user.id;
  const [params, setParams] = useSearchParams();
  const transitionClick = useTransitionClick();
  const wide = useWide();
  // Past gameweeks plus the one being picked for, oldest first.
  const browsable = next ? [...locked, next] : locked;
  const viewing =
    browsable.find((g) => g.id === Number(params.get('gw'))) ?? defaultGameweek(browsable);
  const viewingIndex = viewing ? browsable.findIndex((g) => g.id === viewing.id) : -1;
  const viewingUpcoming = Boolean(viewing && next && viewing.id === next.id);
  const upcoming = useSquad(userId, next?.id);
  const chips = useChips(userId);
  const chipFor = (gw: number | undefined) => chips.data?.find((c) => c.gameweek_id === gw);
  const history = useQueries({
    queries: locked.map((gw) => ({
      queryKey: keys.squad(userId ?? '', gw.id),
      enabled: Boolean(userId),
      queryFn: async () => {
        const { data, error } = await requireSupabase().rpc('squad_for', {
          p_user: userId as string,
          p_gameweek: gw.id,
        });
        if (error) throw error;
        return data;
      },
    })),
  });

  const hits = useTransferHits(
    userId,
    locked.map((g) => g.id),
  );
  // Your points by side (board): which side each of your players played for.
  const fixtures = useFixtures();
  const playedSides = usePlayedSides(
    history.flatMap((h) => (h.data ?? []).map((r) => r.player_id)),
  );
  // Live cards (fixture until synced) only over the live weekend, as Home.
  const liveGw = liveGameweek(all);
  // Share my week (WhatsApp board 6): the week being looked at, once it's played.
  const [sharing, setSharing] = useState(false);
  const teamValue = useTeamValue(userId);
  const summary = useGameweekSummary(
    viewing && !viewingUpcoming && sharing ? viewing.id : undefined,
  );
  const playedFor = useGameweekSides(
    viewing && !viewingUpcoming && sharing ? viewing.id : undefined,
  );

  if (!session) return <Navigate to="/login" replace />;
  if (gameweeks.isLoading || players.isLoading || sides.isLoading) return <Loading />;
  if (gameweeks.error) return <ErrorText error={gameweeks.error} />;

  const me = table.data?.find((r) => r.user_id === userId);
  const viewedRows = viewingUpcoming
    ? (upcoming.data ?? [])
    : (history[locked.findIndex((g) => g.id === viewing?.id)]?.data ?? []);
  const viewedLabel = viewing ? gameweekLabel(viewing, all).split(' ')[0] : '';
  const go = (i: number) => {
    const gw = browsable[i];
    if (gw) setParams({ gw: String(gw.id) }, { replace: true });
  };

  const weekTotals = locked.map((gw, i) => ({
    gw,
    i,
    pts: squadTotal(history[i]?.data) - (hits.get(gw.id) ?? 0),
  }));
  const viewedHit = viewing && !viewingUpcoming ? (hits.get(viewing.id) ?? 0) : 0;
  const bestWeek = Math.max(1, ...weekTotals.map((w) => w.pts));
  const chipWeeks = weekTotals.filter((w) => chipFor(w.gw.id));
  const daysLeft = next
    ? Math.max(0, Math.ceil((new Date(next.deadline).getTime() - Date.now()) / 86_400_000))
    : 0;

  // My week's card: rank and movement from gameweek_summary (0051), the rest
  // from this squad and last week's.
  const mine = summary.data?.find((r) => r.user_id === userId);
  const viewedIndex = locked.findIndex((g) => g.id === viewing?.id);
  const lastWeek = new Set(
    (viewedIndex > 0 ? (history[viewedIndex - 1]?.data ?? []) : []).map((r) => r.player_id),
  );
  const player = (id: number) => players.data?.find((p) => p.id === id);
  // The side(s) they played for that week; their usual side if they didn't play.
  const sideOf = (id: number) =>
    (playedFor.data?.get(id) ?? [player(id)?.side_id ?? 0])
      .map((sid) => sides.data?.find((x) => x.id === sid)?.short_name)
      .filter(Boolean)
      .join('/');
  // The players who scored for the team: those who count, and a starter who
  // didn't play keeps their training (0044).
  const starters = viewedRows.filter((r) => r.counts || r.bench_order === null);
  const armband = viewedRows.find((r) => r.doubled) ?? viewedRows.find((r) => r.is_captain);
  const buy =
    viewedIndex > 0
      ? [...starters]
          .filter((r) => !lastWeek.has(r.player_id))
          .sort((x, y) => y.points - x.points)[0]
      : undefined;
  const shareSheet = sharing && viewing && !viewingUpcoming && (
    <CardSheet
      title="Share your week"
      fileName={`fhc-${(viewedLabel ?? '').toLowerCase()}-${(profile?.team_name ?? 'my-team').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`}
      onClose={() => setSharing(false)}
    >
      <MyWeekCard
        gw={viewedLabel ?? ''}
        team={profile?.team_name ?? ''}
        manager={profile?.display_name ?? ''}
        points={squadTotal(viewedRows) - viewedHit}
        rank={mine?.rank_after ?? null}
        moved={mine && mine.total > mine.points ? mine.rank_before - mine.rank_after : 0}
        captain={
          armband
            ? { name: shortName(player(armband.player_id)?.name ?? ''), points: armband.points }
            : null
        }
        bestBuy={
          buy ? { name: shortName(player(buy.player_id)?.name ?? ''), points: buy.points } : null
        }
        top={[...starters]
          .sort((x, y) => y.points - x.points)
          .slice(0, 3)
          .map((r) => ({
            name: player(r.player_id)?.name ?? '',
            side: sideOf(r.player_id),
            points: r.points,
            captain: r.player_id === armband?.player_id,
          }))}
        season={me ? `${me.total} pts · ${ordinal(me.rank)} overall` : ''}
        value={
          teamValue
            ? `Value £${formatPrice(teamValue.value)}m${
                teamValue.value === teamValue.budget
                  ? ''
                  : ` ${teamValue.value > teamValue.budget ? '▲' : '▼'} £${formatPrice(Math.abs(teamValue.value - teamValue.budget))}m`
              }`
            : undefined
        }
      />
    </CardSheet>
  );

  // What your team got from each side's players: this gameweek big, the
  // season below. Your usual side for a week a player didn't play.
  const bySide = pointsBySide(
    locked.map((g, i) => ({ gameweek: g.id, rows: history[i]?.data ?? [] })),
    (pid, gw) => playedSides.data?.get(`${pid}:${gw}`) ?? player(pid)?.side_id,
  );
  const sideRow = (sides.data ?? []).map((sd) => {
    const weeks = bySide.get(sd.id);
    const total = [...(weeks?.values() ?? [])].reduce((n, p) => n + p, 0);
    const thisWeek = viewing ? weeks?.get(viewing.id) : undefined;
    const played = (fixtures.data ?? []).some(
      (f) => f.side_id === sd.id && f.gameweek_id === viewing?.id && !isBye(f.opponent),
    );
    return { sd, total, thisWeek, played };
  });
  const bySideRow = viewing && !viewingUpcoming && viewedRows.length > 0 && (
    <section className="mb-2" aria-label="Your points by side">
      <p className="mb-1 mt-0 flex justify-between px-0.5 text-[0.7rem] text-ink-soft">
        <span className="font-display font-extrabold uppercase tracking-wider">
          Your points by side
        </span>
        <span>{viewedLabel} · season below</span>
      </p>
      <div className="flex gap-1">
        {sideRow.map(({ sd, total, thisWeek, played }) => (
          <div
            key={sd.id}
            className={`flex min-w-0 flex-1 flex-col items-center rounded-[10px] bg-surface py-1.5 shadow-card dark:shadow-none ${played ? '' : 'opacity-55'}`}
          >
            <span className="font-display text-xs font-extrabold text-brand">{sd.short_name}</span>
            <span className="display-num text-[1.35rem]">{played ? (thisWeek ?? 0) : '-'}</span>
            <span className="text-[0.66rem] text-ink-soft">{total}</span>
          </div>
        ))}
      </div>
    </section>
  );

  const scoreboard = (
    <>
      {shareSheet}
      {/* Scoreboard: the week you're looking at, big, with arrows either side. */}
      {viewing ? (
        <section className="hero !mb-2 !pb-2 !pt-1.5">
          <div className="flex items-center gap-1.5">
            <ArrowButton
              label="Previous gameweek"
              disabled={viewingIndex <= 0}
              onClick={() => go(viewingIndex - 1)}
              d="M15 6l-6 6 6 6"
            />
            <div className="flex min-w-0 flex-1 items-center justify-center gap-3">
              <div className="flex flex-col items-center leading-none">
                <span className="font-display text-xs font-bold uppercase text-white/85">
                  {viewingUpcoming
                    ? 'Your team'
                    : `${viewedLabel} · ${gameweekLabel(viewing, all)
                        .replace(/^GW\d+ /, '')
                        .replace(/[()]/g, '')}`}
                </span>
                <span className="display-num text-[2.9rem] leading-[0.95]">
                  {viewingUpcoming ? viewedLabel : squadTotal(viewedRows) - viewedHit}
                </span>
                <span className="text-[0.7rem] text-white/85">
                  {viewingUpcoming
                    ? 'next up'
                    : viewedHit
                      ? `points (-${viewedHit} transfers)`
                      : 'points'}
                </span>
              </div>
              <div className="flex min-w-0 flex-col gap-1 border-l border-white/30 pl-3 text-xs">
                <span>
                  <span className="text-white/80">Total</span>{' '}
                  <b className="display-num text-lg">{me?.total ?? 0}</b>
                </span>
                <span className="whitespace-nowrap">
                  <span className="text-white/80">Position</span>{' '}
                  <b className="display-num text-lg">{me?.rank ? ordinal(me.rank) : '-'}</b>
                  <span className="text-white/80"> of {table.data?.length ?? 0}</span>
                </span>
                {chipFor(viewing.id) && (
                  <span className="self-start rounded-full bg-black/25 px-2 py-px text-[0.7rem]">
                    {chipName(chipFor(viewing.id)!.chip)}
                  </span>
                )}
                {!viewingUpcoming && viewedRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSharing(true)}
                    className="mt-0.5 flex min-h-[32px] items-center gap-1.5 self-start rounded-full bg-white px-3 text-xs font-extrabold text-[#c81e1e]"
                  >
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      className="h-3.5 w-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 15V3M7 8l5-5 5 5M5 14v6h14v-6" />
                    </svg>
                    Share my week
                  </button>
                )}
              </div>
            </div>
            <ArrowButton
              label="Next gameweek"
              disabled={viewingIndex >= browsable.length - 1}
              onClick={() => go(viewingIndex + 1)}
              d="M9 6l6 6-6 6"
            />
          </div>
        </section>
      ) : (
        <section className="hero">
          <h1 className="m-0 text-3xl leading-none">{profile?.team_name}</h1>
        </section>
      )}
      {bySideRow}
    </>
  );
  const pitch = (
    <>
      {viewing && (
        <section className="mb-4">
          {viewedRows.length > 0 ? (
            <SquadPitch
              rows={viewedRows}
              players={players.data ?? []}
              sides={sides.data ?? []}
              showPoints={!viewingUpcoming}
              gameweekId={viewingUpcoming ? last?.id : viewing.id}
              seasonPoints={seasonPoints.data}
              chip={chipFor(viewing.id)}
              fixturesFor={viewingUpcoming ? viewing.id : undefined}
              // The live weekend: each player's fixture until their match has synced.
              live={!viewingUpcoming && viewing.id === liveGw?.id}
              compact
              wide={wide}
              // A PC: the pitch fills the window's height beside the right-hand column.
              fieldClass={wide ? 'h-[max(28rem,calc(100dvh-21rem))]' : undefined}
            />
          ) : (
            <div className="card text-center">
              <p className="muted mb-3">
                {viewingUpcoming ? 'No squad picked yet.' : 'You had no squad this gameweek.'}
              </p>
              {viewingUpcoming && (
                <Link className="btn" to="/transfers">
                  Pick your squad
                </Link>
              )}
            </div>
          )}
        </section>
      )}
    </>
  );
  const noWeeks = <>{!viewing && <p className="muted">No gameweeks yet.</p>}</>;
  const season = (
    <>
      {weekTotals.length > 0 && (
        <section className="card">
          <h2>Your season</h2>
          <div className="flex h-36 items-end gap-3 overflow-x-auto pb-1">
            {weekTotals.map(({ gw, i, pts }) => (
              <Link
                key={gw.id}
                to={`/teams/${userId}?gw=${gw.id}`}
                className="flex w-12 shrink-0 flex-col items-center gap-1 text-ink no-underline hover:no-underline"
                aria-label={`GW${i + 1}: ${pts} points${chipFor(gw.id) ? `, ${chipName(chipFor(gw.id)!.chip)}` : ''}`}
              >
                <span className="display-num text-lg">{pts}</span>
                <span
                  className={`w-9 rounded-t-md ${chipFor(gw.id) ? 'bg-[#16181d] dark:bg-white' : 'bg-brand'}`}
                  style={{ height: `${Math.max(4, Math.round((pts / bestWeek) * 88))}px` }}
                />
                <span className="muted text-xs">GW{i + 1}</span>
              </Link>
            ))}
          </div>
          {chipWeeks.length > 0 && (
            <p className="muted mt-2 text-sm">
              Dark bars: chips played (
              {chipWeeks.map((w) => `${chipName(chipFor(w.gw.id)!.chip)} GW${w.i + 1}`).join(', ')})
            </p>
          )}
        </section>
      )}
    </>
  );
  const totw = (
    <>
      {last && (
        <Link
          to="/team-of-the-week"
          className="mb-4 flex min-h-tap items-center gap-3 rounded-2xl bg-[#16181d] px-4 py-3 text-white no-underline hover:no-underline"
        >
          <span className="flex flex-1 flex-col">
            <span className="text-xs uppercase tracking-wider text-white/80">
              {gameweekLabel(last, all).split(' ')[0]}
            </span>
            <span className="font-display text-2xl font-extrabold uppercase">Team of the week</span>
          </span>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 6l6 6-6 6" />
          </svg>
        </Link>
      )}
    </>
  );
  const nextBar = (
    <>
      {/* What's next, always in view: sits on the tab bar on phones. */}
      {next && (
        <>
          <div className="fixed inset-x-0 bottom-[calc(4rem+1px+env(safe-area-inset-bottom))] z-20 flex items-center gap-3 border-t border-line bg-surface py-1.5 pl-4 pr-2 sm:sticky sm:bottom-4 sm:mt-4 sm:rounded-2xl sm:border sm:pr-3 sm:shadow-card">
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="text-[0.62rem] uppercase tracking-wider text-ink-soft">
                {gameweekLabel(next, all).split(' ')[0]} deadline
              </span>
              <span className="display-num truncate text-lg">
                {formatWeekdayTime(next.deadline)}
                {daysLeft > 0 && (
                  <span className="text-sm text-ink-soft">
                    {' '}
                    · {daysLeft} day{daysLeft === 1 ? '' : 's'}
                  </span>
                )}
              </span>
            </span>
            <Link
              to={upcoming.data?.length ? '/squad' : '/transfers'}
              onClick={transitionClick(upcoming.data?.length ? '/squad' : '/transfers', 'forward')}
              className="btn shrink-0 px-5"
            >
              {upcoming.data?.length ? 'Make changes' : 'Pick squad'}
            </Link>
          </div>
          <div className="h-16 sm:hidden" />
        </>
      )}
    </>
  );

  // A PC: the scoreboard and pitch on the left, the week and season beside it.
  if (wide) {
    const counted = viewingUpcoming
      ? []
      : [...viewedRows]
          .filter((r) => r.counts)
          .sort((x, y) => y.points - x.points)
          .slice(0, 5);
    const name = (id: number) => players.data?.find((pl) => pl.id === id);
    const isLatest = viewing?.id === last?.id;
    const spread = weekSpread(table.data ?? []);
    return (
      <div className="grid grid-cols-[40rem_minmax(0,1fr)] items-start gap-5 pt-5 [&_.hero]:mt-0">
        <div>
          {scoreboard}
          {pitch}
          {noWeeks}
        </div>
        <div className="flex flex-col gap-4 [&>*]:!mb-0 [&>*]:!mt-0">
          {viewing && !viewingUpcoming && (
            <section className="card">
              <h2>{viewedLabel}</h2>
              <div className="grid grid-cols-3 gap-2.5">
                {(
                  [
                    [squadTotal(viewedRows) - viewedHit, 'Your points', true],
                    ...(isLatest
                      ? ([
                          [spread.average, 'Average', false],
                          [spread.highest, 'Highest', false],
                        ] as const)
                      : []),
                  ] as const
                ).map(([value, label, mine]) => (
                  <div
                    key={label}
                    className={`flex flex-col items-center rounded-xl py-3 ${mine ? 'bg-brand text-white' : 'bg-black/[0.04] dark:bg-[#1f232c]'}`}
                  >
                    <span className="display-num text-[2.1rem] leading-none">{value}</span>
                    <span className="text-sm font-semibold">{label}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {counted.length > 0 && (
            <section className="card">
              <h2>Your players this week</h2>
              <ul>
                {counted.map((r) => {
                  const pl = name(r.player_id);
                  return (
                    <li
                      key={r.player_id}
                      className="flex min-h-[2.5rem] items-center gap-2.5 border-t border-line first:border-0"
                    >
                      <span className="w-9 shrink-0 rounded-md bg-[#16181d] py-0.5 text-center font-display text-xs font-bold text-white">
                        {sides.data?.find((sd) => sd.id === pl?.side_id)?.short_name}
                      </span>
                      <span className="flex-1 font-semibold">
                        {pl?.name}
                        {r.is_captain && ' (C)'}
                      </span>
                      <span className="font-extrabold">{r.points}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {season}
          {totw}
          {nextBar}
        </div>
      </div>
    );
  }

  return (
    <>
      {scoreboard}
      {pitch}
      {noWeeks}
      {season}
      {totw}
      {nextBar}
    </>
  );
}
