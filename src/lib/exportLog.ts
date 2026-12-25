/**
 * "Export log": the whole tournament as an Excel workbook (results, every logged event, line-ups and minutes,
 * player stats, table, shoot-out kicks, squads) plus a raw JSON backup. Runs in the browser from data already loaded.
 */
import type { Player, Team } from "@/lib/types";
import { computePlayerStats, sideMinutes } from "@/lib/stats";
import {
  computeTable,
  eventMinuteLabel,
  matchWinner,
  periodName,
  statusLabel,
  type Match,
  type MatchEvent,
  type ShootoutKick,
} from "@/lib/tournament";

export interface ExportData {
  teams: Team[];
  players: Player[];
  matches: Match[];
  events: MatchEvent[];
  kicks: ShootoutKick[];
}

const BD = "Asia/Dhaka";
const dt = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { timeZone: BD, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "";

const EVENT_NAMES: Record<string, string> = {
  GOAL: "Goal",
  OWN_GOAL: "Own goal",
  PENALTY_GOAL: "Penalty scored",
  PENALTY_MISSED: "Penalty missed",
  PENALTY_SAVED: "Penalty saved",
  YELLOW: "Yellow card",
  RED: "Red card",
  SUB: "Substitution",
  KICKOFF: "Kick-off",
  PERIOD_START: "Period start",
  PERIOD_END: "Period end",
  FULL_TIME: "Full-time",
  PENALTIES: "Shoot-out start",
  NOTE: "Note",
};

function stamp() {
  const d = new Date(Date.now() + 6 * 3600_000).toISOString(); // Bangladesh time
  return `${d.slice(0, 10)}_${d.slice(11, 16).replace(":", "")}`;
}

export function buildRows(d: ExportData, now = Date.now()) {
  const teamById = new Map(d.teams.map((t) => [t.id, t]));
  const playerById = new Map(d.players.map((p) => [p.id, p]));
  const tName = (id: string | null | undefined) => (id ? (teamById.get(id)?.name ?? "") : "");
  const pName = (id: string | null | undefined, fallback?: string | null) => (id ? (playerById.get(id)?.name ?? fallback ?? "") : (fallback ?? ""));
  const jersey = (id: string | null | undefined) => (id ? (playerById.get(id)?.jersey_no ?? "") : "");
  const matches = [...d.matches].sort((a, b) => a.match_no - b.match_no);
  const matchById = new Map(matches.map((m) => [m.id, m]));
  const fixture = (m: Match) => `${tName(m.home_team_id) || m.home_label} v ${tName(m.away_team_id) || m.away_label}`;

  const results = matches.map((m) => {
    const w = matchWinner(m);
    return {
      "Match #": m.match_no,
      Stage: m.stage,
      Round: m.round_label ?? "",
      "Kick-off (BD time)": dt(m.kickoff_at),
      Venue: m.venue ?? "",
      Home: tName(m.home_team_id) || m.home_label,
      Away: tName(m.away_team_id) || m.away_label,
      "Home goals": m.status === "scheduled" || m.status === "postponed" ? "" : m.home_score,
      "Away goals": m.status === "scheduled" || m.status === "postponed" ? "" : m.away_score,
      "Home pens": m.home_pens ?? "",
      "Away pens": m.away_pens ?? "",
      Winner: m.status === "finished" ? (w ? tName(w) : "Draw") : "",
      Status: statusLabel(m),
      "Man of the match": pName(m.motm_id),
      "MOTM team": m.motm_id ? tName(playerById.get(m.motm_id)?.team_id) : "",
      "Played (min:sec)": m.status === "scheduled" ? "" : `${Math.floor(m.clock_base_sec / 60)}:${String(m.clock_base_sec % 60).padStart(2, "0")}`,
    };
  });

  const order = (e: MatchEvent) => [matchById.get(e.match_id)?.match_no ?? 999, e.period ?? 0, e.second ?? 0, e.id] as const;
  const events = [...d.events]
    .sort((a, b) => {
      const x = order(a), y = order(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return 0;
    })
    .map((e) => {
      const m = matchById.get(e.match_id);
      const sub = e.type === "SUB";
      const assistish = e.type === "GOAL";
      return {
        "Match #": m?.match_no ?? "",
        Fixture: m ? fixture(m) : "",
        Period: e.period ? periodName(e.period) : "",
        Minute: m ? eventMinuteLabel(m, e) : "",
        "Clock (sec)": e.second ?? "",
        Event: EVENT_NAMES[e.type] ?? e.type,
        Team: tName(e.team_id),
        Player: pName(e.player_id, e.player_name),
        "Player no.": jersey(e.player_id),
        "Off / assist / keeper": pName(e.related_player_id, e.related_player_name),
        Role: sub ? "Player off" : assistish && e.related_player_id ? "Assist" : e.type === "PENALTY_SAVED" && e.related_player_id ? "Saved by" : "",
        "Conceded by": pName(e.conceded_by_id, e.conceded_by_name),
        Note: e.note ?? "",
        "Logged at (BD time)": dt(e.created_at),
      };
    });

  const lineups: Record<string, string | number>[] = [];
  for (const m of matches) {
    if (m.status === "scheduled" || m.status === "postponed") continue;
    const evs = d.events.filter((e) => e.match_id === m.id);
    for (const side of ["home", "away"] as const) {
      const teamId = side === "home" ? m.home_team_id : m.away_team_id;
      if (!teamId) continue;
      const { secs, starters, keepers } = sideMinutes(m, evs, side, playerById, now);
      const ids = [...new Set([...starters, ...secs.keys()])];
      for (const id of ids) {
        const on = evs.find((e) => e.type === "SUB" && e.player_id === id);
        const off = evs.find((e) => (e.type === "SUB" && e.related_player_id === id) || (e.type === "RED" && e.player_id === id));
        lineups.push({
          "Match #": m.match_no,
          Fixture: fixture(m),
          Team: tName(teamId),
          Player: pName(id),
          "No.": jersey(id),
          Position: playerById.get(id)?.position ?? "",
          Started: starters.includes(id) ? "Yes" : "No",
          "Came on": on ? eventMinuteLabel(m, on) : "",
          "Went off": off ? `${eventMinuteLabel(m, off)}${off.type === "RED" ? " (red card)" : ""}` : "",
          Minutes: Math.round((secs.get(id) ?? 0) / 60),
          Goalkeeper: keepers.has(id) ? "Yes" : "",
          MOTM: m.motm_id === id ? "Yes" : "",
        });
      }
    }
  }

  const stats = computePlayerStats(d.teams, d.players, d.matches, d.events, d.kicks, now)
    .filter((s) => s.apps || s.goals || s.assists || s.yellows || s.reds || s.motm)
    .sort((a, b) => b.goals - a.goals || b.assists - a.assists || b.minutes - a.minutes || a.player.name.localeCompare(b.player.name))
    .map((s) => ({
      Player: s.player.name,
      Nickname: s.player.nickname ?? "",
      "No.": s.player.jersey_no ?? "",
      Team: s.team?.name ?? "",
      Tier: s.player.category,
      Position: s.player.position,
      Apps: s.apps,
      Starts: s.starts,
      Minutes: s.minutes,
      Goals: s.goals,
      Assists: s.assists,
      "G+A": s.ga,
      "Pens scored": s.penScored,
      "Pens taken": s.penTaken,
      "Pens conceded": s.penConceded,
      "Pens saved": s.penSaved,
      "Clean sheets": s.cleanSheets,
      "Own goals": s.ownGoals,
      Yellow: s.yellows,
      Red: s.reds,
      MOTM: s.motm,
      "Shoot-out kicks": s.soTaken,
      "Shoot-out scored": s.soScored,
      "Shoot-out saves": s.soSaved,
    }));

  const table = computeTable(d.teams, d.matches).rows.map((r, i) => ({
    Pos: i + 1,
    Team: r.team.name,
    P: r.p,
    W: r.w,
    D: r.d,
    L: r.l,
    GF: r.gf,
    GA: r.ga,
    GD: r.gd,
    Pts: r.pts,
    Form: r.form.join(" "),
  }));

  const kicks = [...d.kicks]
    .sort((a, b) => (matchById.get(a.match_id)?.match_no ?? 0) - (matchById.get(b.match_id)?.match_no ?? 0) || a.seq - b.seq)
    .map((k) => ({
      "Match #": matchById.get(k.match_id)?.match_no ?? "",
      Kick: k.seq,
      Team: tName(k.team_id),
      Taker: pName(k.taker_id, k.taker_name),
      Keeper: pName(k.keeper_id, k.keeper_name),
      Result: k.result,
    }));

  const squads = [...d.players]
    .sort((a, b) => tName(a.team_id).localeCompare(tName(b.team_id)) || (a.jersey_no ?? 999) - (b.jersey_no ?? 999))
    .map((p) => ({
      Team: tName(p.team_id) || "Unassigned",
      "No.": p.jersey_no ?? "",
      Player: p.name,
      Nickname: p.nickname ?? "",
      Tier: p.category,
      Position: p.position,
      Captain: d.teams.some((t) => t.captain_id === p.id) ? "Yes" : "",
    }));

  return { results, events, lineups, stats, table, kicks, squads };
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function exportWorkbook(d: ExportData) {
  const XLSX = await import("xlsx");
  const rows = buildRows(d);
  const wb = XLSX.utils.book_new();
  const add = (name: string, data: Record<string, unknown>[], empty: string) => {
    const ws = data.length ? XLSX.utils.json_to_sheet(data) : XLSX.utils.aoa_to_sheet([[empty]]);
    if (data.length) {
      const keys = Object.keys(data[0]);
      ws["!cols"] = keys.map((k) => ({ wch: Math.min(40, Math.max(k.length, ...data.map((r) => String(r[k] ?? "").length)) + 2) }));
      ws["!autofilter"] = { ref: ws["!ref"] as string };
    }
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add("Results", rows.results, "No matches");
  add("Event log", rows.events, "No events logged");
  add("Line-ups & minutes", rows.lineups, "No line-ups yet");
  add("Player stats", rows.stats, "No stats yet");
  add("Table", rows.table, "No table yet");
  add("Shoot-outs", rows.kicks, "No penalty shoot-outs");
  add("Squads", rows.squads, "No players");
  const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  download(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `IntraNavy-SeasonX-log_${stamp()}.xlsx`);
}

export function exportJson(d: ExportData) {
  const body = JSON.stringify({ exported_at: new Date().toISOString(), ...d }, null, 2);
  download(new Blob([body], { type: "application/json" }), `IntraNavy-SeasonX-backup_${stamp()}.json`);
}
