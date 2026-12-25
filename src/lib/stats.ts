/**
 * Player statistics, derived only from what is recorded: line-ups (start snapshot at kick-off),
 * substitutions, red cards, goals, cards, in-match penalties and shoot-out kicks.
 * Match stats (regulation + extra time) and shoot-out stats are kept separate.
 */
import type { Player, Team } from "./types";
import { elapsedSec, isGoalkeeper, type Match, type MatchEvent, type ShootoutKick } from "./tournament";

export interface PlayerStat {
  player: Player;
  team: Team | undefined;
  apps: number;
  starts: number;
  minutes: number;
  goals: number;
  assists: number;
  ga: number;
  /** Goals per appearance (0 when no appearances). */
  gpm: number;
  penScored: number;
  penTaken: number;
  penConceded: number;
  penSaved: number;
  cleanSheets: number;
  yellows: number;
  reds: number;
  ownGoals: number;
  /** Man of the match awards. */
  motm: number;
  /** Shoot-outs only (never mixed into the numbers above). */
  soTaken: number;
  soScored: number;
  soSaved: number;
  soFaced: number;
}

type Side = "home" | "away";

function sideEvents(m: Match, events: MatchEvent[], side: Side) {
  const teamId = side === "home" ? m.home_team_id : m.away_team_id;
  return events.filter((e) => e.team_id === teamId);
}

/** Starting line-up: the kick-off snapshot, or rebuilt by undoing subs and red cards from the current line-up. */
export function startingLineup(m: Match, events: MatchEvent[], side: Side): string[] {
  const snap = side === "home" ? m.home_start : m.away_start;
  if (snap && snap.length) return snap;
  const lineup = new Set(side === "home" ? m.home_lineup : m.away_lineup);
  const mine = sideEvents(m, events, side)
    .filter((e) => e.type === "SUB" || e.type === "RED")
    .sort((a, b) => (b.second ?? 0) - (a.second ?? 0) || b.id - a.id);
  for (const e of mine) {
    if (e.type === "SUB") {
      if (e.player_id) lineup.delete(e.player_id);
      if (e.related_player_id) lineup.add(e.related_player_id);
    } else if (e.player_id) lineup.add(e.player_id);
  }
  return [...lineup];
}

/** Seconds on the pitch per player for one side of one match, plus every keeper who kept goal. */
export function sideMinutes(
  m: Match,
  events: MatchEvent[],
  side: Side,
  playerById: Map<string, Player>,
  now: number,
): { secs: Map<string, number>; starters: string[]; keepers: Set<string> } {
  const starters = startingLineup(m, events, side);
  const end = m.status === "finished" ? m.clock_base_sec : elapsedSec(m, now);
  const onAt = new Map<string, number>(starters.map((id) => [id, 0]));
  const secs = new Map<string, number>();
  const add = (id: string, s: number) => secs.set(id, (secs.get(id) ?? 0) + Math.max(0, s));
  let keeper =
    (side === "home" ? m.home_start_keeper : m.away_start_keeper) ??
    starters.find((id) => isGoalkeeper({ position: playerById.get(id)?.position ?? "" })) ??
    null;
  const keepers = new Set<string>(keeper ? [keeper] : []);
  const mine = sideEvents(m, events, side)
    .filter((e) => e.type === "SUB" || e.type === "RED")
    .sort((a, b) => (a.second ?? 0) - (b.second ?? 0) || a.id - b.id);
  for (const e of mine) {
    const t = Math.min(e.second ?? 0, end);
    const off = e.type === "SUB" ? e.related_player_id : e.player_id;
    if (off && onAt.has(off)) {
      add(off, t - onAt.get(off)!);
      onAt.delete(off);
    }
    if (e.type === "SUB" && e.player_id) {
      onAt.set(e.player_id, t);
      if (off && off === keeper) {
        keeper = e.player_id;
        keepers.add(keeper);
      }
    }
    if (e.type === "RED" && off === keeper) keeper = null;
  }
  for (const [id, from] of onAt) add(id, end - from);
  return { secs, starters, keepers };
}

