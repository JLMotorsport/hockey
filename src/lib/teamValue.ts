import { useQuery } from '@tanstack/react-query';
import {
  lockedGameweeks,
  nextOpenGameweek,
  useGameweeks,
  usePlayers,
  useSettings,
  useSquad,
} from './queries';
import { requireSupabase } from './supabase';

export interface TeamValue {
  /** Squad at today's prices plus the bank, in tenths (1014 = 101.4m). */
  value: number;
  /** What's in the bank now, after any transfers made for the next gameweek. */
  bank: number;
  /** What everyone started with. */
  budget: number;
}

/**
 * Your team's value, as FPL shows it. Sales and buys are at today's price
 * (0007), so it is the last locked squad at today's prices plus the bank going
 * into this gameweek, whatever transfers are made; the bank is what's left
 * after the squad saved for the next gameweek. Null with no squad yet.
 */
export function useTeamValue(userId: string | undefined): TeamValue | null {
  const gameweeks = useGameweeks();
  const settings = useSettings();
  const players = usePlayers();
  const all = gameweeks.data ?? [];
  const next = nextOpenGameweek(all);
  const last = lockedGameweeks(all).at(-1);
  const upcoming = useSquad(userId, next?.id);
  const locked = useSquad(userId, last?.id);
  const bankBefore = useQuery({
    queryKey: ['bank-before', userId ?? ''],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await requireSupabase().rpc('bank_before_next');
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const budget = settings.data?.budget;
  if (!userId || !players.data || budget === undefined || bankBefore.data == null) return null;
  const price = new Map(players.data.map((p) => [p.id, p.price]));
  const cost = (rows: { player_id: number }[] | undefined) =>
    (rows ?? []).reduce((sum, r) => sum + (price.get(r.player_id) ?? 0), 0);
  const current = upcoming.data ?? [];
  if (!current.length) return null;
  // Before a first locked squad, the bank going in is the whole budget.
  const value = bankBefore.data + cost(locked.data);
  return { value, bank: value - cost(current), budget };
}
