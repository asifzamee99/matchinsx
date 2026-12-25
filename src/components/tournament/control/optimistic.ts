/**
 * What the screen should show the moment a button is pressed, before the server confirms it.
 * The server stays the source of truth: these overlays are dropped as soon as the save finishes.
 */
import type { Overlay } from "@/hooks/useTournamentData";
import { elapsedSec, type Match, type MatchEvent, type MatchEventType } from "@/lib/tournament";

let tempId = -1;

function tempEvent(m: Match, type: MatchEventType, fields: Partial<MatchEvent>, at: number): MatchEvent {
  const sec = m.status === "live" || m.status === "break" ? elapsedSec(m, at) : null;
  return {
    id: tempId--,
    match_id: m.id,
    type,
    team_id: null,
    period: m.period,
    minute: sec == null ? null : Math.floor(sec / 60) + 1,
    second: sec,
    player_id: null,
    player_name: null,
    related_player_id: null,
    related_player_name: null,
    conceded_by_id: null,
    conceded_by_name: null,
    note: "",
    created_at: new Date(at).toISOString(),
    ...fields,
  };
}

const side = (m: Match, teamId: string) => (teamId === m.home_team_id ? "home" : "away");

export function clockOverlay(m: Match, op: string, extra: { delta?: number; minutes?: number } = {}): Omit<Overlay, "id"> | undefined {
  const at = Date.now();
  switch (op) {
    case "pause":
      return { match: { id: m.id, fn: (x) => ({ ...x, clock_running: false, clock_started_at: null, clock_base_sec: elapsedSec(x, at) }) } };
    case "resume":
      return { match: { id: m.id, fn: (x) => ({ ...x, clock_running: true, clock_started_at: new Date(at).toISOString() }) } };
    case "adjust": {
      // absolute target, so it can't be applied twice if the realtime echo lands first
      const target = Math.max(0, elapsedSec(m, at) + (extra.delta ?? 0));
      return {
        match: {
          id: m.id,
          fn: (x) => ({ ...x, clock_base_sec: target, clock_started_at: x.clock_running ? new Date(at).toISOString() : null }),
        },
      };
    }
    case "added":
      return { match: { id: m.id, fn: (x) => ({ ...x, added_minutes: extra.minutes ?? 0 }) } };
    default:
      return undefined;
  }
}

/** Goal / own goal / card for teamId. For an own goal, teamId is the team it counts for. */
export function eventOverlay(
  m: Match,
  type: MatchEventType,
  teamId: string,
  player: { id: string; name: string } | null,
  related: { id: string; name: string } | null = null,
): Omit<Overlay, "id"> {
  const at = Date.now();
  const s = side(m, teamId);
  const goal = type === "GOAL" || type === "OWN_GOAL" || type === "PENALTY_GOAL";
  // score shown = score when pressed + 1 (never more, even if the saved goal already arrived)
  const target = (s === "home" ? m.home_score : m.away_score) + 1;
  return {
    match: {
      id: m.id,
      fn: (x) => {
        let y = x;
        if (goal) y = { ...y, [`${s}_score`]: Math.max(target, s === "home" ? y.home_score : y.away_score) };
        if (type === "RED" && player) y = { ...y, [`${s}_lineup`]: (s === "home" ? y.home_lineup : y.away_lineup).filter((p) => p !== player.id) };
        return y;
      },
    },
    events: [
      tempEvent(
        m,
        type,
        {
          team_id: teamId,
          player_id: player?.id ?? null,
          player_name: player?.name ?? null,
          related_player_id: related?.id ?? null,
          related_player_name: related?.name ?? null,
        },
        at,
      ),
    ],
  };
}

export function subsOverlay(m: Match, teamId: string, pairs: { outId: string; inId: string; outName: string; inName: string }[]): Omit<Overlay, "id"> {
  const at = Date.now();
  const s = side(m, teamId);
  return {
    match: {
      id: m.id,
      fn: (x) => {
        let lineup = s === "home" ? x.home_lineup : x.away_lineup;
        let keeper = s === "home" ? x.home_keeper : x.away_keeper;
        for (const p of pairs) {
          lineup = lineup.map((id) => (id === p.outId ? p.inId : id));
          if (keeper === p.outId) keeper = p.inId;
        }
        return { ...x, [`${s}_lineup`]: lineup, [`${s}_keeper`]: keeper };
      },
    },
    events: pairs.map((p) =>
      tempEvent(m, "SUB", { team_id: teamId, player_id: p.inId, player_name: p.inName, related_player_id: p.outId, related_player_name: p.outName }, at),
    ),
  };
}

export function motmOverlay(m: Match, playerId: string | null): Omit<Overlay, "id"> {
  return { match: { id: m.id, fn: (x) => ({ ...x, motm_id: playerId }) } };
}
