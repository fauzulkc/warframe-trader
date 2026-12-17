// What the game itself has been doing, read from Warframe's own EE.log.
//
// The AlecaFrame snapshot is only as fresh as the last time the game synced
// with DE, so it can be an hour behind what you actually own. The log is
// written continuously, which makes it the one local source that knows the
// account moved. It cannot say *what* you gained: end-of-mission rewards are
// not named in the log (only `GiveMissionRewards. success=true`), and fissure
// reward choices are drawn on screen, not logged. So this reads what the log
// genuinely holds — which missions ran, when, how they ended — and the advisor
// uses it to say how stale its own numbers are.
//
// Everything here is pure so it can be unit tested without a game installed.

export type MissionOutcome = 'success' | 'failure' | 'unfinished';

export interface MissionRun {
  /** Stable across re-parses of the same log: `${fileKey}:${startSeconds}`. */
  id: string;
  startedAt: string; // ISO
  endedAt?: string; // ISO; absent when the run never reached end-of-mission
  durationSec?: number;
  /** Internal node id, e.g. "SolNode195". */
  node: string;
  /** The name the mission intro showed, e.g. "HYDRON". Absent for hubs. */
  displayName?: string;
  /** e.g. "MT_DEFENSE". */
  missionType?: string;
  /** e.g. "FC_GRINEER". */
  faction?: string;
  outcome: MissionOutcome;
  /** Relays, dojos and other social nodes: loaded like a mission, but not one. */
  isHub: boolean;
  /** Inferred from MissionInfo.difficulty; see STEEL_PATH_DIFFICULTY. */
  steelPath: boolean;
  /** A Void Fissure: the run that consumes relics. */
  fissure: boolean;
  voidStorm: boolean;
  nightmare: boolean;
  sortie: boolean;
  /** Open-world or Zariman bounty (MissionInfo.jobId is set). */
  bounty: boolean;
  maxEnemyLevel?: number;
  /** Players at extraction, from the end-of-mission trigger lines. */
  squad: string[];
}

export interface SessionLog {
  /** When the logged game session started (the log's own UTC header). */
  startedAt: string;
  /** The latest timestamped line, i.e. how far the log has got. */
  lastEventAt: string;
  runs: MissionRun[];
}

/**
 * MissionInfo.difficulty is 1 on a normal star-chart node and 0.5 in a hub.
 * Steel Path raises it; the exact value is not documented, so anything above a
 * normal node counts. A false negative only costs a label.
 */
const STEEL_PATH_DIFFICULTY = 1.5;

const LOAD_RE = /(?:Client loaded|Host loading|Host loaded)\s+(\{.*?\})\s+with MissionInfo:/;

interface RawEntry {
  t: number;
  body: string;
}

/** Split the log into timestamped entries, folding continuation lines into the one above. */
function entriesOf(text: string): RawEntry[] {
  const entries: RawEntry[] = [];
  // The game writes CRLF, and a trailing \r would stop the `$` below matching.
  for (const raw of text.split(/\r?\n/)) {
    const m = raw.match(/^(\d+\.\d+)\s+(.*)$/);
    if (m) entries.push({ t: Number(m[1]), body: m[2] });
    else if (entries.length) entries[entries.length - 1].body += `\n${raw}`;
  }
  return entries;
}

