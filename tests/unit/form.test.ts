import {
  fixtureLabel,
  formByPlayer,
  opponentName,
  shortOpponent,
  sideForm,
  sideFormWalkovers,
} from '@/lib/form';

describe('fixtures for picking', () => {
  it('shortens opponent names', () => {
    expect(shortOpponent('Spalding 1')).toBe('Spalding 1');
    expect(shortOpponent('City Of Peterborough 2')).toBe('Peterborough 2');
    expect(shortOpponent('Ipswich & East Suffolk 2')).toBe('IES 2');
    expect(shortOpponent('Bury St Edmunds Hockey Club 3')).toBe('Bury 3');
    expect(shortOpponent('Ipswich-East Suffolk 4 Development')).toBe('IES 4 Dev');
    expect(shortOpponent('University of East Anglia Mens 2')).toBe('UEA 2');
    expect(shortOpponent('Bury St Edmunds 6 Development')).toBe('Bury 6 Dev');
  });

  it('uses the names the club uses: IES and UEA, everything else in full', () => {
    expect(opponentName('Ipswich-East Suffolk 2')).toBe('IES 2');
    expect(opponentName('Ipswich & East Suffolk 3')).toBe('IES 3');
    expect(opponentName('University of East Anglia Mens 3')).toBe('UEA 3');
    expect(opponentName('Lowestoft Railway 1')).toBe('Lowestoft Railway 1');
    expect(opponentName('Ipswich Cranes 1')).toBe('Ipswich Cranes 1');
  });

  it('says who a side plays, or that it has no game', () => {
    const fixtures = [
      { side_id: 1, gameweek_id: 5, opponent: 'Spalding 1', is_home: true },
      { side_id: 2, gameweek_id: 5, opponent: 'Kettering 1', is_home: false },
      { side_id: 2, gameweek_id: 5, opponent: 'Ely 2', is_home: true },
    ];
    expect(fixtureLabel(fixtures, 1, 5)).toBe('Spalding 1 (H)');
    expect(fixtureLabel(fixtures, 2, 5)).toBe('2 games');
    expect(fixtureLabel(fixtures, 3, 5)).toBe('No game');
  });
});

describe('form', () => {
  it('averages the last 3 gameweeks played, skipping weeks out', () => {
    const rows = [
      { player_id: 1, gameweek_id: 1, points: 10 },
      { player_id: 1, gameweek_id: 2, points: 2 },
      { player_id: 1, gameweek_id: 4, points: 3 },
      { player_id: 1, gameweek_id: 5, points: 5 },
      { player_id: 2, gameweek_id: 5, points: 7 },
      { player_id: 2, gameweek_id: 9, points: 50 }, // not a finished gameweek
    ];
    const form = formByPlayer(rows, [1, 2, 3, 4, 5]);
    expect(form.get(1)).toBe(3.3);
    expect(form.get(2)).toBe(7);
  });
});

describe('side form', () => {
  it('gives the last results, oldest first, ignoring games not yet played', () => {
    const f = (kickoff: string, gf: number | null, ga: number | null, side_id = 1) => ({
      side_id,
      kickoff,
      goals_for: gf,
      goals_against: ga,
    });
    const fixtures = [
      f('2026-09-19', 2, 1),
      f('2026-09-12', 0, 3),
      f('2026-09-26', 1, 1),
      f('2026-10-03', 4, 0),
      f('2026-10-10', null, null),
      f('2026-10-03', 0, 5, 2),
    ];
    expect(sideForm(fixtures, 1)).toEqual(['L', 'W', 'D', 'W']);
    expect(sideForm(fixtures, 1, 2)).toEqual(['D', 'W']);
    expect(sideForm(fixtures, 3)).toEqual([]);
  });
});

describe('sideFormWalkovers', () => {
  it('marks which of the last results were walkovers', () => {
    const f = (kickoff: string, gf: number, ga: number, walkover: string | null = null) => ({
      side_id: 4,
      kickoff,
      goals_for: gf,
      goals_against: ga,
      walkover,
    });
    const list = [f('2026-09-12', 0, 5, 'against'), f('2026-09-19', 1, 0), f('2026-09-26', 3, 2)];
    expect(sideForm(list, 4)).toEqual(['L', 'W', 'W']);
    expect(sideFormWalkovers(list, 4)).toEqual([true, false, false]);
  });
});

describe('a bye in the form', () => {
  it('never counts, even marked 0-0', () => {
    const f = (kickoff: string, opponent: string, goals_for: number, goals_against: number) => ({
      side_id: 2,
      kickoff,
      opponent,
      goals_for,
      goals_against,
    });
    const fixtures = [
      f('2026-11-07T12:00:00Z', 'Ipswich 2', 3, 1),
      f('2026-11-14T12:00:00Z', 'Bye', 0, 0),
      f('2026-11-21T12:00:00Z', 'March Town 1', 1, 2),
    ];
    expect(sideForm(fixtures, 2)).toEqual(['W', 'L']);
    expect(sideFormWalkovers(fixtures, 2)).toEqual([false, false]);
  });
});

describe('a bye as a fixture', () => {
  it('has no result, and is done once its day comes', async () => {
    const { byeDone, resultOf } = await import('@/lib/form');
    expect(resultOf({ goals_for: 0, goals_against: 0, opponent: 'Bye' })).toBeNull();
    expect(resultOf({ goals_for: 0, goals_against: 0, opponent: 'Ipswich 2' })).toBe('D');
    const bye = { opponent: 'Bye', kickoff: '2026-11-21T12:00:00Z' };
    expect(byeDone(bye, new Date('2026-11-20T12:00:00Z'))).toBe(false);
    expect(byeDone(bye, new Date('2026-11-22T12:00:00Z'))).toBe(true);
  });
});
