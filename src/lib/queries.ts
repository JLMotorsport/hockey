import { seasonStats, type StatRow } from './playerStats';
import { isActive, type FlagStatus, type PlayerFlag } from './playerStatus';
import type { FdrPlace } from './fdr';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { DEFAULT_FORMATIONS } from './formation';
import { ukToday } from './gameweek';
import { trainingByGameweek, trainingPoints } from './training';
import { requireSupabase } from './supabase';
import type { Position } from './scoring';
import type { Database } from '@/types/database';

type Tables = Database['public']['Tables'];
export type Side = Tables['sides']['Row'];
export type Gameweek = Tables['gameweeks']['Row'];
export type Settings = Tables['league_settings']['Row'];
export type Player = Omit<Tables['players']['Row'], 'position'> & { position: Position };
export type Fixture = Tables['fixtures']['Row'];
export type Performance = Tables['performances']['Row'];
export type LeagueRow = Database['public']['Functions']['league_table']['Returns'][number];
export type SquadRow = Database['public']['Functions']['squad_for']['Returns'][number];

/** A squad's score: the starting 11 after auto-subs (captain already doubled). */
export function squadTotal(rows: SquadRow[] | null | undefined): number {
  // A starter who didn't play keeps their training point (0044), as league_table().
  return (rows ?? []).reduce(
    (sum, r) => sum + (r.counts ? r.points : r.bench_order === null ? (r.training ?? 0) : 0),
    0,
  );
}

// Supabase returns errors rather than throwing; TanStack Query wants a throw.
function unwrap<T>(result: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (result.error) throw new Error(result.error.message);
  return result.data as NonNullable<T>;
}

export const keys = {
  sides: ['sides'] as const,
  players: ['players'] as const,
  gameweeks: ['gameweeks'] as const,
  settings: ['settings'] as const,
  fixtures: ['fixtures'] as const,
  fixture: (id: number) => ['fixture', id] as const,
  table: ['league-table'] as const,
  seasonPoints: ['season-points'] as const,
  squad: (userId: string, gameweekId: number) => ['squad', userId, gameweekId] as const,
  chips: (userId: string) => ['chips', userId] as const,
  profile: (id: string) => ['profile', id] as const,
  adminUsers: ['admin-users'] as const,
  priceTrend: ['price-trend'] as const,
  pricing: ['gameweek-pricing'] as const,
};

export function useSides() {
  return useQuery({
    queryKey: keys.sides,
    queryFn: async () =>
      unwrap(await requireSupabase().from('sides').select('*').order('sort_order').order('id')),
  });
}

export function usePlayers() {
  return useQuery({
    queryKey: keys.players,
    queryFn: async () =>
      unwrap(await requireSupabase().from('players').select('*').order('name')) as Player[],
  });
}

export function useGameweeks() {
  return useQuery({
    queryKey: keys.gameweeks,
    queryFn: async () =>
      unwrap(await requireSupabase().from('gameweeks').select('*').order('start_date')),
  });
}

/** An RPC that doesn't exist yet (its migration hasn't been run). */
export const missingRpc = (error: { code?: string }) =>
  error.code === 'PGRST202' || error.code === '42883';

export function useSettings() {
  return useQuery({
    queryKey: keys.settings,
    queryFn: async () => {
      const row = unwrap(
        await requireSupabase().from('league_settings').select('*').eq('id', 1).single(),
      );
      // Before migration 0005 is applied there is no formations column.
      return { ...row, formations: row.formations ?? DEFAULT_FORMATIONS };
    },
  });
}

export function useFixtures() {
  return useQuery({
    queryKey: keys.fixtures,
    queryFn: async () =>
      unwrap(await requireSupabase().from('fixtures').select('*').order('kickoff')),
  });
}

