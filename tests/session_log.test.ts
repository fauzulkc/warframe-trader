import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEeLogSession, activitySince, describeActivity, completedMissions } from '../shared/session_log';
import { parseEeLogTrades } from '../shared/trades';

const START = '2026-11-25T18:06:05.000Z';

/** Shapes copied from a real EE.log; player names are invented. */
function missionInfo(extra: Record<string, unknown> = {}): string {
  return JSON.stringify(
    {
      missionType: 'MT_DEFENSE',
      faction: 'FC_GRINEER',
      difficulty: 1,
      location: 'SolNode195',
      maxEnemyLevel: 30,
      nightmare: false,
      voidStorm: false,
      sortieId: '',
      jobId: '',
      activeMissionId: '',
      ...extra
    },
    null,
    4
  );
}

function log(lines: string[], eol = '\r\n'): string {
  return [
    '0.213 Sys [Diag]: Current time: Thu Nov 26 00:06:05 2026 [UTC: Wed Nov 25 18:06:05 2026]',
    ...lines
  ].join(eol);
}

function run(t: number, node: string, extra: Record<string, unknown> = {}): string[] {
  return [
    `${t}.000 Sys [Info]: Client loaded {"difficulty":1,"name":"${node}"} with MissionInfo:`,
    ...missionInfo(extra).split('\n')
  ];
}

// --- the line-ending bug that made the log unreadable -----------------------

test('a log written with CRLF parses: Warframe never writes bare newlines', () => {
  const text = log([...run(600, 'SolNode195'), '700.000 Script [Info]: EndOfMatch.lua: Mission Succeeded']);
  assert.ok(text.includes('\r\n'), 'fixture must use CRLF or it tests nothing');
  const session = parseEeLogSession(text, START, 'k');
  assert.equal(session.runs.length, 1);
  assert.equal(session.runs[0].outcome, 'success');
});

test('trade import also survives CRLF', () => {
  const text = [
    '0.213 Sys [Diag]: Current time: Thu Nov 26 00:06:05 2026 [UTC: Wed Nov 25 18:06:05 2026]',
    '100.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Are you sure you want to accept this trade?',
    'You are offering the following:',
    'Hydroid Prime Systems Blueprint',
    'and will receive from Tenno99 the following:',
    '45 platinum, title=Confirm)',
    '105.000 Script [Info]: Dialog.lua: Dialog::CreateOk(description=The trade was successful!, title=Trade)'
  ].join('\r\n');
  const trades = parseEeLogTrades(text, START, 'k');
  assert.equal(trades.length, 1);
  assert.equal(trades[0].kind, 'SELL');
  assert.equal(trades[0].plat, 45);
});

// --- reading the mission history --------------------------------------------

test('a finished mission keeps its name, type, outcome and squad', () => {
  const text = log([
    ...run(600, 'SolNode195'),
    '610.000 Script [Info]: MissionIntro.lua: MissionName: HYDRON',
    // The squad lines come *after* the outcome line, and still belong to the run.
    '900.000 Script [Info]: EndOfMatch.lua: Mission Succeeded',
    '900.100 Script [Info]: EndOfMatch.lua: ridkc - IsInTrigger=true',
    '900.100 Script [Info]: EndOfMatch.lua: SomeoneElse - IsInTrigger=true'
  ]);
  const [m] = parseEeLogSession(text, START, 'k').runs;
  assert.equal(m.node, 'SolNode195');
  assert.equal(m.displayName, 'HYDRON');
  assert.equal(m.missionType, 'MT_DEFENSE');
  assert.equal(m.outcome, 'success');
  assert.equal(m.durationSec, 300);
  assert.deepEqual(m.squad, ['ridkc', 'SomeoneElse']);
});

test('relays are loaded like missions but are not counted as any', () => {
  const text = log(run(100, 'EarthHUB_HUB', { missionType: 'MT_UNDEFINED', difficulty: 0.5 }));
  const session = parseEeLogSession(text, START, 'k');
  assert.equal(session.runs.length, 1);
  assert.ok(session.runs[0].isHub);
  assert.equal(completedMissions(session).length, 0);
});

