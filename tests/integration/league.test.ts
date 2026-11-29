// Integration tests against a local Supabase stack: they prove the database
// enforces the rules (the website only mirrors them).
//
//   npx supabase start
//   npx supabase db reset          # fresh database: these tests assume one
//   npm run test:integration
//
// Connection details come from `npx supabase status -o env` (see README).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseTeamFeed } from '../../supabase/functions/_shared/ehFixtures.ts';
import { points, type StatLine } from '@/lib/scoring';
import { namesClose } from '@/lib/pitcheroMatch';
import type { Database } from '@/types/database';

const URL = process.env.SUPABASE_TEST_URL;
const ANON = process.env.SUPABASE_TEST_ANON_KEY;
const SERVICE = process.env.SUPABASE_TEST_SERVICE_ROLE;
const configured = Boolean(URL && ANON && SERVICE);

type Db = SupabaseClient<Database>;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const service = configured ? createClient<Database>(URL!, SERVICE!, opts) : (null as unknown as Db);
const anon = configured ? createClient<Database>(URL!, ANON!, opts) : (null as unknown as Db);

async function signUp(email: string, team: string): Promise<{ db: Db; id: string }> {
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: 'password123',
    email_confirm: true,
    user_metadata: { display_name: email.split('@')[0], team_name: team },
  });
  if (error) throw error;
  const db = createClient<Database>(URL!, ANON!, opts);
  const { error: signInError } = await db.auth.signInWithPassword({
    email,
    password: 'password123',
  });
  if (signInError) throw signInError;
  return { db, id: data.user.id };
}

function days(n: number): string {
  return new Date(Date.now() + n * 86_400_000).toISOString();
}