export function useFixtureDetail(id: number) {
  return useQuery({
    queryKey: keys.fixture(id),
    queryFn: async () => {
      const db = requireSupabase();
      const fixture = unwrap(await db.from('fixtures').select('*').eq('id', id).single());
      const performances = unwrap(await db.from('performances').select('*').eq('fixture_id', id));
      // Players a manager took off, kept off by the sync (0050); managers only.
      const removed = await db
        .from('performances_removed')
        .select('player_id')
        .eq('fixture_id', id);
      return {
        fixture,
        performances,
        removedCount: removed.error ? 0 : (removed.data ?? []).length,
      };
    },
  });
}

/** Teams that have never saved a squad (migration 0023); empty before it's run. */
export function useTeamsWithoutSquad() {
  return useQuery({
    queryKey: ['teams-without-squad'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('teams_without_squad');
      if (error) {
        // Before 0023: nobody is shown as missing a team. Any other failure is an
        // error, not "everyone has a team" (the Users page would say so).
        if (missingRpc(error)) return new Set<string>();
        throw new Error(error.message);
      }
      return new Set<string>(data ?? []);
    },
  });
}

export type TransferSummary = { used: number; free: number; hit: number };

/**
 * Transfers made, free transfers going in, and the points hit, for one
 * manager and gameweek (migration 0024). Null before the migration is run,
 * or for someone else's squad before the deadline.
 */
export function transferSummaryQuery(userId: string | undefined, gameweekId: number | undefined) {
  return {
    queryKey: ['transfer-summary', userId ?? '', gameweekId ?? 0],
    enabled: Boolean(userId && gameweekId),
    queryFn: async (): Promise<TransferSummary | null> => {
      const { data, error } = await requireSupabase().rpc('transfer_summary', {
        p_user: userId!,
        p_gameweek: gameweekId!,
      });
      if (error) return null;
      return data[0] ?? null;
    },
  };
}

/** Points off each gameweek for extra transfers, by gameweek id (0 when none). */
export function useTransferHits(userId: string | undefined, gameweekIds: number[]) {
  const results = useQueries({
    queries: gameweekIds.map((id) => transferSummaryQuery(userId, id)),
  });
  return new Map(gameweekIds.map((id, i) => [id, results[i]?.data?.hit ?? 0]));
}

/** Each manager's points per counted gameweek, after hits (0027): user -> gameweek -> points. */
export function useLeaguePoints() {
  return useQuery({
    queryKey: [...keys.table, 'points'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('league_points');
      const byUser = new Map<string, Map<number, number>>();
      if (error) {
        // Before the migration is run, nothing; any other failure retries.
        if (missingRpc(error)) return byUser;
        throw new Error(error.message);
      }
      for (const r of data) {
        const m = byUser.get(r.user_id) ?? new Map<number, number>();
        m.set(r.gameweek_id, r.points);
        byUser.set(r.user_id, m);
      }
      return byUser;
    },
  });
}

export interface CupSeed {
  seed: number;
  /** Null when the account has since been deleted. */
  user_id: string | null;
  team_name: string;
  display_name: string;
}

/** The Cup's entrants and seeds, frozen at its first deadline (0035); empty before. */
export function useCupDraw(started: boolean) {
  return useQuery({
    queryKey: ['cup-draw'],
    enabled: started,
    queryFn: async (): Promise<CupSeed[]> => {
      const { data, error } = await requireSupabase().rpc('cup_draw');
      if (error) {
        if (missingRpc(error)) return [];
        throw new Error(error.message);
      }
      return data ?? [];
    },
  });
}

/**
 * Where each fixture's opponent sits in its league table (0028), for fixture
 * difficulty. Empty for everyone but the super user until it's switched on,
 * and before the migration is run.
 */
export function useFixturePlaces(userId: string | undefined) {
  return useQuery({
    queryKey: ['fixture-places', userId ?? ''],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('fixture_difficulty');
      const places = new Map<number, FdrPlace>();
      if (error) return places;
      for (const r of data ?? [])
        places.set(r.fixture_id, {
          position: r.place,
          teams: r.teams,
          // Null when the sync couldn't find our side in the table.
          ours: r.our_place ?? null,
        });
      return places;
    },
  });
}