const blank = (player: Player, team: Team | undefined): PlayerStat => ({
  player,
  team,
  apps: 0,
  starts: 0,
  minutes: 0,
  goals: 0,
  assists: 0,
  ga: 0,
  gpm: 0,
  penScored: 0,
  penTaken: 0,
  penConceded: 0,
  penSaved: 0,
  cleanSheets: 0,
  yellows: 0,
  reds: 0,
  ownGoals: 0,
  motm: 0,
  soTaken: 0,
  soScored: 0,
  soSaved: 0,
  soFaced: 0,
});

export function computePlayerStats(
  teams: Team[],
  players: Player[],
  matches: Match[],
  events: MatchEvent[],
  kicks: ShootoutKick[],
  now: number,
): PlayerStat[] {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const playerById = new Map(players.map((p) => [p.id, p]));
  const rows = new Map(players.map((p) => [p.id, blank(p, p.team_id ? teamById.get(p.team_id) : undefined)]));
  const row = (id: string | null | undefined) => (id ? rows.get(id) : undefined);
  const byMatch = new Map<string, MatchEvent[]>();
  for (const e of events) byMatch.set(e.match_id, [...(byMatch.get(e.match_id) ?? []), e]);

  for (const m of matches) {
    if (m.status === "scheduled" || m.status === "postponed") continue;
    const evs = byMatch.get(m.id) ?? [];
    for (const side of ["home", "away"] as const) {
      const { secs, starters, keepers } = sideMinutes(m, evs, side, playerById, now);
      for (const [id, s] of secs) {
        const r = row(id);
        if (!r) continue;
        r.apps++;
        r.minutes += s;
      }
      for (const id of starters) {
        const r = row(id);
        if (r) r.starts++;
      }
      // Clean sheet: finished match, nothing conceded in regulation/extra time (shoot-outs don't count)
      const conceded = side === "home" ? m.away_score : m.home_score;
      if (m.status === "finished" && conceded === 0) {
        for (const k of keepers) {
          const r = row(k);
          if (r) r.cleanSheets++;
        }
      }
    }
    for (const e of evs) {
      const p = row(e.player_id);
      switch (e.type) {
        case "GOAL":
          if (p) p.goals++;
          if (row(e.related_player_id)) row(e.related_player_id)!.assists++;
          break;
        case "PENALTY_GOAL":
          if (p) {
            p.goals++;
            p.penScored++;
            p.penTaken++;
          }
          if (row(e.conceded_by_id)) row(e.conceded_by_id)!.penConceded++;
          break;
        case "PENALTY_MISSED":
          if (p) p.penTaken++;
          if (row(e.conceded_by_id)) row(e.conceded_by_id)!.penConceded++;
          break;
        case "PENALTY_SAVED":
          if (p) p.penTaken++;
          if (row(e.related_player_id)) row(e.related_player_id)!.penSaved++;
          if (row(e.conceded_by_id)) row(e.conceded_by_id)!.penConceded++;
          break;
        case "OWN_GOAL":
          if (p) p.ownGoals++;
          break;
        case "YELLOW":
          if (p) p.yellows++;
          break;
        case "RED":
          if (p) p.reds++;
          break;
      }
    }
  }
  for (const m of matches) {
    const r = row(m.motm_id);
    if (r) r.motm++;
  }
  for (const k of kicks) {
    const t = row(k.taker_id);
    if (t) {
      t.soTaken++;
      if (k.result === "SCORED") t.soScored++;
    }
    const g = row(k.keeper_id);
    if (g) {
      g.soFaced++;
      if (k.result === "SAVED") g.soSaved++;
    }
  }
  return [...rows.values()].map((r) => ({
    ...r,
    minutes: Math.round(r.minutes / 60),
    ga: r.goals + r.assists,
    gpm: r.apps ? r.goals / r.apps : 0,
  }));
}

/** Position groups used by the filter, from positions like "ST/LW" or "CB/RB". */
export function positionTokens(players: Player[]): string[] {
  const order = ["GK", "CB", "LB", "RB", "LWB", "RWB", "CDM", "DM", "CM", "CAM", "LM", "RM", "LW", "RW", "CF", "ST"];
  const set = new Set<string>();
  for (const p of players) for (const t of (p.position ?? "").split(/[/,\s]+/)) if (t.trim()) set.add(t.trim().toUpperCase());
  return [...set].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
}