test('a failed mission and an abandoned one are told apart', () => {
  const text = log([
    ...run(100, 'SolNode1'),
    '200.000 Script [Info]: EndOfMatch.lua: Mission Failed',
    // Loading somewhere else without an end-of-mission line = left early.
    ...run(300, 'SolNode2'),
    ...run(500, 'SolNode3')
  ]);
  const runs = parseEeLogSession(text, START, 'k').runs;
  assert.deepEqual(runs.map(r => r.outcome), ['failure', 'unfinished', 'unfinished']);
  assert.equal(runs[2].endedAt, undefined, 'the last run is still in progress, not abandoned');
});

test('fissures and Steel Path are read off the mission info', () => {
  const text = log([
    ...run(100, 'SolNode1', { activeMissionId: '66f0c0ffee', difficulty: 2 }),
    '200.000 Script [Info]: EndOfMatch.lua: Mission Succeeded'
  ]);
  const [m] = parseEeLogSession(text, START, 'k').runs;
  assert.ok(m.fissure);
  assert.ok(m.steelPath);
});

test('a half-written mission info block does not lose the run', () => {
  const text = log([
    '100.000 Sys [Info]: Client loaded {"difficulty":1,"name":"SolNode195"} with MissionInfo:',
    '{',
    '    "missionType" : "MT_DEF'
  ]);
  const [m] = parseEeLogSession(text, START, 'k').runs;
  assert.equal(m.node, 'SolNode195');
  assert.equal(m.missionType, undefined);
  assert.equal(m.outcome, 'unfinished');
});

// --- how stale is the snapshot ----------------------------------------------

test('nothing since the snapshot means no warning at all', () => {
  const text = log([...run(100, 'SolNode1'), '200.000 Script [Info]: EndOfMatch.lua: Mission Succeeded']);
  const session = parseEeLogSession(text, START, 'k');
  // Snapshot written after the run ended.
  assert.equal(activitySince(session, '2026-11-25T19:00:00.000Z'), null);
});

test('runs after the snapshot are counted, and a live one counts even if it started before', () => {
  const text = log([
    ...run(100, 'SolNode1', { activeMissionId: 'fissure' }),
    '200.000 Script [Info]: EndOfMatch.lua: Mission Succeeded',
    ...run(300, 'SolNode2') // still going
  ]);
  const session = parseEeLogSession(text, START, 'k');

  const after = activitySince(session, '2026-11-25T18:06:30.000Z');
  assert.ok(after);
  assert.equal(after!.missions, 1, 'only the finished run counts as a mission');
  assert.equal(after!.fissures, 1);
  assert.ok(after!.inMission);

  // A snapshot taken after both started: the run underway still matters.
  const during = activitySince(session, '2026-11-25T18:12:00.000Z');
  assert.ok(during, 'a mission in progress is exactly when the numbers are wrong');
  assert.equal(during!.missions, 0);
  assert.ok(during!.inMission);
  assert.match(describeActivity(during!), /in progress right now/);
});

test('the summary line counts missions, fissures and Steel Path separately', () => {
  const text = log([
    ...run(100, 'SolNode1', { activeMissionId: 'f', difficulty: 2 }),
    '200.000 Script [Info]: EndOfMatch.lua: Mission Succeeded',
    ...run(300, 'SolNode2'),
    '400.000 Script [Info]: EndOfMatch.lua: Mission Succeeded'
  ]);
  const a = activitySince(parseEeLogSession(text, START, 'k'), START);
  assert.ok(a);
  assert.equal(a!.missions, 2);
  assert.equal(a!.fissures, 1);
  assert.equal(a!.steelPath, 1);
  assert.equal(a!.inMission, false);
  assert.match(describeActivity(a!), /2 missions, 1 of them fissure, 1 on Steel Path since this snapshot\./);
});

test('run ids are stable across re-parses but differ between game sessions', () => {
  const text = log(run(100, 'SolNode1'));
  const a = parseEeLogSession(text, START, 'session-a').runs[0].id;
  const b = parseEeLogSession(text, START, 'session-a').runs[0].id;
  const c = parseEeLogSession(text, START, 'session-b').runs[0].id;
  assert.equal(a, b);
  assert.notEqual(a, c);
});