export function useLeagueTable() {
  return useQuery({
    queryKey: keys.table,
    queryFn: async () => unwrap(await requireSupabase().rpc('league_table')),
  });
}

/**
 * Every player's training points per gameweek (0048), for locked gameweeks
 * from training_from: player id -> gameweek id -> points. Training counts in
 * every gameweek total the app shows, as it does in the game.
 */
export function useTrainingByWeek() {
  const gameweeks = useGameweeks();
  const settings = useSettings();
  return useQuery({
    queryKey: ['training-by-week', gameweeks.dataUpdatedAt, settings.data?.training_from ?? ''],
    enabled: Boolean(gameweeks.data && settings.data),
    queryFn: async () => {
      let rows: { player_id: number; trained_on: string; session: number }[];
      try {
        rows = await fetchAll((from, to) =>
          requireSupabase()
            .from('training_attendance')
            .select('player_id, trained_on, session')
            .order('trained_on')
            .order('player_id')
            .order('session')
            .range(from, to),
        );
      } catch {
        rows = [];
      }
      return trainingByGameweek(rows, gameweeks.data ?? [], settings.data?.training_from, (iso) =>
        ukToday(new Date(iso)),
      );
    },
  });
}

/** Each player's season points: match points plus training. */
export function useSeasonPoints() {
  const match = useSeasonMatchPoints();
  const training = useTrainingByWeek();
  const data = useMemo(
    () =>
      match.data
        ? (() => {
            const out = new Map(match.data);
            for (const [id, weeks] of training.data ?? new Map<number, Map<number, number>>()) {
              let sum = 0;
              for (const v of weeks.values()) sum += v;
              out.set(id, (out.get(id) ?? 0) + sum);
            }
            return out;
          })()
        : undefined,
    [match.data, training.data],
  );
  return { ...match, data };
}

/** Season match points only (prices are set from these, 0006). */
function useSeasonMatchPoints() {
  return useQuery({
    queryKey: keys.seasonPoints,
    queryFn: async () => {
      const rows = unwrap(await requireSupabase().from('player_season_points').select('*'));
      return new Map(rows.map((r) => [r.player_id ?? 0, r.points ?? 0]));
    },
  });
}

export function useSquad(userId: string | undefined, gameweekId: number | undefined) {
  return useQuery({
    queryKey: keys.squad(userId ?? '', gameweekId ?? 0),
    enabled: Boolean(userId && gameweekId),
    queryFn: async () =>
      unwrap(
        await requireSupabase().rpc('squad_for', {
          p_user: userId as string,
          p_gameweek: gameweekId as number,
        }),
      ),
  });
}

/** Chips someone has played (others' only show once each deadline passes). */
export function useChips(userId: string | undefined) {
  return useQuery({
    queryKey: keys.chips(userId ?? ''),
    enabled: Boolean(userId),
    queryFn: async () =>
      unwrap(
        await requireSupabase()
          .from('chips_played')
          .select('chip, gameweek_id, side_id')
          .eq('user_id', userId as string),
      ),
  });
}

/** The side each manager says they play for (for mini leagues). */
export function useProfileSides() {
  return useQuery({
    queryKey: ['profile-sides'],
    queryFn: async () =>
      new Map(
        (
          await fetchAll((from, to) =>
            requireSupabase().from('profiles').select('id, side_id').order('id').range(from, to),
          )
        ).map((r) => [r.id, r.side_id] as [string, number | null]),
      ),
  });
}

export function useProfile(id: string | undefined) {
  return useQuery({
    queryKey: keys.profile(id ?? ''),
    enabled: Boolean(id),
    queryFn: async () =>
      unwrap(
        await requireSupabase()
          .from('profiles')
          .select('*')
          .eq('id', id as string)
          .single(),
      ),
  });
}