describe.skipIf(!configured)('league database', () => {
  let boss: { db: Db; id: string };
  let alice: { db: Db; id: string };
  let bob: { db: Db; id: string };
  let playerIds: number[] = [];
  let sides: Database['public']['Tables']['sides']['Row'][] = [];

  beforeAll(async () => {
    boss = await signUp('boss@example.com', 'Boss XI');
    alice = await signUp('alice@example.com', 'Alice XI');
    bob = await signUp('bob@example.com', 'Bob XI');
    sides = (await service.from('sides').select('*').order('sort_order')).data!;
  });

  it('makes the first account the manager and copies sign-up details', async () => {
    const { data } = await anon.from('profiles').select('*').order('created_at');
    expect(data!.map((p) => [p.team_name, p.is_admin])).toEqual([
      ['Boss XI', true],
      ['Alice XI', false],
      ['Bob XI', false],
    ]);
  });

  it('lets people rename their team but not make themselves a manager', async () => {
    await alice.db.from('profiles').update({ team_name: 'Alice Stars' }).eq('id', alice.id);
    const { error } = await alice.db.from('profiles').update({ is_admin: true }).eq('id', alice.id);
    expect(error).not.toBeNull();
    const { data } = await anon
      .from('profiles')
      .select('team_name, is_admin')
      .eq('id', alice.id)
      .single();
    expect(data).toEqual({ team_name: 'Alice Stars', is_admin: false });
  });

  it('only managers can change players, fixtures and settings', async () => {
    const row = { name: 'Sneaky', position: 'FWD', side_id: sides[0]!.id, price: 10 };
    expect((await alice.db.from('players').insert(row)).error).not.toBeNull();
    expect((await anon.from('players').insert(row)).error).not.toBeNull();
    const settings = await alice.db
      .from('league_settings')
      .update({ budget: 9999 })
      .eq('id', 1)
      .select();
    expect(settings.data ?? []).toEqual([]);
    expect((await alice.db.rpc('admin_users')).error?.message).toMatch(/managers only/i);
    expect(
      (await alice.db.rpc('set_admin', { p_user: alice.id, p_value: true })).error,
    ).not.toBeNull();
    expect((await boss.db.from('players').insert(row)).error).toBeNull();
    await boss.db.from('players').delete().eq('name', 'Sneaky');
  });

  it('keeps the England Hockey import for the server only', async () => {
    const res = await alice.db.rpc('import_fixtures', {
      p_side_id: sides[0]!.id,
      p_competition: 'x',
      p_rows: [],
    });
    expect(res.error).not.toBeNull();
  });

  it('imports the real Felixstowe 1 feed into Saturday gameweeks, idempotently', async () => {
    const feed: unknown = JSON.parse(
      readFileSync(join(__dirname, '../fixtures/eh-felixstowe-1-mens.json'), 'utf8'),
    );
    const { competition, rows } = parseTeamFeed(feed, 'felixstowe-1-mens');
    const m1 = sides[0]!;
    const first = await service.rpc('import_fixtures', {
      p_side_id: m1.id,
      p_competition: competition!,
      p_rows: rows as never,
    });
    expect(first.data).toEqual({ created: 6, updated: 0 });

    const peterborough = (
      await anon
        .from('fixtures')
        .select('*, gameweeks(*)')
        .eq('opponent', 'City Of Peterborough 2')
        .single()
    ).data!;
    expect(peterborough.goals_for).toBe(1);
    expect(peterborough.kickoff).toBe('2026-09-12T12:30:00+00:00'); // 13:30 BST
    expect(peterborough.gameweeks?.start_date).toBe('2026-09-12');
    expect(peterborough.gameweeks?.deadline).toBe('2026-09-12T09:00:00+00:00'); // 10:00 BST

    // A manager's corrected score survives the next sync.
    await boss.db.rpc('save_match_stats', {
      p_fixture_id: peterborough.id,
      p_goals_for: 2,
      p_goals_against: 4,
      p_stats: [],
      p_complete: false,
    });
    const again = await service.rpc('import_fixtures', {
      p_side_id: m1.id,
      p_competition: competition!,
      p_rows: rows as never,
    });
    expect(again.data).toEqual({ created: 0, updated: 6 });
    const after = (
      await anon
        .from('fixtures')
        .select('goals_for, score_overridden')
        .eq('id', peterborough.id)
        .single()
    ).data;
    expect(after).toEqual({ goals_for: 2, score_overridden: true });

    // Clearing the score hands it back to England Hockey.
    await boss.db.rpc('save_match_stats', {
      p_fixture_id: peterborough.id,
      p_goals_for: null as never,
      p_goals_against: null as never,
      p_stats: [],
      p_complete: false,
    });
    await service.rpc('import_fixtures', {
      p_side_id: m1.id,
      p_competition: competition!,
      p_rows: rows as never,
    });
    expect(
      (await anon.from('fixtures').select('goals_for').eq('id', peterborough.id).single()).data
        ?.goals_for,
    ).toBe(1);
  });

  it('matches the website scoring for every kind of stat line', async () => {
    const lines: StatLine[] = [
      {
        position: 'DEF',
        goals: 1,
        green_cards: 0,
        yellow_cards: 0,
        red_cards: 0,
        player_of_match: false,
        goals_for: 2,
        goals_against: 0,
        is_home: true,
      },
      {
        position: 'GK',
        goals: 0,
        green_cards: 0,
        yellow_cards: 0,
        red_cards: 0,
        player_of_match: false,
        goals_for: 1,
        goals_against: 0,
        is_home: true,
      },
      {
        position: 'GK',
        goals: 0,
        green_cards: 1,
        yellow_cards: 1,
        red_cards: 0,
        player_of_match: false,
        goals_for: 0,
        goals_against: 7,
        is_home: false,
      },
      {
        position: 'MID',
        goals: 2,
        green_cards: 0,
        yellow_cards: 0,
        red_cards: 1,
        player_of_match: true,
        goals_for: 3,
        goals_against: 0,
        is_home: false,
      },
      {
        position: 'FWD',
        goals: 3,
        green_cards: 0,
        yellow_cards: 0,
        red_cards: 0,
        player_of_match: true,
        goals_for: null,
        goals_against: null,
        is_home: true,
      },
    ];
    for (const l of lines) {
      const { data } = await anon.rpc('performance_points', {
        p_position: l.position,
        p_goals: l.goals,
        // Assists aren't tracked, so they score nothing whatever is stored.
        p_assists: 3,
        p_green: l.green_cards,
        p_yellow: l.yellow_cards,
        p_red: l.red_cards,
        p_player_of_match: l.player_of_match,
        p_goals_for: l.goals_for as number,
        p_goals_against: l.goals_against as number,
        p_is_home: l.is_home,
      });
      expect(data).toBe(points(l));
    }
  });

  describe('squads', () => {
    let lockedGw: number;
    let openGw: number;
    let laterGw: number;
    let fixtureId: number;

    beforeAll(async () => {
      // Upcoming fixtures make upcoming gameweeks.
      const m2 = sides[1]!.id;
      for (const [n, opp] of [
        [10, 'Open Opp'],
        [17, 'Later Opp'],
      ] as const) {
        await service
          .from('fixtures')
          .insert({ side_id: m2, kickoff: days(n), opponent: opp, gameweek_id: 0 });
      }
      const gws = (
        await anon
          .from('gameweeks')
          .select('*')
          .gt('deadline', new Date().toISOString())
          .order('start_date')
      ).data!;
      openGw = gws[0]!.id;
      laterGw = gws[1]!.id;

      const shape = [
        'GK',
        'DEF',
        'DEF',
        'DEF',
        'DEF',
        'MID',
        'MID',
        'MID',
        'MID',
        'FWD',
        'FWD',
        'GK',
        'FWD',
        'DEF',
        // The bench: sub keeper, then outfield subs.
        'GK',
        'DEF',
        'MID',
        'FWD',
      ];
      const rows = shape.map((position, i) => ({
        name: `Player ${i}`,
        position,
        side_id: sides[i % 7]!.id,
        price: 60,
      }));
      playerIds = (await boss.db.from('players').insert(rows).select('id').order('id')).data!.map(
        (p) => p.id,
      );
    });

    const xi = () => playerIds.slice(0, 11);
    const subs = () => playerIds.slice(14, 18);
    const save = (
      who: { db: Db },
      starters: number[],
      captain: number,
      bench = subs(),
      vice = starters.find((id) => id !== captain) ?? 0,
    ) =>
      who.db.rpc('save_squad', {
        p_starters: starters,
        p_bench: bench,
        p_captain_id: captain,
        p_vice_id: vice,
      });

    it('saves a valid squad for the next open gameweek', async () => {
      const { data, error } = await save(alice, xi(), xi()[9]!);
      expect(error).toBeNull();
      expect(data).toBe(openGw);
      const { data: squad } = await alice.db.rpc('squad_for', {
        p_user: alice.id,
        p_gameweek: laterGw,
      });
      expect(squad).toHaveLength(15); // carries forward
      expect(squad!.filter((r) => r.bench_order !== null).map((r) => r.player_id)).toEqual(subs());
    });

    it('rejects broken squads with one message per problem', async () => {
      const tooFew = await save(bob, xi().slice(0, 10), 0);
      const lines = tooFew.error!.message.split('\n');
      expect(lines).toContain('Pick 11 starters (you have 10).');
      expect(lines).toContain('Choose a captain from your starting 11.');
      expect((await save(bob, xi(), xi()[0]!, subs(), xi()[0]!)).error!.message).toBe(
        'Choose a vice-captain from your starting 11 (not the captain).',
      );

      const badBench = await save(bob, xi(), xi()[0]!, [
        subs()[1]!,
        subs()[0]!,
        ...subs().slice(2),
      ]);
      const benchLines = badBench.error!.message.split('\n');
      expect(benchLines).toContain('The first sub must be a goalkeeper.');
      expect(benchLines).toContain('Subs 1 to 3 must be outfield players.');
      expect((await save(bob, xi(), xi()[0]!, subs().slice(0, 3))).error!.message).toMatch(
        /Pick 4 subs \(you have 3\)/,
      );
      expect((await save(bob, xi(), subs()[2]!)).error!.message).toMatch(/captain/);
      expect(
        (await save(bob, xi(), xi()[0]!, [...subs().slice(0, 3), xi()[5]!])).error!.message,
      ).toMatch(/only be picked once/);

      const twoKeepers = [...xi().slice(0, 10), playerIds[11]!];
      // (playerIds[11] is a second keeper)
      const res = await save(bob, twoKeepers, twoKeepers[0]!);
      expect(res.error!.message).toMatch(/exactly 1 goalkeeper/);

      await boss.db.from('league_settings').update({ max_per_side: 1 }).eq('id', 1);
      const perSide = await save(bob, xi(), xi()[0]!);
      expect(perSide.error!.message).toMatch(/Max 1 players from/);
      await boss.db.from('league_settings').update({ max_per_side: 4 }).eq('id', 1);
    });

    it('only accepts the league formations', async () => {
      const ids = (idx: number[]) => idx.map((i) => playerIds[i]!);
      // 0 GK, 1-4 DEF, 5-8 MID, 9-10 FWD, 11 GK, 12 FWD, 13 DEF
      const fourFourTwo = ids([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      // Same 15 (2 GK, 5 DEF, 5 MID, 3 FWD), lined up differently.
      const threeFourThree = ids([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 17]);
      const threeFourThreeBench = ids([14, 4, 15, 16]);
      const fourThreeThree = ids([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 17]);
      const fourThreeThreeBench = ids([14, 15, 8, 16]);
      expect((await save(bob, fourFourTwo, fourFourTwo[0]!)).error).toBeNull();

      await boss.db
        .from('league_settings')
        .update({ formations: ['3-4-3'] })
        .eq('id', 1);
      // A saved 4-4-2 can still change captain after 4-4-2 is switched off.
      expect((await save(bob, fourFourTwo, fourFourTwo[1]!)).error).toBeNull();
      expect(
        (await save(bob, threeFourThree, threeFourThree[0]!, threeFourThreeBench)).error,
      ).toBeNull();
      const res = await save(bob, fourThreeThree, fourThreeThree[0]!, fourThreeThreeBench);
      expect(res.error!.message).toBe("That's a 4-3-3. Pick one of: 3-4-3.");

      await boss.db
        .from('league_settings')
        .update({ formations: ['4-4-2', '4-3-3', '3-4-3', '3-5-2', '5-3-2', '4-5-1', '5-4-1'] })
        .eq('id', 1);
      // Leave Bob without a squad; later tests expect him on zero.
      await service.from('picks').delete().eq('user_id', bob.id);
    });

    it('hides squads from others until the deadline', async () => {
      const peek = await bob.db.rpc('squad_for', { p_user: alice.id, p_gameweek: openGw });
      expect(peek.error!.message).toMatch(/hidden until the deadline/);
      const { data } = await bob.db.from('picks').select('*').eq('user_id', alice.id);
      expect(data).toEqual([]);
    });

    it('charges for transfers past the free ones once the first squad has locked', async () => {
      // Lock the gameweek Alice picked for, as if Saturday 10:00 has passed.
      lockedGw = openGw;
      await service
        .from('gameweeks')
        .update({ deadline: days(-1) })
        .eq('id', lockedGw);

      const three = [11, 1, 2, 3, 13, 5, 6, 7, 8, 9, 12].map((i) => playerIds[i]!);
      // Three transfers with two free: allowed, at -4.
      expect((await save(alice, three, three[1]!)).error).toBeNull();
      const summary = () =>
        alice.db.rpc('transfer_summary', { p_user: alice.id, p_gameweek: laterGw });
      expect((await summary()).data).toEqual([{ used: 3, free: 2, hit: 4 }]);
      // Hidden from others until the deadline, like the squad.
      expect(
        (await bob.db.rpc('transfer_summary', { p_user: alice.id, p_gameweek: laterGw })).error!
          .message,
      ).toMatch(/hidden until the deadline/);

      const two = [playerIds[11]!, ...xi().slice(1, 10), playerIds[12]!];
      const ok = await save(alice, two, two[1]!);
      expect(ok.error).toBeNull();
      expect(ok.data).toBe(laterGw);
      expect((await summary()).data).toEqual([{ used: 2, free: 2, hit: 0 }]);
      // Saving again before the same deadline doesn't use more transfers.
      expect((await save(alice, two, two[2]!)).error).toBeNull();
    });

    it("keeps a bank: selling at today's price funds buys", async () => {
      // First squad: 11 players at 6.0m from a 100.0m budget.
      const first = (
        await alice.db
          .from('squad_banks')
          .select('bank')
          .eq('user_id', alice.id)
          .eq('gameweek_id', lockedGw)
          .single()
      ).data;
      expect(first?.bank).toBe(1000 - 15 * 60);
      expect(
        (
          await bob.db
            .from('squad_banks')
            .select('bank')
            .eq('user_id', alice.id)
            .eq('gameweek_id', laterGw)
        ).data,
      ).toEqual([]);

      // One of Alice's original players shoots up to 30.0m.
      const riser = xi()[3]!;
      await service.from('players').update({ price: 300 }).eq('id', riser);
      await boss.db.from('league_settings').update({ transfers_per_gameweek: 5 }).eq('id', 1);
      expect((await alice.db.rpc('bank_before_next')).data).toBe(100);

      // Sell him (plus the two already swapped this week) and buy three 6.0m players.
      const squad = [
        playerIds[11]!,
        ...xi().slice(1, 3),
        playerIds[13]!,
        ...xi().slice(4, 10),
        playerIds[12]!,
      ];
      expect((await save(alice, squad, squad[1]!)).error).toBeNull();
      const bank = (
        await alice.db
          .from('squad_banks')
          .select('bank')
          .eq('user_id', alice.id)
          .eq('gameweek_id', laterGw)
          .single()
      ).data!.bank;
      expect(bank).toBe(100 + 60 + 60 + 300 - 60 - 60 - 60);

      // A buy beyond the bank plus sales is refused: player 13 now costs 50.0m.
      await service.from('players').update({ price: 500 }).eq('id', playerIds[13]!);
      // Re-saving the same squad is fine: the bank is worked out from the
      // squad Alice started the week with, so nothing is bought twice...
      await service.from('players').update({ price: 60 }).eq('id', riser);
      const res = await save(alice, squad, squad[2]!);
      // ...but with the riser back at 6.0m, selling him no longer covers a 50.0m buy.
      expect(res.error!.message).toMatch(/more than you can spend/);
      await service.from('players').update({ price: 60 }).eq('id', playerIds[13]!);

      await service.from('players').update({ price: 60 }).eq('id', riser);
      await boss.db.from('league_settings').update({ transfers_per_gameweek: 2 }).eq('id', 1);
      // Put Alice back on the squad the next tests expect.
      const two = [playerIds[11]!, ...xi().slice(1, 10), playerIds[12]!];
      expect((await save(alice, two, two[1]!)).error).toBeNull();
    });

    it('reveals locked squads and scores them, captain doubled', async () => {
      const visible = await bob.db.rpc('squad_for', { p_user: alice.id, p_gameweek: lockedGw });
      expect(visible.error).toBeNull();

      // A result in the locked gameweek, with the captain (a forward) scoring twice.
      const striker = xi()[9]!;
      const lockedStart = (
        await anon.from('gameweeks').select('start_date').eq('id', lockedGw).single()
      ).data!.start_date;
      fixtureId = (
        await service
          .from('fixtures')
          .insert({
            side_id: sides[2]!.id,
            kickoff: `${lockedStart}T14:00:00+01:00`,
            opponent: 'Rivals',
            gameweek_id: 0,
          })
          .select('id')
          .single()
      ).data!.id;
      const saved = await boss.db.rpc('save_match_stats', {
        p_fixture_id: fixtureId,
        p_goals_for: 3,
        p_goals_against: 1,
        p_stats: [
          { player_id: striker, goals: 2 },
          { player_id: xi()[0]!, goals: 0 },
        ],
        p_complete: true,
      });
      expect(saved.error).toBeNull();

      const strikerPoints = 1 + 2 * 4 + 1; // played, 2 goals, home win
      const keeperPoints = 1 + 1; // played, home win (1 conceded loses nothing)
      const { data: table } = await anon.rpc('league_table');
      const aliceRow = table!.find((r) => r.user_id === alice.id)!;
      expect(aliceRow.total).toBe(strikerPoints * 2 + keeperPoints);
      expect(aliceRow.rank).toBe(1);
      expect(table!.find((r) => r.user_id === bob.id)!.total).toBe(0);

      // Unticking a player removes their stat line.
      await boss.db.rpc('save_match_stats', {
        p_fixture_id: fixtureId,
        p_goals_for: 3,
        p_goals_against: 1,
        p_stats: [{ player_id: striker, goals: 2 }],
        p_complete: true,
      });
      const { data: perfs } = await anon
        .from('performances')
        .select('player_id')
        .eq('fixture_id', fixtureId);
      expect(perfs!.map((p) => p.player_id)).toEqual([striker]);
    });

    it('brings subs on for starters who did not play, once the weekend is over', async () => {
      // A gameweek two weeks ago, picked directly for Bob.
      const past = (
        await service
          .from('fixtures')
          .insert({
            side_id: sides[3]!.id,
            kickoff: days(-14),
            opponent: 'Old Opp',
            gameweek_id: 0,
          })
          .select('id, gameweek_id')
          .single()
      ).data!;
      const [gk, def1] = [xi()[0]!, xi()[1]!];
      const captain = xi()[9]!; // a forward
      const vice = xi()[10]!;
      const [subGk, subDef, subMid, subFwd] = subs() as [number, number, number, number];
      await service.from('picks').insert([
        ...xi().map((id) => ({
          user_id: bob.id,
          gameweek_id: past.gameweek_id,
          player_id: id,
          is_captain: id === captain,
          is_vice: id === vice,
          bench_order: null,
        })),
        ...subs().map((id, i) => ({
          user_id: bob.id,
          gameweek_id: past.gameweek_id,
          player_id: id,
          is_captain: false,
          is_vice: false,
          bench_order: i + 1,
        })),
      ]);
      // Everyone played except the keeper, a defender, the captain and sub 1.
      const played = [...xi(), ...subs()].filter((id) => ![gk, def1, captain, subDef].includes(id));
      expect(
        (
          await boss.db.rpc('save_match_stats', {
            p_fixture_id: past.id,
            p_goals_for: 1,
            p_goals_against: 0,
            p_stats: played.map((id) => ({ player_id: id, goals: id === subFwd ? 1 : 0 })),
            p_complete: true,
          })
        ).error,
      ).toBeNull();

      const lineup = async () => {
        const { data, error } = await bob.db.rpc('squad_for', {
          p_user: bob.id,
          p_gameweek: past.gameweek_id,
        });
        expect(error).toBeNull();
        return new Map(data!.map((r) => [r.player_id, r]));
      };
      let rows = await lineup();
      // Keeper for keeper; the defender by sub 2 (sub 1 didn't play), as a
      // 3-5-2 is allowed; the captain by sub 3.
      expect(rows.get(gk)).toMatchObject({ counts: false, sub: 'off' });
      expect(rows.get(subGk)).toMatchObject({ counts: true, sub: 'on' });
      expect(rows.get(def1)).toMatchObject({ counts: false, sub: 'off' });
      expect(rows.get(subDef)).toMatchObject({ counts: false, sub: null });
      expect(rows.get(subMid)).toMatchObject({ counts: true, sub: 'on' });
      expect(rows.get(captain)).toMatchObject({ counts: false, sub: 'off', points: 0 });
      expect(rows.get(subFwd)).toMatchObject({ counts: true, sub: 'on' });
      expect([...rows.values()].filter((r) => r.counts)).toHaveLength(11);
      // Points as scored, plus the vice's again (below).
      const pts = (
        await anon
          .from('player_gameweek_points')
          .select('player_id, points')
          .eq('gameweek_id', past.gameweek_id)
      ).data!;
      const expected = pts
        .filter((p) => [...rows.values()].some((r) => r.player_id === p.player_id && r.counts))
        .reduce((sum, p) => sum + p.points!, 0);
      const counted = [...rows.values()].filter((r) => r.counts).reduce((s, r) => s + r.points, 0);
      // The captain didn't play, so the vice's points are doubled instead.
      const vicePoints = pts.find((p) => p.player_id === vice)!.points!;
      expect(rows.get(vice)).toMatchObject({ doubled: true, points: vicePoints * 2 });
      expect(counted).toBe(expected + vicePoints);

      // Only 4-4-2 allowed: no sub can replace the defender and keep a 4-4-2,
      // so he stays in (on 0); the forward still comes on for the captain.
      await boss.db
        .from('league_settings')
        .update({ formations: ['4-4-2'] })
        .eq('id', 1);
      rows = await lineup();
      expect(rows.get(def1)).toMatchObject({ counts: true, sub: null, points: 0 });
      expect(rows.get(subMid)).toMatchObject({ counts: false, sub: null });
      expect(rows.get(subFwd)).toMatchObject({ counts: true, sub: 'on' });
      await boss.db
        .from('league_settings')
        .update({ formations: ['4-4-2', '4-3-3', '3-4-3', '3-5-2', '5-3-2', '4-5-1', '5-4-1'] })
        .eq('id', 1);

      // Tidy up so later tests see the league as before.
      await service.from('picks').delete().eq('user_id', bob.id);
      await service.from('fixtures').delete().eq('id', past.id);
      await service.from('gameweeks').delete().eq('id', past.gameweek_id);
    });

    it('refuses to save when every gameweek has locked', async () => {
      await service
        .from('gameweeks')
        .update({ deadline: days(-1) })
        .gt('deadline', new Date().toISOString());
      const res = await save(bob, xi(), xi()[0]!);
      expect(res.error!.message).toMatch(/no upcoming gameweek/);
    });
  });

  it('manual fixtures and deadlines use UK time', async () => {
    const { data: id } = await boss.db.rpc('add_fixture', {
      p_side_id: sides[4]!.id,
      p_opponent: 'Ipswich',
      p_kickoff: '2026-12-27T11:00',
      p_is_home: true,
      p_competition: '',
    });
    const f = (await anon.from('fixtures').select('*, gameweeks(*)').eq('id', id!).single()).data!;
    expect(f.kickoff).toBe('2026-12-27T11:00:00+00:00');
    expect(f.competition).toBe('Friendly / cup');
    expect(f.gameweeks?.start_date).toBe('2026-12-26'); // Sunday belongs to that Saturday's week

    await boss.db.rpc('set_deadline', {
      p_gameweek_id: f.gameweek_id,
      p_deadline: '2026-12-26T09:30',
    });
    const gw = (await anon.from('gameweeks').select('deadline').eq('id', f.gameweek_id).single())
      .data!;
    expect(gw.deadline).toBe('2026-12-26T09:30:00+00:00');
    expect(
      (
        await alice.db.rpc('add_fixture', {
          p_side_id: sides[4]!.id,
          p_opponent: 'X',
          p_kickoff: '2026-12-27T11:00',
          p_is_home: true,
          p_competition: '',
        })
      ).error,
    ).not.toBeNull();
  });

  it('imports England Hockey line-ups alongside manual entries for withheld players', async () => {
    const w2 = sides[5]!.id;
    const fixtureId = (
      await service
        .from('fixtures')
        .insert({
          side_id: w2,
          kickoff: '2026-10-03T12:00:00+01:00',
          opponent: 'Lineup Opp',
          gameweek_id: 0,
          goals_for: 3,
          goals_against: 0,
          eh_fixture_id: 'eh-lineup-1',
        })
        .select('id')
        .single()
    ).data!.id;
    const added = (
      await boss.db
        .from('players')
        .insert([
          { name: 'Linked Name', position: 'DEF', side_id: w2, price: 70 },
          { name: 'Withheld Wendy', position: 'FWD', side_id: w2, price: 60 },
        ])
        .select('id, name')
    ).data!;
    const wendy = added.find((p) => p.name === 'Withheld Wendy')!.id;

    const lineup = [
      {
        member_id: 'm-linked',
        name: 'linked name',
        is_gk: false,
        goals: 2,
        green_cards: 0,
        yellow_cards: 1,
        red_cards: 0,
      },
      {
        member_id: 'm-keeper',
        name: 'New Keeper',
        is_gk: true,
        goals: 0,
        green_cards: 0,
        yellow_cards: 0,
        red_cards: 0,
      },
    ];
    const run = (players: unknown[], withheld = 1) =>
      service.rpc('import_lineup', {
        p_fixture_id: fixtureId,
        p_players: players as never,
        p_withheld: withheld,
      });
    expect(
      (
        await alice.db.rpc('import_lineup', {
          p_fixture_id: fixtureId,
          p_players: lineup as never,
          p_withheld: 0,
        })
      ).error,
    ).not.toBeNull();

    expect((await run(lineup)).data).toEqual({ created: 1, players: 2 });
    const linked = (await anon.from('players').select('*').eq('name', 'Linked Name').single())
      .data!;
    expect(linked).toMatchObject({
      eh_member_id: 'm-linked',
      active: true,
      needs_review: false,
      price: 70,
    });
    const keeper = (await anon.from('players').select('*').eq('eh_member_id', 'm-keeper').single())
      .data!;
    expect(keeper).toMatchObject({
      position: 'GK',
      active: false,
      needs_review: true,
      side_id: w2,
    });
    // One withheld player, so the match isn't complete yet.
    expect(
      (
        await anon
          .from('fixtures')
          .select('withheld_count, stats_complete')
          .eq('id', fixtureId)
          .single()
      ).data,
    ).toEqual({
      withheld_count: 1,
      stats_complete: false,
    });

    // The manager adds the withheld player and player of the match.
    await boss.db.rpc('save_match_stats', {
      p_fixture_id: fixtureId,
      p_goals_for: 3,
      p_goals_against: 0,
      p_stats: [
        { player_id: linked.id, goals: 2, yellow_cards: 1, player_of_match: true },
        { player_id: keeper.id },
        { player_id: wendy, goals: 1, assists: 1 },
      ],
      p_complete: true,
    });

    // The next sync updates England Hockey's goals but keeps the manager's work.
    lineup[0]!.goals = 3;
    expect((await run(lineup)).data).toEqual({ created: 0, players: 2 });
    const perfs = (await anon.from('performances').select('*').eq('fixture_id', fixtureId)).data!;
    expect(perfs).toHaveLength(3);
    expect(perfs.find((p) => p.player_id === linked.id)).toMatchObject({
      goals: 3,
      yellow_cards: 1,
      player_of_match: true,
    });
    expect(perfs.find((p) => p.player_id === wendy)).toMatchObject({ goals: 1, assists: 1 });
    expect(
      (await anon.from('fixtures').select('stats_complete').eq('id', fixtureId).single()).data
        ?.stats_complete,
    ).toBe(true);

    // Someone removed from the England Hockey line-up goes; manual players stay.
    await run([lineup[0]]);
    expect(
      (await anon.from('performances').select('player_id').eq('fixture_id', fixtureId))
        .data!.map((p) => p.player_id)
        .sort(),
    ).toEqual([linked.id, wendy].sort());

    // An empty line-up changes nothing; a locked match is skipped entirely.
    await run([]);
    expect(
      (await anon.from('performances').select('id').eq('fixture_id', fixtureId)).data,
    ).toHaveLength(2);
    expect(
      (await alice.db.rpc('set_stats_lock', { p_fixture_id: fixtureId, p_locked: true })).error,
    ).not.toBeNull();
    await boss.db.rpc('set_stats_lock', { p_fixture_id: fixtureId, p_locked: true });
    expect((await run(lineup)).data).toEqual({ skipped: true });
    expect(
      (await anon.from('performances').select('id').eq('fixture_id', fixtureId)).data,
    ).toHaveLength(2);
  });

  it('keeps a manager’s changes when England Hockey syncs again (0050)', async () => {
    const m3 = sides[2]!.id;
    const fx = (
      await service
        .from('fixtures')
        .insert({
          side_id: m3,
          kickoff: '2026-09-26T14:00:00+01:00',
          opponent: 'eh-hand-edits',
          gameweek_id: 0,
          goals_for: 3,
          goals_against: 1,
          eh_fixture_id: 'eh-hand-edits',
        })
        .select('id')
        .single()
    ).data!.id;
    const eh = (member_id: string, goals = 0) => ({
      member_id,
      name: `Hand Edit ${member_id}`,
      withheld: false,
      shirt: '',
      is_gk: false,
      goals,
      green_cards: 0,
      yellow_cards: 0,
      red_cards: 0,
    });
    const sync = (players: ReturnType<typeof eh>[]) =>
      service.rpc('import_lineup', {
        p_fixture_id: fx,
        p_players: players as never,
        p_withheld: 0,
      });
    // England Hockey: A scored 1, B and D played. C is on England Hockey but not this match.
    await sync([eh('he-a', 1), eh('he-b'), eh('he-d'), eh('he-c')]);
    const id = async (m: string) =>
      (await service.from('players').select('id').eq('eh_member_id', m).single()).data!.id;
    const [a, b, c, d] = await Promise.all(['he-a', 'he-b', 'he-c', 'he-d'].map(id));
    await sync([eh('he-a', 1), eh('he-b'), eh('he-d')]);

    // The manager: A scored 2 not 1 and is player of the match, B didn't play,
    // C did; D left as it was.
    const line = (player_id: number, goals = 0, potm = false) => ({
      player_id,
      goals,
      assists: 0,
      green_cards: 0,
      yellow_cards: 0,
      red_cards: 0,
      player_of_match: potm,
    });
    expect(
      (
        await boss.db.rpc('save_match_stats', {
          p_fixture_id: fx,
          p_goals_for: null as never,
          p_goals_against: null as never,
          p_stats: [line(a!, 2, true), line(c!), line(d!)],
          p_complete: true,
        })
      ).error,
    ).toBeNull();

    // England Hockey still says A 1, B played, no C; and now D scored.
    await sync([eh('he-a', 1), eh('he-b'), eh('he-d', 1)]);
    const lines = async () =>
      (
        await anon
          .from('performances')
          .select('player_id, goals, player_of_match')
          .eq('fixture_id', fx)
          .order('player_id')
      ).data;
    expect(await lines()).toEqual(
      [
        { player_id: a, goals: 2, player_of_match: true },
        { player_id: c, goals: 0, player_of_match: false },
        // Untouched by hand, so England Hockey's correction comes through.
        { player_id: d, goals: 1, player_of_match: false },
      ].sort((x, y) => x.player_id! - y.player_id!),
    );

    // Handed back to England Hockey: its line-up again, player of the match kept.
    expect((await boss.db.rpc('reset_match_edits', { p_fixture_id: fx })).error).toBeNull();
    await sync([eh('he-a', 1), eh('he-b'), eh('he-d', 1)]);
    expect(await lines()).toEqual(
      [
        { player_id: a, goals: 1, player_of_match: true },
        { player_id: b, goals: 0, player_of_match: false },
        { player_id: d, goals: 1, player_of_match: false },
      ].sort((x, y) => x.player_id! - y.player_id!),
    );
    await service.from('fixtures').delete().eq('id', fx);
  });

  it('imports withheld players under a placeholder, keeps a corrected name, and merges', async () => {
    const m3 = sides[2]!.id;
    const mk = async (eh: string) =>
      (
        await service
          .from('fixtures')
          .insert({
            side_id: m3,
            kickoff: '2026-09-19T14:00:00+01:00',
            opponent: eh,
            gameweek_id: 0,
            goals_for: 2,
            goals_against: 1,
            eh_fixture_id: eh,
          })
          .select('id')
          .single()
      ).data!.id;
    const f1 = await mk('eh-withheld-1');
    const f2 = await mk('eh-withheld-2');
    const hidden = {
      member_id: 'm-hidden',
      name: null,
      withheld: true,
      shirt: '7',
      is_gk: false,
      goals: 2,
      green_cards: 1,
      yellow_cards: 0,
      red_cards: 0,
    };
    const res = await service.rpc('import_lineup', {
      p_fixture_id: f1,
      p_players: [hidden] as never,
      p_withheld: 0,
    });
    expect(res.data).toEqual({ created: 1, players: 1 });
    const placeholder = (
      await anon.from('players').select('*').eq('eh_member_id', 'm-hidden').single()
    ).data!;
    expect(placeholder).toMatchObject({
      name: 'Name withheld #7 (M3)',
      name_withheld: true,
      needs_review: true,
    });
    expect(
      (await anon.from('performances').select('goals, green_cards').eq('fixture_id', f1).single())
        .data,
    ).toEqual({ goals: 2, green_cards: 1 });

    // The manager corrects the name; the next sync keeps it.
    await boss.db.from('players').update({ name: 'Real Person' }).eq('id', placeholder.id);
    await service.rpc('import_lineup', {
      p_fixture_id: f2,
      p_players: [{ ...hidden, goals: 1 }] as never,
      p_withheld: 0,
    });
    expect(
      (await anon.from('players').select('name, name_withheld').eq('id', placeholder.id).single())
        .data,
    ).toEqual({
      name: 'Real Person',
      name_withheld: false,
    });
    expect(
      (await anon.from('performances').select('player_id').eq('fixture_id', f2).single()).data
        ?.player_id,
    ).toBe(placeholder.id);

    // A second withheld player turns out to be someone the manager added by hand.
    const manual = (
      await boss.db
        .from('players')
        .insert({ name: 'Hand Added', position: 'MID', side_id: m3, price: 55 })
        .select('id')
        .single()
    ).data!.id;
    await boss.db.rpc('save_match_stats', {
      p_fixture_id: f1,
      p_goals_for: 2,
      p_goals_against: 1,
      p_stats: [
        { player_id: placeholder.id, goals: 2, green_cards: 1 },
        { player_id: manual, goals: 0, player_of_match: true },
      ],
      p_complete: true,
    });
    await service.rpc('import_lineup', {
      p_fixture_id: f1,
      p_players: [
        hidden,
        {
          ...hidden,
          member_id: 'm-hidden-2',
          shirt: '9',
          goals: 0,
          green_cards: 0,
          yellow_cards: 1,
        },
      ] as never,
      p_withheld: 0,
    });
    const dupe = (await anon.from('players').select('id').eq('eh_member_id', 'm-hidden-2').single())
      .data!.id;
    expect(
      (await alice.db.rpc('merge_players', { p_from: dupe, p_into: manual })).error,
    ).not.toBeNull();
    expect((await boss.db.rpc('merge_players', { p_from: dupe, p_into: manual })).error).toBeNull();

    expect((await anon.from('players').select('id').eq('id', dupe)).data).toEqual([]);
    expect(
      (await anon.from('players').select('eh_member_id').eq('id', manual).single()).data
        ?.eh_member_id,
    ).toBe('m-hidden-2');
    // One row for the merged player: England Hockey's card, the manager's player of the match.
    expect(
      (
        await anon
          .from('performances')
          .select('player_id, yellow_cards, player_of_match')
          .eq('fixture_id', f1)
          .eq('player_id', manual)
      ).data,
    ).toEqual([{ player_id: manual, yellow_cards: 1, player_of_match: true }]);
    // Later syncs now land on the merged player.
    await service.rpc('import_lineup', {
      p_fixture_id: f2,
      p_players: [{ ...hidden, member_id: 'm-hidden-2' }] as never,
      p_withheld: 0,
    });
    expect(
      (
        await anon
          .from('performances')
          .select('player_id')
          .eq('fixture_id', f2)
          .eq('player_id', manual)
      ).data,
    ).toHaveLength(1);
    // Two different England Hockey people can't be merged.
    expect(
      (await boss.db.rpc('merge_players', { p_from: placeholder.id, p_into: manual })).error
        ?.message,
    ).toMatch(/different people/);
  });

  it('prices players from points, then moves them weekly by form', async () => {
    expect((await alice.db.rpc('set_prices_from_points')).error?.message).toMatch(/managers only/i);
    expect((await anon.rpc('apply_due_price_changes')).error).not.toBeNull();
    // Nothing moves before starting prices exist.
    expect((await service.rpc('apply_due_price_changes')).data).toMatchObject({
      weeks: 0,
      waiting_for_starting_prices: true,
    });

    const { data: count } = await boss.db.rpc('set_prices_from_points');
    const all = (await anon.from('players').select('id, position, price')).data!;
    expect(count).toBe(all.length);
    expect(all.every((p) => p.price >= 40 && p.price <= 100 && p.price % 5 === 0)).toBe(true);
    // Spread across the range, not bunched at the top.
    const avg = all.reduce((sum, p) => sum + p.price, 0) / all.length;
    expect(avg).toBeGreaterThan(55);
    expect(avg).toBeLessThan(85);
    // More points always means a price at least as high, whatever the position.
    const season = new Map(
      ((await anon.from('player_season_points').select('*')).data ?? []).map((r) => [
        r.player_id,
        r.points ?? 0,
      ]),
    );
    const pts = (id: number) => season.get(id) ?? 0;
    for (const a of all) {
      for (const b of all) {
        if (pts(a.id) > pts(b.id)) expect(a.price).toBeGreaterThanOrEqual(b.price);
      }
    }
    const top = [...all].sort((a, b) => pts(b.id) - pts(a.id))[0]!;
    expect(top.price).toBe(100);
    const locked = (
      await anon.from('gameweeks').select('id').lte('deadline', new Date().toISOString())
    ).data!;
    expect((await anon.from('gameweek_pricing').select('gameweek_id')).data).toHaveLength(
      locked.length,
    );

    // A finished weekend after pricing started: two defenders, one great, one poor.
    const [good, poor] = [playerIds[1]!, playerIds[2]!];
    await service.from('players').update({ price: 60 }).in('id', [good, poor]);
    const fixtureId = (
      await service
        .from('fixtures')
        .insert({
          side_id: sides[0]!.id,
          kickoff: '2026-08-01T14:00:00+01:00',
          opponent: 'Pricing Opp',
          gameweek_id: 0,
          goals_for: 2,
          goals_against: 4,
        })
        .select('id, gameweek_id')
        .single()
    ).data!;
    const inserted = await service.from('performances').insert([
      { fixture_id: fixtureId.id, player_id: good, goals: 2, yellow_cards: 0 },
      { fixture_id: fixtureId.id, player_id: poor, goals: 0, yellow_cards: 1 },
    ]);
    expect(inserted.error).toBeNull();
    expect((await service.rpc('apply_due_price_changes')).data).toEqual({ weeks: 1, changes: 2 });
    const after = (await anon.from('players').select('id, price').in('id', [good, poor])).data!;
    expect(after.find((p) => p.id === good)!.price).toBe(63);
    expect(after.find((p) => p.id === poor)!.price).toBe(58);
    const trend = (
      await anon
        .from('player_price_trend')
        .select('player_id, change')
        .in('player_id', [good, poor])
    ).data!;
    expect(trend.find((t) => t.player_id === good)!.change).toBe(3);
    // Each gameweek moves prices once.
    expect((await service.rpc('apply_due_price_changes')).data).toEqual({ weeks: 0, changes: 0 });
  });

  it('imports Pitchero team sheets and players of the match without overriding managers', async () => {
    const w1 = sides[4]!.id;
    const mk = async (opp: string) =>
      (
        await service
          .from('fixtures')
          .insert({
            side_id: w1,
            kickoff: '2026-09-26T12:00:00+01:00',
            opponent: opp,
            gameweek_id: 0,
            goals_for: 1,
            goals_against: 0,
          })
          .select('id')
          .single()
      ).data!.id;
    const f1 = await mk('Pitchero A');
    const f2 = await mk('Pitchero B');
    const tom = (
      await boss.db
        .from('players')
        .insert({ name: 'Tom Rattle', position: 'MID', side_id: w1, price: 50 })
        .select('id')
        .single()
    ).data!.id;
    const sue = (
      await boss.db
        .from('players')
        .insert({ name: 'Sue Smith', position: 'MID', side_id: w1, price: 50 })
        .select('id')
        .single()
    ).data!.id;
    for (const f of [f1, f2]) {
      await service.from('performances').insert([
        { fixture_id: f, player_id: tom, goals: 0, player_of_match: false },
        { fixture_id: f, player_id: sue, goals: 0, player_of_match: false },
      ]);
    }
    const lineup = [
      {
        pitchero_player_id: 1,
        name: 'Thomas Rattle',
        shirt: '7',
        position: 'Fullback',
        starter: true,
      },
      { pitchero_player_id: 2, name: 'Sue Smith', shirt: '9', position: 'Forward', starter: true },
    ];
    expect(
      (
        await alice.db.rpc('import_pitchero', {
          p_fixture_id: f1,
          p_lineup: lineup as never,
          p_potm: [] as never,
        })
      ).error,
    ).not.toBeNull();

    // "Thomas" on Pitchero is "Tom" here: same initial and surname within the match.
    expect(
      (
        await service.rpc('import_pitchero', {
          p_fixture_id: f1,
          p_lineup: lineup as never,
          p_potm: ['Thomas Rattle'] as never,
        })
      ).data,
    ).toEqual({ players: 2, potm: 1 });
    expect(
      (await anon.from('pitchero_lineups').select('name, position').eq('fixture_id', f1)).data,
    ).toHaveLength(2);
    const pom = async (f: number) =>
      (
        await anon
          .from('performances')
          .select('player_id')
          .eq('fixture_id', f)
          .eq('player_of_match', true)
      ).data!.map((r) => r.player_id);
    expect(await pom(f1)).toEqual([tom]);

    // A match that already has a player of the match keeps the manager's choice.
    await service
      .from('performances')
      .update({ player_of_match: true })
      .eq('fixture_id', f2)
      .eq('player_id', sue);
    await service.rpc('import_pitchero', {
      p_fixture_id: f2,
      p_lineup: lineup as never,
      p_potm: ['Thomas Rattle'] as never,
    });
    expect(await pom(f2)).toEqual([sue]);

    // Locked matches aren't touched either.
    await service.from('performances').update({ player_of_match: false }).eq('fixture_id', f2);
    await boss.db.rpc('set_stats_lock', { p_fixture_id: f2, p_locked: true });
    await service.rpc('import_pitchero', {
      p_fixture_id: f2,
      p_lineup: lineup as never,
      p_potm: ['Sue Smith'] as never,
    });
    expect(await pom(f2)).toEqual([]);
  });

  describe('chips', () => {
    let carol: { db: Db; id: string };
    const id = (i: number) => playerIds[i]!;
    // 0 GK, 1-4 DEF, 5-8 MID, 9-10 FWD, 11 GK, 12 FWD, 13 DEF, 14 GK, 15 DEF, 16 MID, 17 FWD
    const starters = () => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(id);
    const bench = () => [14, 15, 16, 17].map(id);
    const save = (who: { db: Db }, xi: number[], captain = xi[9]!, vice = xi[10]!) =>
      who.db.rpc('save_squad', {
        p_starters: xi,
        p_bench: bench(),
        p_captain_id: captain,
        p_vice_id: vice,
      });
    const openGameweek = async () =>
      (
        await anon
          .from('gameweeks')
          .select('id')
          .gt('deadline', new Date().toISOString())
          .order('start_date')
          .limit(1)
          .single()
      ).data!.id;
    const lock = (gw: number) =>
      service
        .from('gameweeks')
        .update({ deadline: days(-1) })
        .eq('id', gw);

    beforeAll(async () => {
      carol = await signUp('carol@example.com', 'Carol XI');
      await service.from('players').update({ price: 60, active: true }).in('id', playerIds);
      for (const n of [24, 31, 38]) {
        await service.from('fixtures').insert({
          side_id: sides[0]!.id,
          kickoff: days(n),
          opponent: `Chip Opp ${n}`,
          gameweek_id: 0,
        });
      }
    });

    it('plays, swaps and cancels a chip before the deadline, hidden from others', async () => {
      const gw = await openGameweek();
      expect((await save(carol, starters())).error).toBeNull();
      expect((await carol.db.rpc('play_chip', { p_chip: 'team_bus' })).error!.message).toMatch(
        /Choose a side/,
      );
      expect((await carol.db.rpc('play_chip', { p_chip: 'rolling_subs' })).data).toBe(gw);
      // Changing your mind swaps it: still one chip per gameweek.
      expect((await carol.db.rpc('play_chip', { p_chip: 'triple_captain' })).error).toBeNull();
      const mine = (await carol.db.from('chips_played').select('chip, gameweek_id')).data;
      expect(mine).toEqual([{ chip: 'triple_captain', gameweek_id: gw }]);
      expect((await bob.db.from('chips_played').select('*').eq('user_id', carol.id)).data).toEqual(
        [],
      );
      expect((await carol.db.rpc('cancel_chip')).error).toBeNull();
      expect((await carol.db.from('chips_played').select('*')).data).toEqual([]);
      // Played for real this time: it's spent once the deadline passes.
      await carol.db.rpc('play_chip', { p_chip: 'triple_captain' });
      await lock(gw);
      expect(
        (await bob.db.from('chips_played').select('chip').eq('user_id', carol.id)).data,
      ).toEqual([{ chip: 'triple_captain' }]);
    });

    it('uses each chip once, and the wildcard makes transfers free for good', async () => {
      expect(
        (await carol.db.rpc('play_chip', { p_chip: 'triple_captain' })).error!.message,
      ).toMatch(/already used that chip/);

      // Three transfers: more than the free ones, so they cost points...
      const changed = [11, 13, 2, 3, 4, 5, 6, 7, 8, 12, 10].map(id);
      expect((await save(carol, changed)).error).toBeNull();
      const gw = await openGameweek();
      const cost = async () =>
        (await carol.db.rpc('transfer_summary', { p_user: carol.id, p_gameweek: gw })).data![0]!;
      expect((await cost()).used).toBe(3);
      expect((await cost()).hit).toBeGreaterThan(0);
      // ...until the wildcard is played, which can't then be taken back.
      expect((await carol.db.rpc('play_chip', { p_chip: 'wildcard' })).error).toBeNull();
      expect(await cost()).toMatchObject({ used: 0, hit: 0 });
      expect((await carol.db.rpc('cancel_chip')).error!.message).toMatch(/can't be taken back/);
      expect((await carol.db.rpc('play_chip', { p_chip: 'rolling_subs' })).error!.message).toMatch(
        /can't be taken back/,
      );

      // One wildcard per half of the season.
      await lock(await openGameweek());
      expect((await carol.db.rpc('play_chip', { p_chip: 'wildcard' })).error!.message).toMatch(
        /already used your wildcard for this half/,
      );
      expect((await anon.rpc('season_half', { p_date: '2026-11-01' })).data).toBe(1);
      expect((await anon.rpc('season_half', { p_date: '2027-02-01' })).data).toBe(2);
    });

    it('scores Triple Captain, Rolling Subs and Team Bus', async () => {
      // Three finished gameweeks, each with a Felixstowe 1s and a 2s match.
      const m1 = sides[0]!.id;
      const m2 = sides[1]!.id;
      const weeks: { gw: number; f1: number; f2: number }[] = [];
      for (const n of [-21, -28, -35]) {
        const f1 = (
          await service
            .from('fixtures')
            .insert({ side_id: m1, kickoff: days(n), opponent: 'Past A', gameweek_id: 0 })
            .select('id, gameweek_id')
            .single()
        ).data!;
        const f2 = (
          await service
            .from('fixtures')
            .insert({ side_id: m2, kickoff: days(n), opponent: 'Past B', gameweek_id: 0 })
            .select('id')
            .single()
        ).data!;
        weeks.push({ gw: f1.gameweek_id, f1: f1.id, f2: f2.id });
      }
      const xi = starters();
      const captain = xi[9]!;
      const subs = bench();
      for (const w of weeks) {
        await service.from('picks').insert(
          [...xi, ...subs].map((p, i) => ({
            user_id: carol.id,
            gameweek_id: w.gw,
            player_id: p,
            is_captain: p === captain,
            is_vice: p === xi[10],
            bench_order: i < 11 ? null : i - 10,
          })),
        );
        // Everyone plays: starters and subs 1-2 for the 1s, the rest for the 2s.
        const for1 = [...xi.slice(0, 10), subs[0]!, subs[1]!];
        const for2 = [xi[10]!, subs[2]!, subs[3]!];
        await boss.db.rpc('save_match_stats', {
          p_fixture_id: w.f1,
          p_goals_for: 2,
          p_goals_against: 1,
          p_stats: for1.map((p) => ({ player_id: p, goals: p === captain ? 1 : 0 })),
          p_complete: true,
        });
        await boss.db.rpc('save_match_stats', {
          p_fixture_id: w.f2,
          p_goals_for: 0,
          p_goals_against: 3,
          p_stats: for2.map((p) => ({ player_id: p, goals: 0 })),
          p_complete: true,
        });
      }
      const [triple, rolling, bus] = weeks as [
        (typeof weeks)[0],
        (typeof weeks)[0],
        (typeof weeks)[0],
      ];
      await service.from('chips_played').insert([
        { user_id: carol.id, gameweek_id: triple.gw, chip: 'triple_captain', side_id: null },
        { user_id: carol.id, gameweek_id: rolling.gw, chip: 'rolling_subs', side_id: null },
        { user_id: carol.id, gameweek_id: bus.gw, chip: 'team_bus', side_id: m1 },
      ]);

      const scored = async (gw: number) => {
        const { data, error } = await carol.db.rpc('squad_for', {
          p_user: carol.id,
          p_gameweek: gw,
        });
        expect(error).toBeNull();
        const base = new Map(
          (
            await anon
              .from('player_gameweek_points')
              .select('player_id, points')
              .eq('gameweek_id', gw)
          ).data!.map((r) => [r.player_id, r.points!]),
        );
        return { rows: new Map(data!.map((r) => [r.player_id, r])), base };
      };

      // Triple Captain: 3x the captain, everyone else as scored, subs don't count.
      let { rows, base } = await scored(triple.gw);
      expect(rows.get(captain)!.points).toBe(base.get(captain)! * 3);
      expect(rows.get(xi[0]!)!.points).toBe(base.get(xi[0]!));
      expect(subs.every((p) => !rows.get(p)!.counts)).toBe(true);

      // Rolling Subs: all 15 count, captain doubled as usual.
      ({ rows, base } = await scored(rolling.gw));
      expect([...rows.values()].every((r) => r.counts)).toBe(true);
      expect(rows.get(captain)!.points).toBe(base.get(captain)! * 2);
      const all = [...rows.values()].reduce((sum, r) => sum + r.points, 0);
      // (Only the squad's 15: other tests' matches can fall in the same week.)
      const squadBase = [...base.entries()]
        .filter(([p]) => p !== null && rows.has(p))
        .reduce((a, [, b]) => a + (b ?? 0), 0);
      expect(all).toBe(squadBase + base.get(captain)!);

      // Team Bus on the 1s: their points double (the captain's on top of the
      // armband); the vice played for the 2s, so no bus bonus.
      ({ rows, base } = await scored(bus.gw));
      expect(rows.get(xi[0]!)).toMatchObject({ points: base.get(xi[0]!)! * 2 });
      expect(rows.get(captain)!.points).toBe(base.get(captain)! * 4);
      expect(rows.get(xi[10]!)).toMatchObject({ points: base.get(xi[10]!), bus_points: 0 });

      // The league table adds it all up.
      const { data: table } = await anon.rpc('league_table');
      const total = table!.find((r) => r.user_id === carol.id)!.total;
      let expected = 0;
      // (Squads carry forward, so every locked gameweek counts, not just these.)
      const locked = (
        await anon.from('gameweeks').select('id').lte('deadline', new Date().toISOString())
      ).data!;
      for (const w of locked) {
        const { rows: r } = await scored(w.id);
        expected += [...r.values()].filter((x) => x.counts).reduce((sum, x) => sum + x.points, 0);
      }
      expect(total).toBe(expected);
    });

    it('needs 2 GK, 5 DEF, 5 MID, 3 FWD, and fixes an out-of-shape squad for free', async () => {
      const dave = await signUp('dave@example.com', 'Dave XI');
      const rpc = (xi: number[], subs: number[]) =>
        dave.db.rpc('save_squad', {
          p_starters: xi,
          p_bench: subs,
          p_captain_id: xi[9]!,
          p_vice_id: xi[8]!,
        });
      // A lopsided 15 (4 FWD, 4 DEF) is refused.
      const lopsided = await rpc(starters(), [14, 12, 16, 17].map(id));
      expect(lopsided.error!.message).toMatch(
        /needs 2 GK, 5 DEF, 5 MID and 3 FWD \(you have 2 GK, 4 DEF, 5 MID, 4 FWD\)/,
      );

      // The same lopsided squad saved last gameweek, before the rule (or
      // before a manager changed a position)...
      const open = await openGameweek();
      const before = (
        await anon
          .from('gameweeks')
          .select('id, start_date')
          .lte('deadline', new Date().toISOString())
          .order('start_date', { ascending: false })
          .limit(1)
          .single()
      ).data!.id;
      await service.from('picks').insert(
        [...starters(), ...[14, 12, 16, 17].map(id)].map((p, i) => ({
          user_id: dave.id,
          gameweek_id: before,
          player_id: p,
          is_captain: i === 9,
          is_vice: i === 8,
          bench_order: i < 11 ? null : i - 10,
        })),
      );
      // ...can be put right with 3 changes this week, over the limit of 2.
      const fixed = [11, 13, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(id);
      const res = await rpc(fixed, [14, 15, 16, 17].map(id));
      expect(res.error).toBeNull();
      expect(res.data).toBe(open);
    });
  });

  describe('tiers, the change log, and restarting scoring', () => {
    const id = (i: number) => playerIds[i]!;
    const xi = () => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(id);
    const subs = () => [14, 15, 16, 17].map(id);
    const save = (who: { db: Db }, captain = xi()[9]!) =>
      who.db.rpc('save_squad', {
        p_starters: xi(),
        p_bench: subs(),
        p_captain_id: captain,
        p_vice_id: xi()[10]!,
      });
    const settings = (row: { late_entry_until?: string | null; scoring_from?: string | null }) =>
      service.from('league_settings').update(row).eq('id', 1);
    const live = async () =>
      (
        await anon
          .from('gameweeks')
          .select('id, start_date')
          .lte('deadline', new Date().toISOString())
          .order('start_date', { ascending: false })
          .limit(1)
          .single()
      ).data!;
    const picksIn = async (user: string, gw: number) =>
      (
        await service
          .from('picks')
          .select('player_id, is_captain')
          .eq('user_id', user)
          .eq('gameweek_id', gw)
          .order('player_id')
      ).data!;
    const lastLog = async (rowId: number) =>
      (
        await boss.db
          .from('manager_log')
          .select('*')
          .eq('row_id', String(rowId))
          .order('id', { ascending: false })
          .limit(1)
      ).data![0]!;
    const price = async (player: number) =>
      (await service.from('players').select('price').eq('id', player).single()).data!.price;

    afterAll(async () => {
      await settings({ late_entry_until: null, scoring_from: null });
      await service.from('profiles').update({ is_super: false }).eq('id', boss.id);
      await service.from('profiles').update({ is_admin: false }).eq('id', alice.id);
    });

    it('only the super user appoints managers, and the super user stays one', async () => {
      // A manager who isn't the super user can't.
      const notSuper = await boss.db.rpc('set_admin', { p_user: alice.id, p_value: true });
      expect(notSuper.error!.message).toMatch(/Only the super user/);
      await service.from('profiles').update({ is_super: true }).eq('id', boss.id);
      expect(
        (await boss.db.rpc('set_admin', { p_user: alice.id, p_value: true })).error,
      ).toBeNull();
      // Alice is a manager now, but still can't appoint, or remove the super user.
      expect(
        (await alice.db.rpc('set_admin', { p_user: bob.id, p_value: true })).error,
      ).not.toBeNull();
      expect(
        (await alice.db.rpc('set_admin', { p_user: boss.id, p_value: false })).error,
      ).not.toBeNull();
      // Nobody can make themselves super.
      await alice.db
        .from('profiles')
        .update({ is_super: true } as never)
        .eq('id', alice.id);
      const { data } = await service
        .from('profiles')
        .select('is_super')
        .eq('id', alice.id)
        .single();
      expect(data).toEqual({ is_super: false });
    });

    it('logs what managers change, for the super user to see and undo', async () => {
      const player = id(5);
      const before = await price(player);
      expect(
        (
          await alice.db
            .from('players')
            .update({ price: before + 5 })
            .eq('id', player)
        ).error,
      ).toBeNull();

      const entry = await lastLog(player);
      expect(entry).toMatchObject({ actor: alice.id, op: 'update', table_name: 'players' });
      expect(entry.undone_at).toBeNull();
      // Only the super user can read it, or undo.
      expect((await alice.db.from('manager_log').select('id')).data).toEqual([]);
      expect((await alice.db.rpc('undo_change', { p_id: entry.id })).error).not.toBeNull();

      expect((await boss.db.rpc('undo_change', { p_id: entry.id })).error).toBeNull();
      expect(await price(player)).toBe(before);
      const again = await boss.db.rpc('undo_change', { p_id: entry.id });
      expect(again.error!.message).toMatch(/already been undone/);
    });

    it("won't undo a change that has been edited again since", async () => {
      const player = id(6);
      const before = await price(player);
      await alice.db
        .from('players')
        .update({ price: before + 5 })
        .eq('id', player);
      const first = (await lastLog(player)).id;
      await alice.db
        .from('players')
        .update({ price: before + 10 })
        .eq('id', player);
      const blocked = await boss.db.rpc('undo_change', { p_id: first });
      expect(blocked.error!.message).toMatch(/edited again since/);
      // Undo the later one, then the first.
      expect(
        (await boss.db.rpc('undo_change', { p_id: (await lastLog(player)).id })).error,
      ).toBeNull();
      expect((await boss.db.rpc('undo_change', { p_id: first })).error).toBeNull();
      expect(await price(player)).toBe(before);
    });

    it('lets a team made after the deadline join the live gameweek while late entry is open', async () => {
      const gw = await live();
      const erin = await signUp('late.entry@example.com', 'Late XI');
      await settings({ late_entry_until: days(1) });

      expect((await save(erin)).error).toBeNull();
      expect(await picksIn(erin.id, gw.id)).toHaveLength(15);
      // Still their first squad today: change it freely, live gameweek too.
      expect((await save(erin, xi()[8]!)).error).toBeNull();
      expect((await picksIn(erin.id, gw.id)).find((p) => p.is_captain)!.player_id).toBe(xi()[8]);
      // Three changes (over the usual 2) are fine too: it's still a first squad.
      const three = [11, 13, 2, 3, 4, 5, 6, 7, 8, 9, 12].map(id);
      const changed = await erin.db.rpc('save_squad', {
        p_starters: three,
        p_bench: [0, 15, 16, 17].map(id),
        p_captain_id: three[9]!,
        p_vice_id: three[10]!,
      });
      expect(changed.error).toBeNull();
      expect((await erin.db.rpc('bank_before_next')).data).toBe(
        (await service.from('league_settings').select('budget').single()).data!.budget,
      );
      // Back to the first squad for the checks below.
      expect((await save(erin, xi()[8]!)).error).toBeNull();

      // Someone who already had a squad this gameweek doesn't get to re-pick it.
      const early = await signUp('early.bird@example.com', 'Early XI');
      await service.from('picks').insert(
        [...xi(), ...subs()].map((p, n) => ({
          user_id: early.id,
          gameweek_id: gw.id,
          player_id: p,
          is_captain: n === 9,
          is_vice: n === 10,
          bench_order: n < 11 ? null : n - 10,
        })),
      );
      const theirs = await picksIn(early.id, gw.id);
      expect((await save(early, xi()[7]!)).error).toBeNull();
      expect(await picksIn(early.id, gw.id)).toEqual(theirs);

      // Once late entry closes, the live gameweek is locked again.
      await settings({ late_entry_until: days(-1) });
      await save(erin, xi()[9]!);
      expect((await picksIn(erin.id, gw.id)).find((p) => p.is_captain)!.player_id).toBe(xi()[8]);
    });

    it('lets a player delete their own account, team and squads', async () => {
      const leaver = await signUp('leaver@example.com', 'Leaving FC');
      expect((await save(leaver)).error).toBeNull();
      const wrong = await leaver.db.rpc('delete_my_account', { p_team_name: 'Someone Else' });
      expect(wrong.error!.message).toMatch(/isn't your team name/);

      // Typing it in any case, with stray spaces, is fine.
      expect(
        (await leaver.db.rpc('delete_my_account', { p_team_name: ' leaving fc ' })).error,
      ).toBeNull();
      expect((await service.from('profiles').select('id').eq('id', leaver.id)).data).toEqual([]);
      expect(
        (await service.from('picks').select('player_id').eq('user_id', leaver.id)).data,
      ).toEqual([]);
      const again = await createClient<Database>(URL!, ANON!, opts).auth.signInWithPassword({
        email: 'leaver@example.com',
        password: 'password123',
      });
      expect(again.error).not.toBeNull();
      expect((await anon.rpc('league_table')).data!.some((r) => r.user_id === leaver.id)).toBe(
        false,
      );

      // The super user can't delete themselves.
      const team = (await service.from('profiles').select('team_name').eq('id', boss.id).single())
        .data!.team_name;
      expect(
        (await boss.db.rpc('delete_my_account', { p_team_name: team })).error!.message,
      ).toMatch(/super user/);
    });

    it('lets a manager remove a player, the super user remove a manager, and nobody the super user', async () => {
      const gone = await signUp('removed@example.com', 'Removed XI');
      // Alice is a manager here (appointed above), not the super user.
      const self = await alice.db.rpc('remove_user', { p_user: alice.id, p_team_name: 'x' });
      expect(self.error!.message).toMatch(/Delete account/);
      const bossTeam = (
        await service.from('profiles').select('team_name').eq('id', boss.id).single()
      ).data!.team_name;
      expect(
        (await alice.db.rpc('remove_user', { p_user: boss.id, p_team_name: bossTeam })).error!
          .message,
      ).toMatch(/can't be removed/);
      // Bob isn't a manager: can't remove anyone.
      expect(
        (await bob.db.rpc('remove_user', { p_user: gone.id, p_team_name: 'Removed XI' })).error,
      ).not.toBeNull();

      expect(
        (await alice.db.rpc('remove_user', { p_user: gone.id, p_team_name: 'Wrong' })).error!
          .message,
      ).toMatch(/isn't their team name/);
      expect(
        (await alice.db.rpc('remove_user', { p_user: gone.id, p_team_name: 'Removed XI' })).error,
      ).toBeNull();
      expect((await service.from('profiles').select('id').eq('id', gone.id)).data).toEqual([]);

      // It's in the change log, and can't be undone.
      const entry = (
        await boss.db
          .from('manager_log')
          .select('*')
          .eq('table_name', 'accounts')
          .eq('row_id', gone.id)
          .single()
      ).data!;
      expect(entry).toMatchObject({ actor: alice.id, op: 'delete' });
      expect((entry.old_data as { team_name: string }).team_name).toBe('Removed XI');
      expect((await boss.db.rpc('undo_change', { p_id: entry.id })).error!.message).toMatch(
        /can't be undone/,
      );

      // A manager can only be removed by the super user.
      const mgr = await signUp('second.manager@example.com', 'Second Mgr');
      await boss.db.rpc('set_admin', { p_user: mgr.id, p_value: true });
      expect(
        (await alice.db.rpc('remove_user', { p_user: mgr.id, p_team_name: 'Second Mgr' })).error!
          .message,
      ).toMatch(/Only the super user/);
      expect(
        (await boss.db.rpc('remove_user', { p_user: mgr.id, p_team_name: 'Second Mgr' })).error,
      ).toBeNull();
    });

    it('says which teams have never saved a squad, and nothing more', async () => {
      const fresh = await signUp('no.squad@example.com', 'No Squad XI');
      const without = (await anon.rpc('teams_without_squad')).data!;
      expect(without).toContain(fresh.id);
      expect((await save(fresh)).error).toBeNull();
      expect((await anon.rpc('teams_without_squad')).data!).not.toContain(fresh.id);
    });

    it('banks unused free transfers, up to the cap, and takes -4 for each extra', async () => {
      const banker = await signUp('banker@example.com', 'Bank XI');
      const gws = (
        await anon.from('gameweeks').select('id, deadline, start_date').order('start_date')
      ).data!;
      const [g0, g1, g2, g3] = gws;
      const squadA = [...xi(), ...subs()];
      const others = (await service.from('players').select('id').order('id'))
        .data!.map((p) => p.id)
        .filter((p) => !squadA.includes(p))
        .slice(0, 5);
      const put = (gw: number, players: number[]) =>
        service.from('picks').insert(
          players.map((p, n) => ({
            user_id: banker.id,
            gameweek_id: gw,
            player_id: p,
            is_captain: n === 0,
            is_vice: n === 1,
            bench_order: n < 11 ? null : n - 10,
          })),
        );
      await put(g0!.id, squadA); // first squad
      await put(g1!.id, squadA); // no transfers: two banked
      await put(g2!.id, [...others, ...squadA.slice(5)]); // five transfers, four free
      const summary = async (gw: number) =>
        (await banker.db.rpc('transfer_summary', { p_user: banker.id, p_gameweek: gw })).data![0];
      expect(await summary(g1!.id)).toEqual({ used: 0, free: 2, hit: 0 });
      expect(await summary(g2!.id)).toEqual({ used: 5, free: 4, hit: 4 });
      // Spent past the bank: back to the weekly two. No save that week: no transfers.
      expect(await summary(g3!.id)).toEqual({ used: 0, free: 2, hit: 0 });

      // The cap: a long run of no transfers banks five at most.
      await service.from('league_settings').update({ max_free_transfers: 3 }).eq('id', 1);
      expect((await summary(g2!.id))!.free).toBe(3);
      await service.from('league_settings').update({ max_free_transfers: 5 }).eq('id', 1);

      // Scoring restarted at g1: a fresh start for everyone, so a squad from
      // before it banks nothing from g1 (0037): two, not four, in g2.
      await service.from('league_settings').update({ scoring_from: g1!.start_date }).eq('id', 1);
      expect((await summary(g2!.id))!.free).toBe(2);
      await service.from('league_settings').update({ scoring_from: null }).eq('id', 1);

      // The league table takes the hit off that gameweek, once it's locked.
      const total = async () =>
        (await anon.rpc('league_table')).data!.find((r) => r.user_id === banker.id)!.total;
      const withHit = await total();
      await service.from('league_settings').update({ transfer_hit: 0 }).eq('id', 1);
      const noHit = await total();
      await service.from('league_settings').update({ transfer_hit: 4 }).eq('id', 1);
      expect(noHit - withHit).toBe(new Date(g2!.deadline) <= new Date() ? 4 : 0);
      expect(new Date(g2!.deadline) <= new Date()).toBe(true);

      // A waiver (0040): the squad stays, the cost goes, everywhere at once.
      await service
        .from('transfer_hit_waivers')
        .insert({ user_id: banker.id, gameweek_id: g2!.id, reason: 'test' });
      expect(await summary(g2!.id)).toEqual({ used: 5, free: 4, hit: 0 });
      expect(await total()).toBe(noHit);
      // It's for that gameweek only, and nobody can see or add one from the app.
      expect((await banker.db.from('transfer_hit_waivers').select('*')).error).not.toBeNull();
      expect(
        (
          await banker.db
            .from('transfer_hit_waivers')
            .insert({ user_id: banker.id, gameweek_id: g3!.id })
        ).error,
      ).not.toBeNull();
      await service.from('transfer_hit_waivers').delete().eq('user_id', banker.id);
      expect(await total()).toBe(withHit);
      await service.from('picks').delete().eq('user_id', banker.id);
    });

    it("won't undo adding something that's since been used, and undoes a delete in full", async () => {
      const side = sides[0]!;
      const added = await alice.db
        .from('players')
        .insert({ name: 'Undo Test', position: 'MID', side_id: side.id, price: 50 })
        .select('id')
        .single();
      expect(added.error).toBeNull();
      const pid = added.data!.id;
      await service
        .from('price_changes')
        .insert({ player_id: pid, old_price: 50, new_price: 55, reason: 'weekly' });
      const entry = await lastLog(pid);
      const refused = await boss.db.rpc('undo_change', { p_id: entry.id });
      expect(refused.error!.message).toMatch(/now used in its price history/);

      // Deleting the player takes its price history; undo puts both back.
      expect((await alice.db.from('players').delete().eq('id', pid)).error).toBeNull();
      expect((await service.from('price_changes').select('id').eq('player_id', pid)).data).toEqual(
        [],
      );
      const deleted = (
        await boss.db
          .from('manager_log')
          .select('id')
          .eq('table_name', 'players')
          .eq('row_id', String(pid))
          .eq('op', 'delete')
          .single()
      ).data!;
      expect((await boss.db.rpc('undo_change', { p_id: deleted.id })).error).toBeNull();
      expect((await service.from('players').select('name').eq('id', pid)).data).toEqual([
        { name: 'Undo Test' },
      ]);
      expect(
        (await service.from('price_changes').select('new_price').eq('player_id', pid)).data,
      ).toEqual([{ new_price: 55 }]);
      await service.from('players').delete().eq('id', pid);
    });

    it('totals who is selected and transferred in and out, without showing squads', async () => {
      const trader = await signUp('trader@example.com', 'Trade XI');
      const gws = (await anon.from('gameweeks').select('id, deadline').order('start_date')).data!;
      const nextIdx = gws.findIndex((g) => new Date(g.deadline) > new Date());
      const [prev, next] = [gws[nextIdx - 1]!, gws[nextIdx]!];
      const squad = [...xi(), ...subs()];
      const newcomer = (await service.from('players').select('id').order('id'))
        .data!.map((p) => p.id)
        .find((p) => !squad.includes(p))!;
      const put = (gw: number, players: number[]) =>
        service.from('picks').insert(
          players.map((p, n) => ({
            user_id: trader.id,
            gameweek_id: gw,
            player_id: p,
            is_captain: n === 0,
            is_vice: n === 1,
            bench_order: n < 11 ? null : n - 10,
          })),
        );
      const market = async () =>
        new Map((await anon.rpc('player_market')).data!.map((r) => [r.player_id, r]));

      await put(prev.id, squad);
      const before = await market();
      await put(next.id, [newcomer, ...squad.slice(1)]); // one transfer: out squad[0], in newcomer
      const after = await market();
      expect(after.get(newcomer)!.transfers_in).toBe(before.get(newcomer)!.transfers_in + 1);
      expect(after.get(squad[0]!)!.transfers_out).toBe(before.get(squad[0]!)!.transfers_out + 1);
      expect(after.get(newcomer)!.selected_by).toBeGreaterThan(before.get(newcomer)!.selected_by);
      expect(after.get(squad[1]!)!.selected_by).toBeGreaterThan(0);
      await service.from('picks').delete().eq('user_id', trader.id);
    });

    it('keeps phone reminders private, and knows what to tell each manager', async () => {
      const phone = await signUp('phone@example.com', 'Phone XI');
      const other = await signUp('other.phone@example.com', 'Other XI');
      const sub = (user: string, n: number) => ({
        user_id: user,
        endpoint: `https://push.example/${n}`,
        p256dh: 'key',
        auth: 'auth',
      });
      expect((await phone.db.from('push_subscriptions').insert(sub(phone.id, 1))).error).toBeNull();
      // Not for someone else, and nobody sees anyone else's.
      expect(
        (await phone.db.from('push_subscriptions').insert(sub(other.id, 2))).error,
      ).not.toBeNull();
      expect((await other.db.from('push_subscriptions').select('endpoint')).data).toEqual([]);
      expect((await anon.rpc('vapid_public_key')).error).toBeNull();

      const next = (
        await anon
          .from('gameweeks')
          .select('id')
          .gt('deadline', new Date().toISOString())
          .order('start_date')
          .limit(1)
          .single()
      ).data!.id;
      // Only the reminders function (service role) can read who to remind.
      expect((await phone.db.rpc('reminder_targets', { p_gameweek: next })).error).not.toBeNull();
      const targets = (await service.rpc('reminder_targets', { p_gameweek: next })).data!;
      expect(targets.find((t) => t.user_id === phone.id)).toMatchObject({
        has_squad: false,
        no_game: [],
      });
      // Saved a team and asked to hear only while unsaved: no reminder.
      expect((await save(phone)).error).toBeNull();
      await phone.db.from('profiles').update({ remind_only_unsaved: true }).eq('id', phone.id);
      const after = (await service.rpc('reminder_targets', { p_gameweek: next })).data!;
      expect(after.some((t) => t.user_id === phone.id)).toBe(false);
    });

    it('gives Capt %, points per gameweek and the Cup entrants', async () => {
      const market = (await anon.rpc('player_market')).data!;
      expect(market.every((r) => r.captained_by <= r.selected_by)).toBe(true);
      const points = (await anon.rpc('league_points')).data!;
      const table = (await anon.rpc('league_table')).data!;
      for (const row of table.slice(0, 3)) {
        const sum = points
          .filter((p) => p.user_id === row.user_id)
          .reduce((n, p) => n + p.points, 0);
        expect(sum).toBe(row.total);
      }
      const gw = (await anon.from('gameweeks').select('id').order('start_date').limit(1).single())
        .data!.id;
      expect((await anon.rpc('cup_entrants', { p_gameweek: gw })).error).toBeNull();
    });

    it('counts points from the gameweek scoring restarted', async () => {
      const gw = await live();
      await settings({ scoring_from: gw.start_date });
      const { data } = await anon.rpc('league_table');
      for (const r of data!) expect(r.total).toBe(r.latest); // only the live gameweek counts
      await settings({ scoring_from: null });
    });
  });

  it("keeps each side's latest sync result, for managers only", async () => {
    const side = sides[0]!;
    const record = (ok: boolean, message: string) =>
      service.rpc('record_sync_results', {
        p_results: [{ source: side.name, side_id: side.id, ok, message }],
      });
    expect((await record(true, 'fine')).error).toBeNull();
    expect((await record(false, 'page moved')).error).toBeNull();
    // Only eh-sync (service role) can record.
    expect((await alice.db.rpc('record_sync_results', { p_results: [] })).error).not.toBeNull();

    const { data } = await boss.db.from('sync_status').select('*').eq('source', side.name);
    expect(data).toHaveLength(1);
    expect(data![0]).toMatchObject({ ok: false, message: 'page moved', side_id: side.id });
    expect(data![0]!.last_ok_at).not.toBeNull(); // kept from the run that worked
    expect((await alice.db.from('sync_status').select('*')).data).toEqual([]);
    expect((await anon.from('sync_status').select('*')).data ?? []).toEqual([]);
    await service.from('sync_status').delete().eq('source', side.name);
  });
});

describe.skipIf(!configured)('fixes from the code review', () => {
  const signIn = async (email: string) => {
    const db = createClient<Database>(URL!, ANON!, opts);
    const { data, error } = await db.auth.signInWithPassword({ email, password: 'password123' });
    if (error) throw error;
    return { db, id: data.user.id };
  };
  const fixture = async (side_id: number, kickoff: string, opponent: string) =>
    (
      await service
        .from('fixtures')
        .insert({ side_id, kickoff, opponent, gameweek_id: 0 })
        .select('id, gameweek_id')
        .single()
    ).data!;
  const deadlineOf = async (gw: number) =>
    (await anon.from('gameweeks').select('deadline').eq('id', gw).single()).data!.deadline;

  it('locks a gameweek an hour before its first game', async () => {
    const sides = (await service.from('sides').select('id').order('sort_order')).data!;
    // Saturday 15 May 2027 (BST). First game 14:00 UK: deadline 13:00 UK, 12:00 UTC.
    const sat = await fixture(sides[0]!.id, '2027-05-15T13:00:00+00:00', 'Saturday Opp');
    expect(await deadlineOf(sat.gameweek_id)).toBe('2027-05-15T12:00:00+00:00');
    // A game with no time yet (00:00) changes nothing.
    await fixture(sides[1]!.id, '2027-05-14T23:00:00+00:00', 'Time TBC'); // 00:00 UK on the 15th
    expect(await deadlineOf(sat.gameweek_id)).toBe('2027-05-15T12:00:00+00:00');
    // A Wednesday evening game brings it forward to an hour before.
    const wed = await fixture(sides[2]!.id, '2027-05-12T18:30:00+00:00', 'Midweek Opp');
    expect(wed.gameweek_id).toBe(sat.gameweek_id);
    expect(await deadlineOf(sat.gameweek_id)).toBe('2027-05-12T17:30:00+00:00');
    // Moved to the Sunday, it goes back to an hour before the Saturday game.
    await service
      .from('fixtures')
      .update({ kickoff: '2027-05-16T13:00:00+00:00' })
      .eq('id', wed.id);
    expect(await deadlineOf(sat.gameweek_id)).toBe('2027-05-15T12:00:00+00:00');
  });

  it('runs the safety-net syncs at Saturday 20:00, Sunday 17:00 and Monday 09:00 UK, either side of the clock change', async () => {
    const due = async (at: string) =>
      (await service.rpc('weekend_sync_due', { p_now: at })).data as boolean;
    // British Summer Time: Saturday 20:00 UK is 19:00 UTC.
    expect(await due('2026-10-17T19:00:00Z')).toBe(true);
    expect(await due('2026-10-17T20:00:00Z')).toBe(false);
    expect(await due('2026-10-18T16:05:00Z')).toBe(true); // Sunday 17:05 UK
    expect(await due('2026-10-18T16:15:00Z')).toBe(false); // too late in the hour
    // After the clocks go back (25 Oct): UK time is UTC.
    expect(await due('2026-10-31T20:00:00Z')).toBe(true);
    expect(await due('2026-10-31T19:00:00Z')).toBe(false);
    expect(await due('2026-11-01T17:00:00Z')).toBe(true);
    // Monday 09:00 UK, for the weekly price changes: 08:00 UTC in summer, 09:00 in winter.
    expect(await due('2026-10-19T08:00:00Z')).toBe(true);
    expect(await due('2026-11-02T09:00:00Z')).toBe(true);
    expect(await due('2026-11-02T08:00:00Z')).toBe(false);
    // Not on other days.
    expect(await due('2026-10-16T19:00:00Z')).toBe(false);
  });

  it('syncs two hours after each game should have finished (kick-off + 3h25)', async () => {
    const sides = (await service.from('sides').select('id').order('sort_order')).data!;
    const ago = (mins: number) => new Date(Date.now() - mins * 60_000).toISOString();
    const due = await fixture(sides[0]!.id, ago(206), 'Sync Due');
    const early = await fixture(sides[1]!.id, ago(200), 'Sync Not Yet');
    const old = await fixture(sides[2]!.id, ago(4 * 24 * 60), 'Sync Too Old');
    const dueIds = async () =>
      ((await service.rpc('fixtures_due_for_sync')).data ?? []) as number[];
    let ids = await dueIds();
    expect(ids).toContain(due.id);
    expect(ids).not.toContain(early.id);
    expect(ids).not.toContain(old.id);
    // No Vault secrets locally: nothing is sent, and the game stays due.
    expect((await service.rpc('run_due_sync')).data).toBe(0);
    expect(await dueIds()).toContain(due.id);
    // Once synced it isn't due again, until its kick-off moves.
    await service
      .from('fixtures')
      .update({ auto_synced_at: new Date().toISOString() })
      .eq('id', due.id);
    expect(await dueIds()).not.toContain(due.id);
    await service
      .from('fixtures')
      .update({ kickoff: ago(210) })
      .eq('id', due.id);
    ids = await dueIds();
    expect(ids).toContain(due.id);
    // Not cluttering later tests.
    await service.from('fixtures').delete().in('id', [due.id, early.id, old.id]);
  });

  it('gives player of the match only to a clear name match', async () => {
    const side = (await service.from('sides').select('id').order('sort_order')).data![5]!.id;
    const f = (
      await service
        .from('fixtures')
        .insert({
          side_id: side,
          kickoff: '2026-09-27T12:00:00+01:00',
          opponent: 'Two Entwistles',
          gameweek_id: 0,
          goals_for: 2,
          goals_against: 1,
        })
        .select('id')
        .single()
    ).data!.id;
    const ids = (
      await service
        .from('players')
        .insert([
          { name: 'Sam Entwistle', position: 'MID', side_id: side, price: 50 },
          { name: 'Sophie Entwistle', position: 'MID', side_id: side, price: 50 },
        ])
        .select('id, name')
    ).data!;
    await service
      .from('performances')
      .insert(
        ids.map((p) => ({ fixture_id: f, player_id: p.id, goals: 0, player_of_match: false })),
      );
    const potm = async () =>
      (
        await anon
          .from('performances')
          .select('player_id')
          .eq('fixture_id', f)
          .eq('player_of_match', true)
      ).data!.map((r) => r.player_id);
    // "S Entwistle" could be either, so nobody gets it.
    await service.rpc('import_pitchero', {
      p_fixture_id: f,
      p_lineup: [] as never,
      p_potm: ['S. Entwistle'] as never,
    });
    expect(await potm()).toEqual([]);
    // The full name settles it.
    await service.rpc('import_pitchero', {
      p_fixture_id: f,
      p_lineup: [] as never,
      p_potm: ['Sophie Entwistle'] as never,
    });
    expect(await potm()).toEqual([ids.find((p) => p.name === 'Sophie Entwistle')!.id]);
  });

  it('gives chips back each season', async () => {
    const erin = await signUp('erin@example.com', 'Erin XI');
    const lastSeason = (
      await service
        .from('gameweeks')
        .insert({ start_date: '2025-10-04', deadline: '2025-10-04T09:00:00+00:00' })
        .select('id')
        .single()
    ).data!.id;
    await service
      .from('chips_played')
      .insert([{ user_id: erin.id, gameweek_id: lastSeason, chip: 'triple_captain' }]);
    const played = await erin.db.rpc('play_chip', { p_chip: 'triple_captain' });
    expect(played.error).toBeNull();
    // Once this season, though.
    await erin.db.rpc('cancel_chip');
    const thisSeason = (
      await service
        .from('gameweeks')
        .select('id')
        .lte('deadline', new Date().toISOString())
        .gte('start_date', '2026-07-01')
        .limit(1)
        .single()
    ).data!.id;
    await service
      .from('chips_played')
      .insert([{ user_id: erin.id, gameweek_id: thisSeason, chip: 'triple_captain' }]);
    expect((await erin.db.rpc('play_chip', { p_chip: 'triple_captain' })).error!.message).toMatch(
      /already used that chip this season/,
    );
  });

  it('keeps the armband and starting place when merging two picked players', async () => {
    const boss = await signIn('boss@example.com');
    const frank = await signUp('frank@example.com', 'Frank XI');
    const side = (await service.from('sides').select('id').order('sort_order')).data![0]!.id;
    const [from, into] = (
      await service
        .from('players')
        .insert([
          { name: 'Name withheld #99 (M1)', position: 'FWD', side_id: side, price: 50 },
          { name: 'Real Ninety-Nine', position: 'FWD', side_id: side, price: 50 },
        ])
        .select('id')
    ).data!.map((p) => p.id);
    const gw = (
      await service
        .from('gameweeks')
        .select('id')
        .lte('deadline', new Date().toISOString())
        .limit(1)
        .single()
    ).data!.id;
    await service.from('picks').insert([
      { user_id: frank.id, gameweek_id: gw, player_id: from!, is_captain: true, bench_order: null },
      { user_id: frank.id, gameweek_id: gw, player_id: into!, is_captain: false, bench_order: 2 },
    ]);
    const merged = await boss.db.rpc('merge_players', { p_from: from!, p_into: into! });
    expect(merged.error).toBeNull();
    const picks = (
      await service
        .from('picks')
        .select('player_id, is_captain, bench_order')
        .eq('user_id', frank.id)
        .eq('gameweek_id', gw)
    ).data!;
    expect(picks).toEqual([{ player_id: into, is_captain: true, bench_order: null }]);
  });

  it('merges one person registered twice on England Hockey, and the sync keeps them as one', async () => {
    const boss = await signIn('boss@example.com');
    const side = (await service.from('sides').select('id').order('sort_order')).data![0]!.id;
    const [first, second] = (
      await service
        .from('players')
        .insert([
          {
            name: 'Twice Registered',
            position: 'MID',
            side_id: side,
            price: 50,
            eh_member_id: 'eh-a',
          },
          {
            name: 'Twice Registered',
            position: 'MID',
            side_id: side,
            price: 50,
            eh_member_id: 'eh-b',
          },
        ])
        .select('id')
        .order('id')
    ).data!.map((p) => p.id);
    const fixture = (
      await service
        .from('fixtures')
        .insert({ side_id: side, kickoff: days(-40), opponent: 'Alias Opp', gameweek_id: 0 })
        .select('id')
        .single()
    ).data!.id;
    const line = (member: string) => ({
      member_id: member,
      name: 'Twice Registered',
      withheld: false,
      shirt: '8',
      is_gk: false,
      goals: 1,
      green_cards: 0,
      yellow_cards: 0,
      red_cards: 0,
    });

    // Without saying they're the same person, still refused.
    const refused = await boss.db.rpc('merge_players', { p_from: second!, p_into: first! });
    expect(refused.error!.message).toMatch(/different people on England Hockey/);
    expect(
      (
        await boss.db.rpc('merge_players', {
          p_from: second!,
          p_into: first!,
          p_same_person: true,
        })
      ).error,
    ).toBeNull();

    // The next sync lists them under the second id: no new player, the goal is theirs.
    const res = await service.rpc('import_lineup', {
      p_fixture_id: fixture,
      p_players: [line('eh-b')] as never,
      p_withheld: 0,
    });
    expect(res.data).toEqual({ created: 0, players: 1 });
    expect(
      (await service.from('players').select('id').eq('name', 'Twice Registered')).data,
    ).toEqual([{ id: first }]);
    expect(
      (await service.from('performances').select('player_id, goals').eq('fixture_id', fixture))
        .data,
    ).toEqual([{ player_id: first, goals: 1 }]);
    await service.from('fixtures').delete().eq('id', fixture);
    await service.from('players').delete().eq('id', first!);
  });

  it('keeps the league table up to date when points change', async () => {
    const locked = (
      await anon.from('gameweeks').select('id').lte('deadline', new Date().toISOString())
    ).data!;
    // What the table should say, worked out afresh for each locked gameweek.
    const fresh = async (user: string) => {
      let sum = 0;
      for (const w of locked) {
        const { data } = await anon.rpc('squad_for', { p_user: user, p_gameweek: w.id });
        sum += (data ?? []).reduce((n, r) => n + (r.counts ? r.points : 0), 0);
      }
      return sum;
    };
    const before = (await anon.rpc('league_table')).data!;
    expect((await anon.rpc('league_table')).data).toEqual(before);
    const top = before.find((r) => r.total > 0)!;
    expect(top.total).toBe(await fresh(top.user_id));

    // A goal for one of their players: the table follows.
    const { data: picks } = await service
      .from('picks')
      .select('player_id')
      .eq('user_id', top.user_id);
    const { data: perfs } = await service
      .from('performances')
      .select('id, goals')
      .in('player_id', [...new Set(picks!.map((p) => p.player_id))]);
    const perf = perfs![0]!;
    await service
      .from('performances')
      .update({ goals: perf.goals + 1 })
      .eq('id', perf.id);
    const after = (await anon.rpc('league_table')).data!.find((r) => r.user_id === top.user_id)!;
    expect(after.total).toBe(await fresh(top.user_id));
    await service.from('performances').update({ goals: perf.goals }).eq('id', perf.id);
    const back = (await anon.rpc('league_table')).data!.find((r) => r.user_id === top.user_id)!;
    expect(back.total).toBe(top.total);
  });
  describe('walkovers', () => {
    it('stores a walkover, clears its stats, and scores only player of the match on it', async () => {
      const sides = (await service.from('sides').select('id').order('sort_order')).data!;
      const m4 = sides[3]!.id;
      const row = (walkover: string | null) => ({
        eh_fixture_id: 'wo-test-1',
        kickoff: '2025-09-13T14:30:00',
        opponent: 'East Coast 2',
        is_home: false,
        goals_for: 0,
        goals_against: 5,
        eh_team_id: null,
        walkover,
      });
      await service.rpc('import_fixtures', {
        p_side_id: m4,
        p_competition: 'League',
        p_rows: [row(null)],
      });
      const f = (
        await service.from('fixtures').select('id').eq('eh_fixture_id', 'wo-test-1').single()
      ).data!;
      const p = (
        await service
          .from('players')
          .insert({ name: 'Walkover Keeper', position: 'GK', side_id: m4, price: 40 })
          .select('id')
          .single()
      ).data!;
      expect(
        (await service.from('performances').insert({ player_id: p.id, fixture_id: f.id })).error,
      ).toBeNull();
      // The sync learns it was a walkover we conceded: the stats go.
      await service.rpc('import_fixtures', {
        p_side_id: m4,
        p_competition: 'League',
        p_rows: [row('against')],
      });
      const after = (await service.from('fixtures').select('walkover').eq('id', f.id).single())
        .data!;
      expect(after.walkover).toBe('against');
      const { count } = await service
        .from('performances')
        .select('*', { count: 'exact', head: true })
        .eq('fixture_id', f.id);
      expect(count).toBe(0);
      // A manager can add a player of the match (0034); only that scores.
      const added = await service
        .from('performances')
        .insert({ player_id: p.id, fixture_id: f.id, player_of_match: true });
      expect(added.error).toBeNull();
      const gw = (await service.from('fixtures').select('gameweek_id').eq('id', f.id).single())
        .data!;
      const pts = (
        await service
          .from('player_gameweek_points')
          .select('points')
          .eq('player_id', p.id)
          .eq('gameweek_id', gw.gameweek_id)
          .single()
      ).data!;
      expect(pts.points).toBe(3);
      const line = {
        position: 'GK' as const,
        goals: 0,
        green_cards: 0,
        yellow_cards: 0,
        red_cards: 0,
        player_of_match: true,
        goals_for: 0,
        goals_against: 5,
        is_home: false,
        walkover: true,
      };
      const { data: db } = await anon.rpc('performance_points', {
        p_position: 'GK',
        p_goals: 0,
        p_assists: 0,
        p_green: 0,
        p_yellow: 0,
        p_red: 0,
        p_player_of_match: true,
        p_goals_for: 0,
        p_goals_against: 5,
        p_is_home: false,
        p_walkover: true,
      });
      expect(db).toBe(points(line));
    });
  });

  describe('injured and unavailable players (0042)', () => {
    it('managers set a flag, everyone can read it, players cannot change it', async () => {
      const sides = (await service.from('sides').select('id').order('sort_order')).data!;
      const player = (
        await service
          .from('players')
          .insert({ name: 'Flag Test', position: 'MID', side_id: sides[0]!.id, price: 50 })
          .select('id')
          .single()
      ).data!;
      const fan = await signUp('flag-fan@example.com', 'Flag Fan');
      const admin = await signUp('flag-admin@example.com', 'Flag Admin');
      await service.from('profiles').update({ is_admin: true }).eq('id', admin.id);

      const set = (db: Db) =>
        db.from('player_status').upsert({
          player_id: player.id,
          status: 'out',
          note: 'Broken finger',
          back_by: '2099-01-01',
          set_at: new Date().toISOString(),
        });
      expect((await set(fan.db)).error).not.toBeNull();
      expect((await set(admin.db)).error).toBeNull();
      const { data: seen } = await anon
        .from('player_status')
        .select('status, note, set_by')
        .eq('player_id', player.id)
        .single();
      expect(seen).toEqual({ status: 'out', note: 'Broken finger', set_by: admin.id });
      // Only doubtful or out; Available is no row at all.
      expect(
        (
          await admin.db
            .from('player_status')
            .update({ status: 'available' as never })
            .eq('player_id', player.id)
        ).error,
      ).not.toBeNull();
      await fan.db.from('player_status').delete().eq('player_id', player.id);
      expect(
        (await anon.from('player_status').select('player_id').eq('player_id', player.id)).data,
      ).toHaveLength(1);
      await admin.db.from('player_status').delete().eq('player_id', player.id);
      expect(
        (await anon.from('player_status').select('player_id').eq('player_id', player.id)).data,
      ).toHaveLength(0);
      await service.from('profiles').update({ is_admin: false }).eq('id', admin.id);
      await service.from('players').delete().eq('id', player.id);
    });
  });

  describe('Pitchero availability flags (0043)', () => {
    it('replaces the last upload, never a manager flag, managers only', async () => {
      const sides = (await service.from('sides').select('id').order('sort_order')).data!;
      const made = (
        await service
          .from('players')
          .insert(
            ['Avail One', 'Avail Two', 'Avail Three'].map((name) => ({
              name,
              position: 'MID',
              side_id: sides[0]!.id,
              price: 50,
            })),
          )
          .select('id')
      ).data!;
      const [a, b, c] = made.map((p) => p.id) as [number, number, number];
      const fan = await signUp('avail-fan@example.com', 'Avail Fan');
      const admin = await signUp('avail-admin@example.com', 'Avail Admin');
      await service.from('profiles').update({ is_admin: true }).eq('id', admin.id);
      // A manager's own flag on b.
      await admin.db.from('player_status').upsert({
        player_id: b,
        status: 'out',
        note: 'Broken finger',
        set_at: new Date().toISOString(),
        source: 'manager',
      });
      const upload = (db: Db, flags: { player_id: number; status: string }[]) =>
        db.rpc('apply_pitchero_availability', {
          p_flags: flags.map((f) => ({ ...f, note: 'Pitchero', back_by: '2099-01-01' })),
        });
      expect((await upload(fan.db, [{ player_id: a, status: 'out' }])).error).not.toBeNull();
      expect(
        (
          await upload(admin.db, [
            { player_id: a, status: 'out' },
            { player_id: b, status: 'doubtful' },
          ])
        ).data,
      ).toBe(1);
      const read = async () =>
        (
          await anon
            .from('player_status')
            .select('player_id, status, source, note')
            .in('player_id', [a, b, c])
            .order('player_id')
        ).data;
      expect(await read()).toEqual([
        { player_id: a, status: 'out', source: 'pitchero', note: 'Pitchero' },
        { player_id: b, status: 'out', source: 'manager', note: 'Broken finger' },
      ]);
      // Next week's upload replaces this week's: a is cleared, c flagged.
      await upload(admin.db, [{ player_id: c, status: 'doubtful' }]);
      expect((await read())!.map((r) => r.player_id)).toEqual([b, c]);
      // b's manager flag runs out (back by yesterday): Pitchero can flag b now (0049).
      await service.from('player_status').update({ back_by: '2020-01-01' }).eq('player_id', b);
      expect((await upload(admin.db, [{ player_id: b, status: 'doubtful' }])).data).toBe(1);
      expect((await read())!.find((r) => r.player_id === b)).toMatchObject({
        status: 'doubtful',
        source: 'pitchero',
      });
      await service.from('profiles').update({ is_admin: false }).eq('id', admin.id);
      await service.from('players').delete().in('id', [a, b, c]);
    });
  });

  describe('training points (0044)', () => {
    it('scores a day each, up to 2, for starters and subs, doubled for the captain', async () => {
      const settingsBefore = (
        await service.from('league_settings').select('training_from').eq('id', 1).single()
      ).data!;
      await service.from('league_settings').update({ training_from: '2024-01-01' }).eq('id', 1);
      const side = (await service.from('sides').select('id').order('sort_order').limit(1).single())
        .data!.id;
      const fx = (
        await service
          .from('fixtures')
          .insert({
            side_id: side,
            kickoff: '2024-02-10T14:00:00+00:00',
            opponent: 'Training Opp',
            gameweek_id: 0,
            goals_for: 1,
            goals_against: 0,
          })
          .select('id, gameweek_id')
          .single()
      ).data!;
      const gw = fx.gameweek_id;
      const shape = [
        'GK',
        'DEF',
        'DEF',
        'DEF',
        'DEF',
        'MID',
        'MID',
        'MID',
        'MID',
        'FWD',
        'FWD',
        'GK',
        'DEF',
        'MID',
        'FWD',
      ];
      const made = (
        await service
          .from('players')
          .insert(
            shape.map((position, i) => ({
              name: `Trainer ${i}`,
              position,
              side_id: side,
              price: 50,
            })),
          )
          .select('id')
          .order('id')
      ).data!.map((p) => p.id);
      const [m1, m2, m3] = [made[5]!, made[6]!, made[7]!];
      const m5 = made[13]!;
      const fan = await signUp('training-fan@example.com', 'Training Fan');
      await service.from('picks').insert(
        made.map((player_id, i) => ({
          user_id: fan.id,
          gameweek_id: gw,
          player_id,
          is_captain: player_id === m1,
          is_vice: player_id === m2,
          bench_order: i < 11 ? null : i - 10,
        })),
      );
      // Every starter but m1 (captain) and m3 played; on the bench only m5.
      const played = made.filter((id, i) => (i < 11 && id !== m1 && id !== m3) || id === m5);
      await service
        .from('performances')
        .insert(played.map((player_id) => ({ fixture_id: fx.id, player_id })));

      const admin = await signUp('training-admin@example.com', 'Training Admin');
      await service.from('profiles').update({ is_admin: true }).eq('id', admin.id);
      const rows = [
        // m1 at all six sessions (two a day): capped at 5 (0048).
        ...['2024-02-06', '2024-02-07', '2024-02-08'].flatMap((d) =>
          [1, 2].map((session) => ({ player_id: m1, trained_on: d, session })),
        ),
        { player_id: m2, trained_on: '2024-02-06' },
        { player_id: m3, trained_on: '2024-02-08' },
        { player_id: m5, trained_on: '2024-02-07' },
      ];
      const days = ['2024-02-06', '2024-02-07', '2024-02-08'];
      const upload = (db: Db) =>
        db.rpc('apply_training', {
          p_days: days,
          p_rows: rows,
          p_aliases: [{ alias: 'trainernickname', player_id: m2 }],
        });
      expect((await upload(fan.db)).error).not.toBeNull();
      expect((await upload(admin.db)).data).toBe(9);
      expect(
        (
          await admin.db
            .from('player_aliases')
            .select('player_id')
            .eq('alias', 'trainernickname')
            .single()
        ).data,
      ).toEqual({ player_id: m2 });

      const squad = (await fan.db.rpc('squad_for', { p_user: fan.id, p_gameweek: gw })).data!;
      const row = (id: number) => squad.find((r) => r.player_id === id)!;
      const match = async (id: number) =>
        (
          await service
            .from('player_gameweek_points')
            .select('points')
            .eq('player_id', id)
            .eq('gameweek_id', gw)
            .single()
        ).data!.points ?? 0;
      // Captain didn't play: subbed off for m5, keeps 5 training (capped, single).
      expect(row(m1)).toMatchObject({ counts: false, sub: 'off', training: 5, doubled: false });
      // The vice takes the armband: match points and training, doubled.
      expect(row(m2)).toMatchObject({
        doubled: true,
        training: 1,
        points: ((await match(m2)) + 1) * 2,
      });
      // A starter who didn't play and had no sub left: just the training point.
      expect(row(m3)).toMatchObject({ counts: true, played: false, points: 1 });
      expect(row(m5)).toMatchObject({ sub: 'on', points: (await match(m5)) + 1 });

      const total =
        squad.reduce((n, r) => n + (r.counts ? r.points : 0), 0) +
        squad
          .filter((r) => !r.counts && r.bench_order === null)
          .reduce((n, r) => n + r.training, 0);
      await anon.rpc('league_table');
      const cached = (
        await service
          .from('league_cache')
          .select('points')
          .eq('user_id', fan.id)
          .eq('gameweek_id', gw)
          .single()
      ).data!;
      expect(cached.points).toBe(total);

      // The WhatsApp cards' data (0051): this team's week, and who picked whom.
      const week = (await anon.rpc('gameweek_summary', { p_gameweek: gw })).data!;
      expect(week.find((r) => r.user_id === fan.id)).toMatchObject({
        points: total,
        captain_id: m1,
        // Subs who didn't come on (0052): their points, as squad_for has them.
        bench_points: squad
          .filter((r) => r.bench_order !== null && !r.counts)
          .reduce((n, r) => n + r.points, 0),
      });
      const owned = (await anon.rpc('gameweek_ownership', { p_gameweek: gw })).data!;
      expect(owned.find((r) => r.player_id === m1)).toMatchObject({ picked: 1, captained: 1 });

      // A manager marks a missed check-in by hand (0048), for the other
      // session the same day; a player can't.
      const mark = (db: Db, on: boolean) =>
        db.rpc('set_training_session', {
          p_player: m3,
          p_day: '2024-02-08',
          p_session: 2,
          p_trained: on,
        });
      expect((await mark(fan.db, true)).error).not.toBeNull();
      expect((await mark(admin.db, true)).error).toBeNull();
      expect(
        (await fan.db.rpc('squad_for', { p_user: fan.id, p_gameweek: gw })).data!.find(
          (r) => r.player_id === m3,
        )!.training,
      ).toBe(2);
      // Uploading the week again keeps a session ticked by hand (0049).
      await upload(admin.db);
      expect(
        (await fan.db.rpc('squad_for', { p_user: fan.id, p_gameweek: gw })).data!.find(
          (r) => r.player_id === m3,
        )!.training,
      ).toBe(2);
      await mark(admin.db, false);
      expect(
        (await fan.db.rpc('squad_for', { p_user: fan.id, p_gameweek: gw })).data!.find(
          (r) => r.player_id === m3,
        )!.training,
      ).toBe(1);

      // Uploading a day again replaces only that day.
      await admin.db.rpc('apply_training', { p_days: ['2024-02-06'], p_rows: [], p_aliases: [] });
      expect(
        (await service.from('training_attendance').select('trained_on').eq('player_id', m1))
          .data!.map((r) => r.trained_on)
          .sort(),
      ).toEqual(['2024-02-07', '2024-02-07', '2024-02-08', '2024-02-08']);

      await service
        .from('league_settings')
        .update({ training_from: settingsBefore.training_from })
        .eq('id', 1);
      await service.from('profiles').update({ is_admin: false }).eq('id', admin.id);
      await service.from('picks').delete().eq('user_id', fan.id);
      await service.from('players').delete().in('id', made);
      await service.from('fixtures').delete().eq('id', fx.id);
    });
  });

  describe('Sunday uploads nudge (0045)', () => {
    it('knows when both uploads are done, and only the server can ask', async () => {
      const admin = await signUp('nudge-admin@example.com', 'Nudge Admin');
      await service.from('profiles').update({ is_admin: true }).eq('id', admin.id);
      await admin.db.rpc('apply_training', { p_days: [], p_rows: [], p_aliases: [] });
      await admin.db.rpc('apply_pitchero_availability', { p_flags: [] });
      expect((await service.rpc('manager_uploads_missing')).data).toEqual([
        { training: false, availability: false },
      ]);
      expect((await admin.db.rpc('manager_uploads_missing')).error).not.toBeNull();
      expect((await admin.db.rpc('manager_phones')).error).not.toBeNull();
      await service.from('profiles').update({ is_admin: false }).eq('id', admin.id);
    });
  });

  describe('merging two players keeps training and flags (0047)', () => {
    it('moves check-ins, the flag and linked names to the kept player', async () => {
      const side = (await service.from('sides').select('id').order('sort_order').limit(1).single())
        .data!.id;
      const [keep, dup] = (
        await service
          .from('players')
          .insert([
            { name: 'Natasha Mergetest', position: 'DEF', side_id: side, price: 50 },
            { name: 'Tasha Mergetest', position: 'DEF', side_id: side, price: 50 },
          ])
          .select('id')
          .order('id')
      ).data!.map((p) => p.id) as [number, number];
      await service.from('training_attendance').insert([
        { player_id: dup, trained_on: '2024-03-05', session: 1 },
        { player_id: dup, trained_on: '2024-03-07', session: 2 },
        { player_id: keep, trained_on: '2024-03-07', session: 1 },
      ]);
      await service.from('player_status').insert({
        player_id: dup,
        status: 'out',
        note: 'Holiday',
        set_at: new Date().toISOString(),
      });
      await service.from('player_aliases').insert({ alias: 'tashmergetest', player_id: dup });
      const admin = await signUp('merge-admin@example.com', 'Merge Admin');
      await service.from('profiles').update({ is_admin: true }).eq('id', admin.id);
      expect((await admin.db.rpc('merge_players', { p_from: dup, p_into: keep })).error).toBeNull();

      const days = (
        await service.from('training_attendance').select('trained_on').eq('player_id', keep)
      ).data!;
      expect(days.map((d) => d.trained_on).sort()).toEqual([
        '2024-03-05',
        '2024-03-07',
        '2024-03-07',
      ]);
      expect(
        (await service.from('player_status').select('note').eq('player_id', keep).single()).data,
      ).toEqual({
        note: 'Holiday',
      });
      const aliases = (await service.from('player_aliases').select('alias').eq('player_id', keep))
        .data!;
      expect(aliases.map((a) => a.alias).sort()).toEqual(['tashamergetest', 'tashmergetest']);
      expect((await service.from('players').select('id').eq('id', dup)).data).toEqual([]);

      await service.from('profiles').update({ is_admin: false }).eq('id', admin.id);
      await service.from('players').delete().eq('id', keep);
    });
  });

  describe('last used (0039)', () => {
    it('records when someone uses the app, shown only to the super user', async () => {
      const fan = await signUp('seen-fan@example.com', 'Seen Fan');
      const admin = await signUp('seen-admin@example.com', 'Seen Admin');
      await service.from('profiles').update({ is_admin: true }).eq('id', admin.id);
      expect((await fan.db.rpc('touch_last_seen')).error).toBeNull();
      const { data: row } = await service
        .from('user_last_seen')
        .select('seen_at')
        .eq('user_id', fan.id)
        .single();
      expect(row?.seen_at).toBeTruthy();
      // Within 10 minutes a second visit doesn't write.
      await fan.db.rpc('touch_last_seen');
      const { data: again } = await service
        .from('user_last_seen')
        .select('seen_at')
        .eq('user_id', fan.id)
        .single();
      expect(again?.seen_at).toBe(row?.seen_at);
      // A player and a manager see nobody's; the table itself is closed.
      expect((await fan.db.rpc('last_seen_all')).data).toEqual([]);
      expect((await admin.db.rpc('last_seen_all')).data).toEqual([]);
      expect((await fan.db.from('user_last_seen').select('*')).data ?? []).toEqual([]);
      // The super user sees everyone's.
      await service.from('profiles').update({ is_super: true }).eq('id', admin.id);
      const { data } = await admin.db.rpc('last_seen_all');
      expect(data?.some((r) => r.user_id === fan.id)).toBe(true);
      await service
        .from('profiles')
        .update({ is_super: false, is_admin: false })
        .eq('id', admin.id);
    });
  });

  describe('price preview (0038)', () => {
    it('shows managers what Monday would do, and nobody else', async () => {
      const boss = await signUp('prices-admin@example.com', 'Prices Admin');
      await service.from('profiles').update({ is_admin: true }).eq('id', boss.id);
      const fan = await signUp('prices-fan@example.com', 'Prices Fan');
      expect((await fan.db.rpc('price_preview')).error).not.toBeNull();
      const { data, error } = await boss.db.rpc('price_preview');
      expect(error).toBeNull();
      for (const r of data ?? []) {
        const diff = r.points - Number(r.average);
        const step =
          diff >= 4 ? 3 : diff >= 2 ? 2 : diff >= 0.5 ? 1 : diff <= -3 ? -2 : diff <= -1 ? -1 : 0;
        expect(r.new_price).toBe(Math.min(130, Math.max(35, r.old_price + step)));
      }
      await service.from('profiles').update({ is_admin: false }).eq('id', boss.id);
    });
  });

  describe('linking hand-added players to England Hockey (0036)', () => {
    it('names_close (0041) agrees with the app, and keeps Tom and Tim Smith apart', async () => {
      const pairs: [string, string][] = [
        ['Denis Keegan', 'Dennis Keegan'],
        ['Hannah Garrod', 'Hanna Garrod'],
        ['Tom Smith', 'Tim Smith'],
        ['Dan Smith', 'Dani Smith'],
        ['Zach Goode', 'Zack Goode'],
        ['Jonathan Smith', 'Jonathan Smyth'],
        ['Johnson-Last', 'Johnson Last'],
        ['Sophie Leigh-Pearson', 'Sophie Leigh Pearson'],
        ['Matt Souter', 'Matthew Souter'],
        ['', 'Denis Keegan'],
      ];
      for (const [a, b] of pairs) {
        const { data } = await service.rpc('names_close', { p_a: a, p_b: b });
        expect([a, b, data]).toEqual([a, b, namesClose(a, b)]);
      }
      expect((await service.rpc('names_close', { p_a: 'Tom Smith', p_b: 'Tim Smith' })).data).toBe(
        false,
      );
    });

    it('links one letter out, but not when two hand-added players are that close', async () => {
      const sides = (await service.from('sides').select('id').order('sort_order')).data!;
      const m4 = sides[3]!.id;
      const f = await fixture(m4, '2025-11-01T14:00:00+00:00', 'Link Opp');
      await service.from('fixtures').update({ goals_for: 1, goals_against: 0 }).eq('id', f.id);
      const hand = (
        await service
          .from('players')
          .insert({ name: 'Denis Keeganson', position: 'DEF', side_id: m4, price: 50 })
          .select('id')
          .single()
      ).data!;
      const lineup = (member_id: string, name: string) => ({
        member_id,
        name,
        withheld: false,
        shirt: null,
        is_gk: false,
        goals: 0,
        green_cards: 0,
        yellow_cards: 0,
        red_cards: 0,
      });
      await service.rpc('import_lineup', {
        p_fixture_id: f.id,
        p_players: [lineup('eh-link-1', 'Dennis Keeganson')],
        p_withheld: 0,
      });
      const linked = (
        await service.from('players').select('eh_member_id').eq('id', hand.id).single()
      ).data!;
      expect(linked.eh_member_id).toBe('eh-link-1');

      // Two hand-added players both one letter out: no guess, a new player.
      await service.from('players').insert([
        { name: 'Sam Pemberton', position: 'MID', side_id: m4, price: 50 },
        { name: 'Sam Pemburton', position: 'MID', side_id: m4, price: 50 },
      ]);
      await service.rpc('import_lineup', {
        p_fixture_id: f.id,
        p_players: [lineup('eh-link-1', 'Dennis Keeganson'), lineup('eh-link-2', 'Sam Pembarton')],
        p_withheld: 0,
      });
      const made = (await service.from('players').select('name').eq('eh_member_id', 'eh-link-2'))
        .data!;
      expect(made).toEqual([{ name: 'Sam Pembarton' }]);
    });
  });

  describe('review fixes (0035)', () => {
    it('keeps a walkover player of the match when England Hockey corrects the walkover', async () => {
      const sides = (await service.from('sides').select('id').order('sort_order')).data!;
      const m4 = sides[3]!.id;
      const row = (walkover: string) => ({
        eh_fixture_id: 'wo-flip-1',
        kickoff: '2025-09-20T14:30:00',
        opponent: 'Flip Opp',
        is_home: true,
        goals_for: 5,
        goals_against: 0,
        eh_team_id: null,
        walkover,
      });
      await service.rpc('import_fixtures', {
        p_side_id: m4,
        p_competition: 'League',
        p_rows: [row('for')],
      });
      const f = (
        await service.from('fixtures').select('id').eq('eh_fixture_id', 'wo-flip-1').single()
      ).data!;
      const p = (
        await service
          .from('players')
          .insert({ name: 'Flip Star', position: 'MID', side_id: m4, price: 40 })
          .select('id')
          .single()
      ).data!;
      await service
        .from('performances')
        .insert({ player_id: p.id, fixture_id: f.id, player_of_match: true });
      await service.rpc('import_fixtures', {
        p_side_id: m4,
        p_competition: 'League',
        p_rows: [row('against')],
      });
      const { count } = await service
        .from('performances')
        .select('*', { count: 'exact', head: true })
        .eq('fixture_id', f.id);
      expect(count).toBe(1);
    });

    it('moves a phone to whoever turns reminders on last', async () => {
      const a = await signUp('phone-a@example.com', 'Phone A');
      const b = await signUp('phone-b@example.com', 'Phone B');
      const args = { p_endpoint: 'https://push.example/shared-phone', p_p256dh: 'k', p_auth: 'a' };
      expect((await a.db.rpc('save_push_subscription', args)).error).toBeNull();
      expect((await b.db.rpc('save_push_subscription', args)).error).toBeNull();
      const rows = (
        await service.from('push_subscriptions').select('user_id').eq('endpoint', args.p_endpoint)
      ).data!;
      expect(rows).toEqual([{ user_id: b.id }]);
      expect((await anon.rpc('save_push_subscription', args)).error).not.toBeNull();
    });

    it('lets only the super user switch fixture difficulty', async () => {
      const boss = await signUp('fdr-admin@example.com', 'FDR Admin');
      await service.from('profiles').update({ is_admin: true, is_super: false }).eq('id', boss.id);
      const tried = await boss.db.from('league_settings').update({ fdr_live: true }).eq('id', 1);
      expect(tried.error?.message).toMatch(/super user/);
      await service.from('profiles').update({ is_super: true }).eq('id', boss.id);
      expect(
        (await boss.db.from('league_settings').update({ fdr_live: true }).eq('id', 1)).error,
      ).toBeNull();
      await service.from('league_settings').update({ fdr_live: false }).eq('id', 1);
      await service.from('profiles').update({ is_super: false, is_admin: false }).eq('id', boss.id);
    });

    it('freezes the Cup draw once it has started', async () => {
      const gws = (await service.from('gameweeks').select('id, deadline').order('start_date'))
        .data!;
      const n = gws.reduce((last, g, i) => (new Date(g.deadline) <= new Date() ? i + 1 : last), 0);
      await service.from('league_settings').update({ cup_start: n }).eq('id', 1);
      const first = (await anon.rpc('cup_draw')).data ?? [];
      const second = (await anon.rpc('cup_draw')).data ?? [];
      expect(second).toEqual(first);
      if (first.length) {
        // A later team name change doesn't rewrite the frozen draw.
        await service
          .from('profiles')
          .update({ team_name: 'Renamed After Draw' })
          .eq('id', first[0]!.user_id!);
        const third = (await anon.rpc('cup_draw')).data ?? [];
        expect(third.map((r) => r.user_id)).toEqual(first.map((r) => r.user_id));
      }
      await service.from('league_settings').update({ cup_start: 9 }).eq('id', 1);
    });
  });

  describe('players follow the side they play for', () => {
    it('moves a player whose last 3 games were all for another side, unless locked', async () => {
      const sides = (await service.from('sides').select('id').order('sort_order')).data!;
      const [m3, m4] = [sides[2]!.id, sides[3]!.id];
      const add = async (name: string, side_id: number, side_locked = false) =>
        (
          await service
            .from('players')
            .insert({ name, position: 'MID', side_id, price: 50, side_locked })
            .select('id')
            .single()
        ).data!.id;
      const played = async (player_id: number, side_id: number, kickoff: string) => {
        const f = await fixture(side_id, kickoff, `Sides Opp ${kickoff}`);
        await service.from('fixtures').update({ goals_for: 1, goals_against: 0 }).eq('id', f.id);
        await service.from('performances').insert({ player_id, fixture_id: f.id });
      };
      const moved = await add('Sides Mover', m3);
      const locked = await add('Sides Locked', m3, true);
      const cover = await add('Sides Cover', m3);
      for (const id of [moved, locked]) {
        await played(id, m3, '2025-09-13T13:00:00+00:00');
        await played(id, m4, '2025-09-20T13:00:00+00:00');
        await played(id, m4, '2025-09-27T13:00:00+00:00');
        await played(id, m4, '2025-10-04T13:00:00+00:00');
      }
      // Two of the last three for M3, one covering M4 (the most recent): stays.
      await played(cover, m3, '2025-09-20T13:00:00+00:00');
      await played(cover, m3, '2025-09-27T13:00:00+00:00');
      await played(cover, m4, '2025-10-04T13:00:00+00:00');
      // Two for M4 out of the last three isn't enough: all three must be (0032).
      const twoOfThree = await add('Sides Two Of Three', m3);
      await played(twoOfThree, m3, '2025-09-20T13:00:00+00:00');
      await played(twoOfThree, m4, '2025-09-27T13:00:00+00:00');
      await played(twoOfThree, m4, '2025-10-04T13:00:00+00:00');

      expect(((await service.rpc('refresh_player_sides')).data as number) >= 1).toBe(true);
      const sideOf = async (id: number) =>
        (await service.from('players').select('side_id').eq('id', id).single()).data!.side_id;
      expect(await sideOf(moved)).toBe(m4);
      expect(await sideOf(locked)).toBe(m3);
      expect(await sideOf(cover)).toBe(m3);
      expect(await sideOf(twoOfThree)).toBe(m3);
      // Players can't run it.
      expect((await anon.rpc('refresh_player_sides')).error).not.toBeNull();
    });
  });

  describe('fixture difficulty', () => {
    it('only answers the super user until it is switched on', async () => {
      const boss = await signUp('fdr-super@example.com', 'FDR Super');
      const alice = await signUp('fdr-player@example.com', 'FDR Player');
      const { data: fx } = await service.from('fixtures').select('id, side_id, opponent').limit(1);
      const f = fx![0]!;
      const { error: importError } = await service.rpc('import_league_table', {
        p_side_id: f.side_id,
        p_rows: [
          { team_name: 'Someone Else 1', is_us: false, position: 1, played: 3, points: 9 },
          { team_name: f.opponent, is_us: false, position: 2, played: 3, points: 6 },
          { team_name: 'Felixstowe 1', is_us: true, position: 3, played: 3, points: 3 },
        ],
      });
      expect(importError).toBeNull();
      // Players can't write tables themselves.
      const { error: denied } = await alice.db.rpc('import_league_table', {
        p_side_id: f.side_id,
        p_rows: [],
      });
      expect(denied).not.toBeNull();

      await service.from('league_settings').update({ fdr_live: false }).eq('id', 1);
      await service.from('profiles').update({ is_super: true }).eq('id', boss.id);
      const mine = (await boss.db.rpc('fixture_difficulty')).data ?? [];
      await service.from('profiles').update({ is_super: false }).eq('id', boss.id);
      expect(mine.find((r) => r.fixture_id === f.id)).toEqual({
        fixture_id: f.id,
        place: 2,
        our_place: 3,
        teams: 3,
      });
      expect((await alice.db.rpc('fixture_difficulty')).data).toEqual([]);
      expect((await anon.rpc('fixture_difficulty')).data).toEqual([]);

      await service.from('league_settings').update({ fdr_live: true }).eq('id', 1);
      const live = (await alice.db.rpc('fixture_difficulty')).data ?? [];
      expect(live.some((r) => r.fixture_id === f.id)).toBe(true);
      await service.from('league_settings').update({ fdr_live: false }).eq('id', 1);
    });

    it('keeps the last good table when the feed comes back empty', async () => {
      const { data: fx } = await service.from('fixtures').select('side_id').limit(1);
      const sideId = fx![0]!.side_id;
      expect(
        (await service.rpc('import_league_table', { p_side_id: sideId, p_rows: [] })).data,
      ).toBe(0);
      const { count } = await service
        .from('league_tables')
        .select('*', { count: 'exact', head: true })
        .eq('side_id', sideId);
      expect(count).toBe(3);
    });
  });
});