/** The MissionInfo JSON that follows the load line, or null when it is absent or truncated. */
function missionInfoOf(body: string): Record<string, unknown> | null {
  const marker = body.indexOf('with MissionInfo:');
  if (marker === -1) return null;
  const rest = body.slice(marker);
  const open = rest.indexOf('{');
  const close = rest.lastIndexOf('}');
  if (open === -1 || close <= open) return null;
  try {
    const parsed: unknown = JSON.parse(rest.slice(open, close + 1));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    // The log is being written as we read it, so the tail can be half a line.
    return null;
  }
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/**
 * Reads the mission history out of an EE.log.
 *
 * `logStartIso` anchors the log's seconds-since-launch timestamps to a date,
 * and `fileKey` keeps run ids unique across game sessions. A run that never
 * reaches end-of-mission — because the player aborted, or because the game is
 * still in it — is reported as `unfinished` rather than dropped.
 */
export function parseEeLogSession(text: string, logStartIso: string, fileKey: string): SessionLog {
  const startMs = new Date(logStartIso).getTime();
  const at = (t: number) => new Date(startMs + t * 1000).toISOString();

  const runs: MissionRun[] = [];
  // `current` stays set after the mission ends: the squad list and other
  // details are logged *after* "Mission Succeeded", and they still belong to
  // the run that just finished. Only the next load moves it on.
  let current: MissionRun | null = null;
  let finished = false;
  let lastT = 0;

  const close = (t: number, outcome: MissionOutcome) => {
    if (!current || finished) return;
    current.outcome = outcome;
    current.endedAt = at(t);
    current.durationSec = Math.max(0, Math.round(t - (new Date(current.startedAt).getTime() - startMs) / 1000));
    finished = true;
  };

  for (const { t, body } of entriesOf(text)) {
    lastT = Math.max(lastT, t);

    const load = body.match(LOAD_RE);
    if (load) {
      // Loading anywhere else ends whatever was running, successfully or not.
      close(t, 'unfinished');
      let node = '';
      try {
        node = str((JSON.parse(load[1]) as Record<string, unknown>).name);
      } catch {
        node = '';
      }
      const info = missionInfoOf(body) ?? {};
      const difficulty = num(info.difficulty) ?? 1;
      const run: MissionRun = {
        id: `${fileKey}:${t}`,
        startedAt: at(t),
        node: node || str(info.location),
        missionType: str(info.missionType) || undefined,
        faction: str(info.faction) || undefined,
        outcome: 'unfinished',
        isHub: /_HUB\d*$/i.test(node) || str(info.missionType) === 'MT_UNDEFINED',
        steelPath: difficulty >= STEEL_PATH_DIFFICULTY,
        fissure: Boolean(str(info.activeMissionId)),
        voidStorm: info.voidStorm === true,
        nightmare: info.nightmare === true,
        sortie: Boolean(str(info.sortieId)),
        bounty: Boolean(str(info.jobId)),
        maxEnemyLevel: num(info.maxEnemyLevel),
        squad: []
      };
      runs.push(run);
      current = run;
      finished = false;
      continue;
    }

    if (!current) continue;

    const name = body.match(/MissionIntro\.lua: MissionName:\s*(.+?)\s*$/);
    if (name) {
      current.displayName = name[1];
      continue;
    }

    const member = body.match(/EndOfMatch\.lua:\s*(.+?)\s+-\s+IsInTrigger=/);
    if (member && !current.squad.includes(member[1])) {
      current.squad.push(member[1]);
      continue;
    }

    const ended = body.match(/EndOfMatch\.lua: Mission (Succeeded|Failed)/);
    if (ended) close(t, ended[1] === 'Succeeded' ? 'success' : 'failure');
  }

  return { startedAt: logStartIso, lastEventAt: at(lastT), runs };
}

/** Runs that finished, in time order — hubs and the mission still in progress excluded. */
export function completedMissions(log: SessionLog): MissionRun[] {
  return log.runs.filter(r => !r.isHub && r.outcome !== 'unfinished');
}

export interface ActivitySince {
  /** The snapshot this is measured against. */
  since: string;
  /** How far the game log has got, which is as live as local data gets. */
  logUpTo: string;
  missions: number;
  fissures: number;
  steelPath: number;
  /** Still in a mission right now, so even the log is mid-story. */
  inMission: boolean;
  /** The most recent handful, newest first, for showing rather than counting. */
  recent: MissionRun[];
}

/**
 * What the game has done since a given moment — meant to be called with the
 * AlecaFrame snapshot's own timestamp, so the advisor can say how far behind
 * its numbers are. Returns null when the log has nothing newer, which is the
 * normal case right after a sync.
 */
export function activitySince(log: SessionLog, sinceIso: string, limit = 5): ActivitySince | null {
  const sinceMs = new Date(sinceIso).getTime();
  if (Number.isNaN(sinceMs)) return null;
  const missions = log.runs.filter(r => !r.isHub);
  // The run still in progress is the last one with no end: everything earlier
  // that never ended was abandoned when the next load started.
  const live = missions.length && !missions[missions.length - 1].endedAt ? missions[missions.length - 1] : null;
  // A mission underway counts even if it began before the snapshot — that is
  // exactly the case where the numbers on screen are about to be wrong.
  const after = missions.filter(r => new Date(r.startedAt).getTime() > sinceMs || r === live);
  if (!after.length) return null;
  const inMission = Boolean(live);
  return {
    since: sinceIso,
    logUpTo: log.lastEventAt,
    missions: after.filter(r => r.outcome !== 'unfinished').length,
    fissures: after.filter(r => r.fissure).length,
    steelPath: after.filter(r => r.steelPath).length,
    inMission,
    recent: after.slice(-limit).reverse()
  };
}

/** One line for the UI: what has happened since the snapshot was written. */
export function describeActivity(a: ActivitySince): string {
  if (!a.missions) return 'a mission in progress right now, so these numbers are already behind.';
  const bits: string[] = [a.missions === 1 ? '1 mission' : `${a.missions} missions`];
  if (a.fissures) bits.push(`${a.fissures} of them fissure${a.fissures === 1 ? '' : 's'}`);
  if (a.steelPath) bits.push(`${a.steelPath} on Steel Path`);
  const tail = a.inMission ? ', with another underway' : '';
  return `${bits.join(', ')} since this snapshot${tail}.`;
}