/**
 * Injured and unavailable players (0042) that are still showing, by player id.
 * Empty before the migration is run.
 */
export function usePlayerFlags() {
  return useQuery({
    queryKey: ['player-flags'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().from('player_status').select('*');
      const flags = new Map<number, PlayerFlag>();
      if (error) return flags;
      for (const r of data ?? []) {
        const flag: PlayerFlag = {
          status: r.status as FlagStatus,
          note: r.note,
          back_by: r.back_by,
          set_at: r.set_at,
          source: 'source' in r && r.source === 'pitchero' ? 'pitchero' : 'manager',
        };
        if (isActive(flag)) flags.set(r.player_id, flag);
      }
      return flags;
    },
  });
}

/** The training sessions a player checked in to (0048); empty before it. */
export function usePlayerTraining(playerId: number | undefined) {
  return useQuery({
    queryKey: ['training', playerId ?? 0],
    enabled: Boolean(playerId),
    queryFn: async () => {
      const { data, error } = await requireSupabase()
        .from('training_attendance')
        .select('trained_on, session')
        .eq('player_id', playerId!);
      if (error) return [] as { trained_on: string; session: number }[];
      return data ?? [];
    },
  });
}

/**
 * Each player's training points for a gameweek (0048): sessions checked in to
 * after the previous deadline's day, up to this one's, at most 5. None before
 * league_settings.training_from. As training_points() in the database.
 */
export function useGameweekTraining(
  gameweek: { id: number; start_date: string; deadline: string } | undefined,
  gameweeks: { start_date: string; deadline: string }[],
  trainingFrom: string | null | undefined,
) {
  const previous = gameweek
    ? gameweeks
        .filter((g) => g.start_date < gameweek.start_date)
        .sort((a, b) => a.deadline.localeCompare(b.deadline))
        .at(-1)
    : undefined;
  const after = previous ? ukToday(new Date(previous.deadline)) : null;
  const upTo = gameweek ? ukToday(new Date(gameweek.deadline)) : '';
  const counts = Boolean(gameweek && trainingFrom && gameweek.start_date >= trainingFrom);
  return useQuery({
    queryKey: ['gameweek-training', gameweek?.id ?? 0, after, upTo, counts],
    enabled: Boolean(gameweek),
    queryFn: async () => {
      const points = new Map<number, number>();
      if (!counts) return points;
      // Paged: a long window (Christmas) can pass the API's 1,000 rows.
      let data: { player_id: number; trained_on: string; session: number }[];
      try {
        data = await fetchAll((from, to) => {
          let query = requireSupabase()
            .from('training_attendance')
            .select('player_id, trained_on, session')
            .lte('trained_on', upTo);
          if (after) query = query.gt('trained_on', after);
          return query.order('trained_on').order('player_id').order('session').range(from, to);
        });
      } catch {
        return points;
      }
      const byPlayer = new Map<number, { trained_on: string; session: number }[]>();
      for (const r of data) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);
      for (const [id, sessions] of byPlayer) points.set(id, trainingPoints(sessions, after, upTo));
      return points;
    },
  });
}

/** Managers: every check-in (0044), and the Pitchero names linked to players. */
export function useTrainingAdmin() {
  return useQuery({
    queryKey: ['training-admin'],
    queryFn: async () => {
      const db = requireSupabase();
      // Every check-in of the season, a page at a time (past 1,000 rows by December).
      const [days, aliases] = await Promise.all([
        fetchAll((from, to) =>
          db
            .from('training_attendance')
            .select('player_id, trained_on, session')
            .order('trained_on')
            .order('player_id')
            .order('session')
            .range(from, to),
        ).catch(() => [] as { player_id: number; trained_on: string; session: number }[]),
        db.from('player_aliases').select('alias, player_id'),
      ]);
      return {
        days,
        aliases: new Map(
          (aliases.error ? [] : (aliases.data ?? [])).map((a) => [a.alias, a.player_id]),
        ),
      };
    },
  });
}

