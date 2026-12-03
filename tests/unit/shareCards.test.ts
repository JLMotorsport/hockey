import {
  benchOfTheWeek,
  changeText,
  deadlineMessage,
  gameweekWrap,
  money,
  priceMovers,
  sidePrices,
  type TeamWeek,
} from '@/lib/shareCards';

const team = (
  team_name: string,
  points: number,
  total: number,
  rank_before: number,
  rank_after: number,
  captain_id: number | null = null,
): TeamWeek => ({
  user_id: team_name,
  team_name,
  display_name: team_name,
  side_id: null,
  points,
  total,
  rank_before,
  rank_after,
  captain_id,
});

describe('gameweek wrap', () => {
  const teams = [
    team('Green Card Army', 96, 500, 4, 2, 1),
    team('Stick It In', 88, 612, 1, 1, 2),
    team('Cade Runners', 74, 480, 20, 6, 2),
    team('Late Joiner', 60, 60, 1, 30, 3),
    team('Quiet', 10, 300, 10, 12, 1),
  ];
  it('has the top three, the climber, the leader and the average', () => {
    const w = gameweekWrap(teams);
    expect(w.top.map((t) => t.team_name)).toEqual([
      'Green Card Army',
      'Stick It In',
      'Cade Runners',
    ]);
    expect(w.climber).toMatchObject({ team: { team_name: 'Cade Runners' }, places: 14 });
    expect(w.leader?.team_name).toBe('Stick It In');
    expect(w.leaderBy).toBe(112);
    expect(w.average).toBe(66);
  });
  it('picks the team that left most on the bench', () => {
    const benched = teams.map((t, i) => ({ ...t, bench_points: [4, 11, 11, 0, 2][i] }));
    // 11 each: the higher score that week wins.
    expect(benchOfTheWeek(benched)?.team_name).toBe('Stick It In');
    expect(benchOfTheWeek(teams.map((t) => ({ ...t, bench_points: 0 })))).toBeNull();
  });
});

describe('prices', () => {
  const moves = [
    { player_id: 1, old_price: 75, new_price: 78 },
    { player_id: 2, old_price: 60, new_price: 63 },
    { player_id: 3, old_price: 80, new_price: 78 },
    { player_id: 4, old_price: 50, new_price: 50 },
  ];
  it('lists risers and fallers', () => {
    const m = priceMovers(moves);
    expect(m.risers.map((r) => r.player_id)).toEqual([1, 2]);
    expect(m.fallers.map((r) => r.player_id)).toEqual([3]);
  });
  it('lists a side with movers first', () => {
    const players = [
      { id: 4, price: 50 },
      { id: 5, price: 90 },
      { id: 3, price: 78 },
      { id: 2, price: 63 },
    ];
    expect(sidePrices(players, moves).map((r) => [r.player.id, r.change])).toEqual([
      [2, 3],
      [3, -2],
      [5, 0],
      [4, 0],
    ]);
    expect([changeText(3), changeText(-2), changeText(0), money(78)]).toEqual([
      '▲ 0.3',
      '▼ 0.2',
      'same',
      '£7.8m',
    ]);
  });
});

describe('deadline message', () => {
  it('says when, who plays, and what to sort out', () => {
    expect(
      deadlineMessage({
        gameweek: 13,
        deadline: 'Sat 12 Dec, 10:30',
        playing: ['M1', 'W1'],
        resting: ['M2'],
        out: 3,
        doubtful: 1,
        unsaved: 1,
        url: 'https://example.test/squad',
      }),
    ).toBe(
      [
        '⏰ *GW13 deadline: Sat 12 Dec, 10:30*',
        '',
        'Playing this weekend: M1, W1',
        'No game: M2 (pick them at your own risk!)',
        '',
        "3 players flagged out, 1 doubtful. 1 team still hasn't saved a team.",
        '',
        'Make your changes: https://example.test/squad',
      ].join('\n'),
    );
  });
  it('leaves out what there is nothing to say about', () => {
    const text = deadlineMessage({
      gameweek: 1,
      deadline: 'Sat 5 Sep, 10:00',
      playing: ['M1'],
      resting: [],
      out: 0,
      doubtful: 0,
      unsaved: 0,
      url: 'u',
    });
    expect(text).not.toMatch(/No game|flagged|saved/);
  });
});

describe('a side card line-up', () => {
  const pl = (id: number, position: 'GK' | 'DEF' | 'MID' | 'FWD', points: number) => ({
    id,
    name: `P${id}`,
    position,
    points,
  });
  const squad = [
    pl(1, 'GK', 2),
    pl(2, 'GK', 0),
    ...[3, 4, 5, 6, 7].map((id, i) => pl(id, 'DEF', 9 - i)),
    ...[8, 9, 10, 11, 12].map((id, i) => pl(id, 'MID', 9 - i)),
    ...[13, 14, 15].map((id, i) => pl(id, 'FWD', 9 - i)),
  ];
  const formations = ['4-4-2', '4-3-3', '3-4-3', '3-5-2', '5-3-2', '4-5-1', '5-4-1'];
  it('picks the best 11 in an allowed formation, the rest on the bench', async () => {
    const { sideLineup } = await import('@/lib/shareCards');
    const l = sideLineup(squad, formations);
    expect(l.starters).toHaveLength(11);
    expect(l.bench).toHaveLength(4);
    expect(l.starters).toContain(1);
    expect(l.bench).toContain(2);
  });
  it('keeps a manager’s choice, and only swaps that still make a formation', async () => {
    const { sideLineup, swapOn } = await import('@/lib/shareCards');
    const auto = sideLineup(squad, formations);
    const benchMid = auto.bench.find((id) => squad.find((p) => p.id === id)!.position === 'MID')!;
    const startingMid = auto.starters.find(
      (id) => squad.find((p) => p.id === id)!.position === 'MID',
    )!;
    const next = swapOn(squad, formations, auto.starters, benchMid, startingMid)!;
    expect(next).toContain(benchMid);
    expect(sideLineup(squad, formations, next).starters).toContain(benchMid);
    // The keeper off for an outfield player: no keeper, no.
    expect(swapOn(squad, formations, auto.starters, benchMid, 1)).toBeNull();
  });
});

describe('points by side', () => {
  it('adds each counted player to the side they played for', async () => {
    const { pointsBySide } = await import('@/lib/shareCards');
    const row = (
      player_id: number,
      points: number,
      counts = true,
      bench_order: number | null = null,
      training = 0,
    ) => ({
      player_id,
      points,
      counts,
      bench_order,
      training,
    });
    const weeks = [
      // Player 1 (M2) captained, 2 (M1), 3 a starter who didn't play but trained, 4 an unused sub.
      {
        gameweek: 11,
        rows: [row(1, 20), row(2, 5), row(3, 0, false, null, 2), row(4, 9, false, 1)],
      },
      // Player 2 moved up to M2 this week.
      { gameweek: 12, rows: [row(1, 4), row(2, 6)] },
    ];
    const side = (p: number, gw: number) => (p === 2 && gw === 11 ? 1 : 2);
    const out = pointsBySide(weeks, side);
    expect(out.get(2)).toEqual(
      new Map([
        [11, 22],
        [12, 10],
      ]),
    );
    expect(out.get(1)).toEqual(new Map([[11, 5]]));
  });
});