/** When each person last used the app: the super user only (0039), else empty. */
export function useLastSeen(enabled: boolean) {
  return useQuery({
    queryKey: ['lastSeen'],
    enabled,
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('last_seen_all');
      if (error) {
        if (missingRpc(error)) return new Map<string, string>();
        throw new Error(error.message);
      }
      return new Map((data ?? []).map((r) => [r.user_id, r.seen_at]));
    },
  });
}

export function useAdminUsers() {
  return useQuery({
    queryKey: keys.adminUsers,
    queryFn: async () => unwrap(await requireSupabase().rpc('admin_users')),
  });
}

/** The gameweek that squad changes made now apply to. */
export function nextOpenGameweek<G extends Pick<Gameweek, 'deadline'>>(
  gameweeks: G[],
  now = new Date(),
): G | undefined {
  return gameweeks.find((g) => new Date(g.deadline) > now);
}

/**
 * Locked gameweeks that count towards the league: from the week scoring
 * (re)started, if a manager restarted it (league_settings.scoring_from).
 */
export function scoringGameweeks<G extends Pick<Gameweek, 'deadline' | 'start_date'>>(
  gameweeks: G[],
  from: string | null | undefined,
  now = new Date(),
): G[] {
  return lockedGameweeks(gameweeks, now).filter((g) => !from || g.start_date >= from);
}

/** Gameweeks whose deadline has passed, oldest first. */
export function lockedGameweeks<G extends Pick<Gameweek, 'deadline'>>(
  gameweeks: G[],
  now = new Date(),
): G[] {
  return gameweeks.filter((g) => new Date(g.deadline) <= now);
}

/** Each player's latest weekly price change in tenths (+2 = up 0.2m). */
export function usePriceTrend() {
  return useQuery({
    queryKey: keys.priceTrend,
    queryFn: async () => {
      const rows = unwrap(await requireSupabase().from('player_price_trend').select('*'));
      return new Map(rows.map((r) => [r.player_id ?? 0, r.change ?? 0]));
    },
  });
}

/** Gameweeks whose weekly price changes are done; empty until prices are set. */
export function useGameweekPricing() {
  return useQuery({
    queryKey: keys.pricing,
    queryFn: async () => unwrap(await requireSupabase().from('gameweek_pricing').select('*')),
  });
}

/** Every team's gameweek for the WhatsApp cards (0051); empty before it's run. */
export function useGameweekSummary(gameweekId: number | undefined) {
  return useQuery({
    queryKey: ['gameweek-summary', gameweekId ?? 0],
    enabled: Boolean(gameweekId),
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('gameweek_summary', {
        p_gameweek: gameweekId!,
      });
      if (error) return [];
      return data ?? [];
    },
  });
}

/** How many teams picked and captained each player in a gameweek (0051). */
export function useGameweekOwnership(gameweekId: number | undefined) {
  return useQuery({
    queryKey: ['gameweek-ownership', gameweekId ?? 0],
    enabled: Boolean(gameweekId),
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('gameweek_ownership', {
        p_gameweek: gameweekId!,
      });
      const out = new Map<number, { picked: number; captained: number }>();
      if (error) return out;
      for (const r of data ?? [])
        out.set(r.player_id, { picked: r.picked, captained: r.captained });
      return out;
    },
  });
}

/** Players of the match in a gameweek, with the side they played for. */
export function useGameweekPotm(gameweekId: number | undefined) {
  return useQuery({
    queryKey: ['gameweek-potm', gameweekId ?? 0],
    enabled: Boolean(gameweekId),
    queryFn: async () => {
      const { data, error } = await requireSupabase()
        .from('performances')
        .select('player_id, fixture:fixtures!inner(side_id, gameweek_id)')
        .eq('player_of_match', true)
        .eq('fixture.gameweek_id', gameweekId!);
      if (error) return [] as { player_id: number; side_id: number }[];
      return (
        (data ?? []) as unknown as { player_id: number; fixture: { side_id: number } | null }[]
      ).map((r) => ({ player_id: r.player_id, side_id: r.fixture?.side_id ?? 0 }));
    },
  });
}

/** The weekly price changes made after a gameweek. */
export function usePriceMoves(gameweekId: number | undefined) {
  return useQuery({
    queryKey: ['price-moves', gameweekId ?? 0],
    enabled: Boolean(gameweekId),
    queryFn: async () =>
      unwrap(
        await requireSupabase()
          .from('price_changes')
          .select('player_id, old_price, new_price')
          .eq('gameweek_id', gameweekId!)
          .eq('reason', 'weekly'),
      ),
  });
}

/** Every player's points in one gameweek. */
export function useGameweekScores(gameweekId: number | undefined) {
  return useQuery({
    queryKey: ['gameweek-scores', gameweekId ?? 0],
    enabled: Boolean(gameweekId),
    queryFn: async () =>
      unwrap(
        await requireSupabase()
          .from('player_gameweek_points')
          .select('*')
          .eq('gameweek_id', gameweekId as number),
      ),
  });
}

/**
 * Every row of a query, a page at a time: the API returns at most 1,000 rows
 * per request, which the league passes partway through a season. The query
 * must have a stable order.
 */
async function fetchAll<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < size) return out;
  }
}

/**
 * Every player's points in every gameweek they scored in: match points plus
 * that gameweek's training (a player who only trained has a row too).
 */
export function useAllGameweekPoints() {
  const match = useAllGameweekMatchPoints();
  const training = useTrainingByWeek();
  const data = useMemo(
    () =>
      match.data
        ? (() => {
            const key = (p: number, g: number) => `${p}:${g}`;
            const rows = new Map(
              match.data.map((r) => [key(r.player_id, r.gameweek_id), { ...r }]),
            );
            for (const [player_id, weeks] of training.data ??
              new Map<number, Map<number, number>>())
              for (const [gameweek_id, pts] of weeks) {
                const row = rows.get(key(player_id, gameweek_id));
                if (row) row.points += pts;
                else rows.set(key(player_id, gameweek_id), { player_id, gameweek_id, points: pts });
              }
            return [...rows.values()];
          })()
        : undefined,
    [match.data, training.data],
  );
  return { ...match, data };
}

/** Match points only, per player per gameweek played. */
function useAllGameweekMatchPoints() {
  return useQuery({
    queryKey: ['all-gameweek-points'],
    queryFn: async () =>
      (
        await fetchAll((from, to) =>
          requireSupabase()
            .from('player_gameweek_points')
            .select('player_id, gameweek_id, points')
            .order('gameweek_id')
            .order('player_id')
            .range(from, to),
        )
      ).map((r) => ({
        player_id: r.player_id ?? 0,
        gameweek_id: r.gameweek_id ?? 0,
        points: r.points ?? 0,
      })),
  });
}

/**
 * The side each player actually played for in a gameweek (players move up and
 * down). Two games for different sides: both, in kick-off order.
 */
export function useGameweekSides(gameweekId: number | undefined) {
  return useQuery({
    queryKey: ['gameweek-sides', gameweekId ?? 0],
    enabled: Boolean(gameweekId),
    queryFn: async () => {
      const rows = (await fetchAll((from, to) =>
        requireSupabase()
          .from('performances')
          .select('player_id, fixture:fixtures!inner(side_id, gameweek_id, kickoff)')
          .eq('fixture.gameweek_id', gameweekId as number)
          .order('id')
          .range(from, to),
      )) as unknown as {
        player_id: number;
        fixture: { side_id: number; kickoff: string } | null;
      }[];
      const out = new Map<number, number[]>();
      for (const r of rows.sort((a, b) =>
        (a.fixture?.kickoff ?? '').localeCompare(b.fixture?.kickoff ?? ''),
      )) {
        if (!r.fixture) continue;
        const list = out.get(r.player_id) ?? [];
        if (!list.includes(r.fixture.side_id)) list.push(r.fixture.side_id);
        out.set(r.player_id, list);
      }
      return out;
    },
  });
}

/**
 * The side each of these players played for in each gameweek (the first
 * game's, if they played twice): "player:gameweek" -> side id.
 */
export function usePlayedSides(playerIds: number[]) {
  const ids = [...new Set(playerIds)].sort((a, b) => a - b);
  return useQuery({
    queryKey: ['played-sides', ids.join(',')],
    enabled: ids.length > 0,
    queryFn: async () => {
      const rows = (await fetchAll((from, to) =>
        requireSupabase()
          .from('performances')
          .select('player_id, fixture:fixtures!inner(side_id, gameweek_id, kickoff)')
          .in('player_id', ids)
          .order('id')
          .range(from, to),
      )) as unknown as {
        player_id: number;
        fixture: { side_id: number; gameweek_id: number; kickoff: string } | null;
      }[];
      const out = new Map<string, number>();
      for (const r of rows.sort((a, b) =>
        (a.fixture?.kickoff ?? '').localeCompare(b.fixture?.kickoff ?? ''),
      )) {
        if (!r.fixture) continue;
        const key = `${r.player_id}:${r.fixture.gameweek_id}`;
        if (!out.has(key)) out.set(key, r.fixture.side_id);
      }
      return out;
    },
  });
}

/** Ids of a gameweek's fixtures that have any player stats (synced or entered by hand). */
export function useFixturesWithStats(gameweekId: number | undefined) {
  return useQuery({
    queryKey: ['fixtures-with-stats', gameweekId ?? 0],
    enabled: Boolean(gameweekId),
    queryFn: async () => {
      const rows = (await fetchAll((from, to) =>
        requireSupabase()
          .from('performances')
          .select('fixture_id, fixture:fixtures!inner(gameweek_id)')
          .eq('fixture.gameweek_id', gameweekId as number)
          .order('id')
          .range(from, to),
      )) as unknown as { fixture_id: number }[];
      return new Set(rows.map((r) => r.fixture_id));
    },
  });
}

/** Ids of gameweeks that have any points recorded. */
export function useScoredGameweeks() {
  // Gameweeks with match points in (training alone doesn't make one scored).
  const all = useAllGameweekMatchPoints();
  return { ...all, data: all.data ? new Set(all.data.map((r) => r.gameweek_id)) : undefined };
}

/** Pitchero team sheets plus every England Hockey appearance, for suggestions. */
export function usePitcheroEvidence() {
  return useQuery({
    queryKey: ['pitchero-evidence'],
    queryFn: async () => {
      const db = requireSupabase();
      const sheets = await fetchAll((from, to) =>
        db
          .from('pitchero_lineups')
          .select('fixture_id, name, position, starter')
          .order('fixture_id')
          .order('pitchero_player_id')
          .range(from, to),
      );
      const rows = (await fetchAll((from, to) =>
        db
          .from('performances')
          .select('fixture_id, player_id, player:players(name, name_withheld)')
          .order('id')
          .range(from, to),
      )) as unknown as {
        fixture_id: number;
        player_id: number;
        player: { name: string; name_withheld: boolean } | null;
      }[];
      const appearances = rows.flatMap((r) =>
        r.player
          ? [
              {
                fixture_id: r.fixture_id,
                player_id: r.player_id,
                name: r.player.name,
                name_withheld: r.player.name_withheld,
              },
            ]
          : [],
      );
      return { sheets, appearances };
    },
  });
}

export interface PlayerMatch {
  fixture_id: number;
  goals: number;
  assists: number;
  green_cards: number;
  yellow_cards: number;
  red_cards: number;
  player_of_match: boolean;
  fixture: {
    kickoff: string;
    gameweek_id: number;
    side_id: number;
    opponent: string;
    is_home: boolean;
    goals_for: number | null;
    goals_against: number | null;
    walkover: string | null;
  } | null;
}

/** Every match a player has a stat line for, oldest first. */
export function usePlayerHistory(playerId: number | undefined) {
  return useQuery({
    queryKey: ['player-history', playerId ?? 0],
    enabled: Boolean(playerId),
    queryFn: async () => {
      const rows = unwrap(
        await requireSupabase()
          .from('performances')
          .select(
            'fixture_id, goals, assists, green_cards, yellow_cards, red_cards, player_of_match, fixture:fixtures(kickoff, gameweek_id, side_id, opponent, is_home, goals_for, goals_against, walkover)',
          )
          .eq('player_id', playerId as number),
      ) as unknown as PlayerMatch[];
      return rows.sort((a, b) =>
        (a.fixture?.kickoff ?? '').localeCompare(b.fixture?.kickoff ?? ''),
      );
    },
  });
}

/** Each side's latest England Hockey sync result (managers only; empty for anyone else). */
export function useSyncStatus() {
  return useQuery({
    queryKey: ['sync-status'],
    queryFn: async () =>
      unwrap(await requireSupabase().from('sync_status').select('*').order('source')),
  });
}

/** Ids of matches with a player of the match, for the managers' checks. */
export function usePotmFixtures() {
  return useQuery({
    queryKey: ['potm-fixtures'],
    queryFn: async () =>
      new Set(
        (
          await fetchAll((from, to) =>
            requireSupabase()
              .from('performances')
              .select('fixture_id')
              .eq('player_of_match', true)
              .order('fixture_id')
              .range(from, to),
          )
        ).map((r) => r.fixture_id),
      ),
  });
}

/** Season totals per player (apps, goals, assists, POTM, clean sheets, cards). */
export function usePlayerStats() {
  return useQuery({
    queryKey: ['player-stats'],
    queryFn: async () => {
      const rows = (await fetchAll((from, to) =>
        requireSupabase()
          .from('performances')
          .select(
            'player_id, goals, assists, green_cards, yellow_cards, red_cards, player_of_match, fixture:fixtures(goals_against, walkover)',
          )
          .order('id')
          .range(from, to),
      )) as unknown as (Omit<StatRow, 'goals_against'> & {
        fixture: { goals_against: number | null; walkover: string | null } | null;
      })[];
      // Nobody played a walkover: only its player of the match counts (as a
      // game), and its notional 5-0 isn't a clean sheet anyone kept.
      return seasonStats(
        rows
          .filter((r) => !r.fixture?.walkover || r.player_of_match)
          .map((r) => ({
            ...r,
            goals_against: r.fixture?.walkover ? null : (r.fixture?.goals_against ?? null),
          })),
      );
    },
  });
}

/**
 * Ownership: the share of managers who had each player in a locked gameweek
 * (squads are only readable once the deadline has passed), 0 to 100.
 */
export interface MarketRow {
  /** % of managers with the player in their squad now. */
  selected_by: number;
  /** % of managers with them as captain for the next gameweek (0027). */
  captained_by: number;
  /** Changes made for the next gameweek so far. */
  transfers_in: number;
  transfers_out: number;
}

/** Selected by %, transfers in and out per player (0025); empty before it's run. */
export function usePlayerMarket() {
  return useQuery({
    queryKey: ['player-market'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('player_market');
      if (error) return new Map<number, MarketRow>();
      return new Map<number, MarketRow>(
        data.map((r) => [
          r.player_id,
          {
            selected_by: Number(r.selected_by),
            captained_by: Number(r.captained_by ?? 0),
            transfers_in: r.transfers_in,
            transfers_out: r.transfers_out,
          },
        ]),
      );
    },
  });
}
