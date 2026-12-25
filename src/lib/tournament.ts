/**
 * Match Centre add-on: shared types and pure helpers (clock, standings, tiers, fixtures).
 * Safe to import from both client components and server route handlers.
 */
import type { Player, Team } from "./types";

export type MatchStatus = "scheduled" | "live" | "break" | "finished" | "postponed";

export interface Match {
  id: string;
  match_no: number;
  stage: string;
  round_label: string;
  home_team_id: string | null;
  away_team_id: string | null;
  home_label: string;
  away_label: string;
  kickoff_at: string | null;
  venue: string;
  status: MatchStatus;
  period: number;
  half_minutes: number;
  et_minutes: number;
  clock_running: boolean;
  clock_started_at: string | null;
  clock_base_sec: number;
  added_minutes: number;
  home_score: number;
  away_score: number;
  home_pens: number | null;
  away_pens: number | null;
  players_on_field: number;
  max_subs: number | null;
  home_lineup: string[];
  away_lineup: string[];
  /** Knockout slot sources: "GROUP:2", "WINNER:11", "LOSER:11" or "" (picked by hand). */
  home_source?: string;
  away_source?: string;
  /** true = admin override; automatic sync leaves this side alone. */
  home_manual?: boolean;
  away_manual?: boolean;
  /** Snapshot of the starting line-ups at kick-off (minutes played). */
  home_start?: string[];
  away_start?: string[];
  /** Goalkeeper now, and at kick-off (clean sheets, saves, shoot-out). */
  home_keeper?: string | null;
  away_keeper?: string | null;
  home_start_keeper?: string | null;
  away_start_keeper?: string | null;
  /** Team taking the first kick of a penalty shoot-out. */
  shootout_first?: string | null;
  /** Man of the match (players.id). */
  motm_id?: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export type MatchEventType =
  | "GOAL"
  | "PENALTY_GOAL"
  | "OWN_GOAL"
  | "PENALTY_MISSED"
  | "PENALTY_SAVED"
  | "YELLOW"
  | "RED"
  | "SUB"
  | "KICKOFF"
  | "PERIOD_END"
  | "PERIOD_START"
  | "FULL_TIME"
  | "NOTE"
  | "PENALTIES";

export interface MatchEvent {
  id: number;
  match_id: string;
  type: MatchEventType;
  team_id: string | null;
  period: number;
  minute: number | null;
  second: number | null;
  player_id: string | null;
  player_name: string | null;
  related_player_id: string | null;
  related_player_name: string | null;
  /** Penalties: the defending player who gave it away. */
  conceded_by_id?: string | null;
  conceded_by_name?: string | null;
  note: string;
  created_at: string;
}

/** In-match penalties. Taker = player_id; keeper (saves) = related_player_id; conceded_by_id = defender. */
export const PENALTY_TYPES: MatchEventType[] = ["PENALTY_GOAL", "PENALTY_MISSED", "PENALTY_SAVED"];

export interface ShootoutKick {
  id: number;
  match_id: string;
  seq: number;
  team_id: string | null;
  taker_id: string | null;
  taker_name: string | null;
  keeper_id: string | null;
  keeper_name: string | null;
  result: "SCORED" | "SAVED" | "MISSED";
  created_at: string;
}

export const GOAL_TYPES: MatchEventType[] = ["GOAL", "PENALTY_GOAL", "OWN_GOAL"];
export const STAGES = ["Group", "Semi-final", "3rd Place", "Final", "Friendly"] as const;

// ───────────────────────────── Clock ─────────────────────────────

/** Seconds at which each period starts / regulation ends. */
export function periodBounds(m: Pick<Match, "half_minutes" | "et_minutes">, period: number) {
  const H = m.half_minutes * 60;
  const E = m.et_minutes * 60;
  switch (period) {
    case 1:
      return { start: 0, end: H };
    case 2:
      return { start: H, end: 2 * H };
    case 3:
      return { start: 2 * H, end: 2 * H + E };
    case 4:
      return { start: 2 * H + E, end: 2 * H + 2 * E };
    default:
      return { start: 0, end: 2 * H };
  }
}

/** Elapsed match seconds right now. `skewMs` = serverNow − clientNow, if known. */
export function elapsedSec(
  m: Pick<Match, "clock_running" | "clock_started_at" | "clock_base_sec">,
  now = Date.now(),
): number {
  if (!m.clock_running || !m.clock_started_at) return m.clock_base_sec;
  const run = Math.max(0, Math.floor((now - new Date(m.clock_started_at).getTime()) / 1000));
  return m.clock_base_sec + run;
}

export function mmss(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

/** Football-style minute, e.g. 14' or 20+2'. */
export function minuteLabel(m: Pick<Match, "half_minutes" | "et_minutes">, period: number, sec: number): string {
  if (period < 1 || period > 4) return `${Math.floor(sec / 60) + 1}'`;
  const { end } = periodBounds(m, period);
  if (sec >= end) return `${end / 60}+${Math.floor((sec - end) / 60) + 1}'`;
  return `${Math.floor(sec / 60) + 1}'`;
}

export function eventMinuteLabel(m: Pick<Match, "half_minutes" | "et_minutes">, e: MatchEvent): string {
  if (e.second == null) return e.minute != null ? `${e.minute}'` : "";
  return minuteLabel(m, e.period, e.second);
}

export function periodName(period: number, short = false): string {
  switch (period) {
    case 1:
      return short ? "1H" : "1st Half";
    case 2:
      return short ? "2H" : "2nd Half";
    case 3:
      return short ? "ET1" : "Extra Time · 1st";
    case 4:
      return short ? "ET2" : "Extra Time · 2nd";
    case 5:
      return short ? "PENS" : "Penalties";
    default:
      return short ? "—" : "Not started";
  }
}

/** Human label for the match state ("Half-time", "Full-time", "LIVE · 2nd Half"…). */
export function statusLabel(m: Match): string {
  switch (m.status) {
    case "scheduled":
      return "Scheduled";
    case "postponed":
      return "Postponed";
    case "finished":
      return m.home_pens != null && m.away_pens != null ? "Full-time · Pens" : m.period >= 3 ? "Full-time · AET" : "Full-time";
    case "break":
      if (m.period === 1) return "Half-time";
      if (m.period === 2) return "End of normal time";
      if (m.period === 3) return "Extra-time break";
      if (m.period === 4) return "End of extra time";
      return "Break";
    case "live":
      return m.period === 5 ? "Penalty shoot-out" : periodName(m.period);
  }
}

export const isActive = (m: Match) => m.status === "live" || m.status === "break";

// ───────────────────────────── Teams / tiers ─────────────────────────────

export const TIER_ORDER = ["S", "A", "B", "C"];

export const TIER_STYLE: Record<string, { label: string; cls: string; dot: string }> = {
  S: { label: "S Tier", cls: "border-gold-accent/70 bg-gold-accent/15 text-amber-200", dot: "#fbbf24" },
  A: { label: "A Tier", cls: "border-cyan-accent/60 bg-cyan-accent/12 text-cyan-200", dot: "#22d3ee" },
  B: { label: "B Tier", cls: "border-violet-400/60 bg-violet-400/12 text-violet-200", dot: "#a78bfa" },
  C: { label: "C Tier", cls: "border-steel-400/60 bg-steel-500/20 text-steel-200", dot: "#9fb0cc" },
};

export function tierRank(cat: string): number {
  const i = TIER_ORDER.indexOf((cat || "").trim().toUpperCase());
  return i === -1 ? TIER_ORDER.length : i;
}

export function sortSquad(a: Player, b: Player): number {
  return tierRank(a.category) - tierRank(b.category) || (b.sold_price ?? 0) - (a.sold_price ?? 0) || a.name.localeCompare(b.name);
}

export function squadOf(players: Player[], teamId: string | null | undefined): Player[] {
  if (!teamId) return [];
  return players.filter((p) => p.status === "sold" && p.team_id === teamId).sort(sortSquad);
}

export function isGoalkeeper(p: Pick<Player, "position">): boolean {
  return /(^|\/)\s*GK\s*($|\/)/i.test(p.position);
}

export function sideName(m: Match, side: "home" | "away", teamById: Map<string, Team>): string {
  const id = side === "home" ? m.home_team_id : m.away_team_id;
  const label = side === "home" ? m.home_label : m.away_label;
  return (id && teamById.get(id)?.name) || label || "TBD";
}

// ───────────────────────────── Standings ─────────────────────────────

export type TiebreakBy = "GD" | "H2H" | "PENS" | "LEVEL";

export const TIEBREAK_NAMES: Record<TiebreakBy, string> = {
  GD: "Goal difference",
  H2H: "Head-to-head",
  PENS: "Penalty shoot-out",
  LEVEL: "Still level",
};

export interface StandingRow {
  team: Team;
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  gd: number;
  pts: number;
  form: ("W" | "D" | "L")[];
  live: boolean;
  /** Head-to-head points / goal difference against the teams it is level with (pts and GD). */
  h2hPts: number;
  h2hGd: number;
  /** How this team was separated from a team level on points (null = not level with anyone). */
  tiebreak: TiebreakBy | null;
}

export interface TieGroup {
  teams: Team[];
  pts: number;
  /** Criteria that end up ordering this group ("LEVEL" = needs a shoot-out). */
  decidedBy: TiebreakBy[];
  /** Level after points, goal difference and head-to-head: a shoot-out decides. */
  needsShootout: Team[][];
}

type Res = "W" | "D" | "L";

function finishedGroup(matches: Match[]) {
  return matches
    .filter((m) => m.stage === "Group" && m.status === "finished" && m.home_team_id && m.away_team_id)
    .sort((a, b) => (a.kickoff_at ?? "").localeCompare(b.kickoff_at ?? "") || a.match_no - b.match_no);
}

/** Mini-league between the given teams only. */
function headToHead(ids: Set<string>, played: Match[]) {
  const t = new Map<string, { pts: number; gd: number }>([...ids].map((x) => [x, { pts: 0, gd: 0 }]));
  for (const m of played) {
    if (!ids.has(m.home_team_id!) || !ids.has(m.away_team_id!)) continue;
    const h = t.get(m.home_team_id!)!;
    const a = t.get(m.away_team_id!)!;
    const d = m.home_score - m.away_score;
    h.gd += d;
    a.gd -= d;
    if (d > 0) h.pts += 3;
    else if (d < 0) a.pts += 3;
    else {
      h.pts += 1;
      a.pts += 1;
    }
  }
  return t;
}

/**
 * Group table from finished Group-stage matches.
 * Order: points → goal difference → head-to-head (points, then goal difference, between the level teams)
 * → penalty shoot-out result (teams.tiebreak_rank) → still level.
 */
export function computeStandings(teams: Team[], matches: Match[]): StandingRow[] {
  return computeTable(teams, matches).rows;
}

export function computeTable(teams: Team[], matches: Match[]): { rows: StandingRow[]; ties: TieGroup[] } {
  const rows = new Map<string, StandingRow>(
    teams.map((t) => [
      t.id,
      { team: t, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, form: [], live: false, h2hPts: 0, h2hGd: 0, tiebreak: null },
    ]),
  );
  for (const m of matches) {
    if (m.stage !== "Group" || !isActive(m)) continue;
    for (const id of [m.home_team_id, m.away_team_id]) {
      const r = id ? rows.get(id) : undefined;
      if (r) r.live = true;
    }
  }
  const played = finishedGroup(matches);
  const record = (r: StandingRow, res: Res, gf: number, ga: number) => {
    r.p++;
    r.gf += gf;
    r.ga += ga;
    if (res === "W") {
      r.w++;
      r.pts += 3;
    } else if (res === "D") {
      r.d++;
      r.pts += 1;
    } else r.l++;
    r.form.push(res);
  };
  for (const m of played) {
    const h = rows.get(m.home_team_id!);
    const a = rows.get(m.away_team_id!);
    if (!h || !a) continue;
    const diff = m.home_score - m.away_score;
    record(h, diff > 0 ? "W" : diff < 0 ? "L" : "D", m.home_score, m.away_score);
    record(a, diff < 0 ? "W" : diff > 0 ? "L" : "D", m.away_score, m.home_score);
  }
  const list = [...rows.values()].map((r) => ({ ...r, gd: r.gf - r.ga, form: r.form.slice(-5) }));

  // 1) points, 2) goal difference
  list.sort((x, y) => y.pts - x.pts || y.gd - x.gd);

  // 3) head-to-head among teams level on points AND goal difference, 4) shoot-out rank
  const out: StandingRow[] = [];
  for (let i = 0; i < list.length; ) {
    let j = i + 1;
    while (j < list.length && list[j].pts === list[i].pts && list[j].gd === list[i].gd) j++;
    const block = list.slice(i, j);
    if (block.length > 1) {
      const h2h = headToHead(new Set(block.map((r) => r.team.id)), played);
      for (const r of block) {
        r.h2hPts = h2h.get(r.team.id)!.pts;
        r.h2hGd = h2h.get(r.team.id)!.gd;
      }
      const rank = (r: StandingRow) => r.team.tiebreak_rank ?? Number.MAX_SAFE_INTEGER;
      block.sort((x, y) => y.h2hPts - x.h2hPts || y.h2hGd - x.h2hGd || rank(x) - rank(y) || x.team.name.localeCompare(y.team.name));
    }
    out.push(...block);
    i = j;
  }

  // How each adjacent pair level on points was separated
  const sep = (x: StandingRow, y: StandingRow): TiebreakBy | null => {
    if (x.pts !== y.pts) return null;
    if (x.gd !== y.gd) return "GD";
    if (x.h2hPts !== y.h2hPts || x.h2hGd !== y.h2hGd) return "H2H";
    if (x.team.tiebreak_rank != null && y.team.tiebreak_rank != null && x.team.tiebreak_rank !== y.team.tiebreak_rank) return "PENS";
    return "LEVEL";
  };
  out.forEach((r, i) => {
    r.tiebreak = (i < out.length - 1 && sep(r, out[i + 1])) || (i > 0 && sep(out[i - 1], r)) || null;
  });

  // Groups level on points (for the explainer and the shoot-out picker)
  const ties: TieGroup[] = [];
  for (let i = 0; i < out.length; ) {
    let j = i + 1;
    while (j < out.length && out[j].pts === out[i].pts) j++;
    const g = out.slice(i, j);
    if (g.length > 1 && g.some((r) => r.p > 0)) {
      const decidedBy = new Set<TiebreakBy>();
      for (let k = 0; k + 1 < g.length; k++) decidedBy.add(sep(g[k], g[k + 1])!);
      const needsShootout: Team[][] = [];
      for (let k = 0; k < g.length; ) {
        let e = k + 1;
        while (e < g.length && g[e].gd === g[k].gd && g[e].h2hPts === g[k].h2hPts && g[e].h2hGd === g[k].h2hGd) e++;
        if (e - k > 1) needsShootout.push(g.slice(k, e).map((r) => r.team));
        k = e;
      }
      ties.push({ teams: g.map((r) => r.team), pts: g[0].pts, decidedBy: [...decidedBy], needsShootout });
    }
    i = j;
  }
  return { rows: out, ties };
}

// ───────────────────────────── Fixture generator ─────────────────────────────

/** Single round robin (circle method). Returns [home, away] pairs grouped by round. */
export function roundRobin(ids: string[]): [string, string][][] {
  const list: (string | null)[] = [...ids];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const rounds: [string, string][][] = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) pairs.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop() as string | null);
  }
  return rounds;
}

/**
 * Orders matches so no team plays two in a row where possible (gives every team rest),
 * keeping matchday order as a tie-breaker. Small inputs only (backtracking).
 */
export function restFriendlyOrder(rounds: [string, string][][]): { pair: [string, string]; round: number }[] {
  const all = rounds.flatMap((pairs, r) => pairs.map((pair) => ({ pair, round: r + 1 })));
  const used = new Array(all.length).fill(false);
  const out: typeof all = [];
  const clash = (x: [string, string], y: [string, string]) => x.some((t) => y.includes(t));
  const go = (): boolean => {
    if (out.length === all.length) return true;
    for (let i = 0; i < all.length; i++) {
      if (used[i]) continue;
      const prev = out[out.length - 1];
      if (prev && clash(prev.pair, all[i].pair)) continue;
      used[i] = true;
      out.push(all[i]);
      if (go()) return true;
      out.pop();
      used[i] = false;
    }
    return false;
  };
  return all.length <= 30 && go() ? out : all;
}

// ───────────────────────────── Knockout slots ─────────────────────────────

export type SlotSource = { kind: "GROUP"; pos: number } | { kind: "WINNER" | "LOSER"; matchNo: number };

export function parseSource(src: string | null | undefined): SlotSource | null {
  const m = /^(GROUP|WINNER|LOSER):(\d+)$/.exec((src ?? "").trim().toUpperCase());
  if (!m) return null;
  const n = Number(m[2]);
  return m[1] === "GROUP" ? { kind: "GROUP", pos: n } : { kind: m[1] as "WINNER" | "LOSER", matchNo: n };
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

export function sourceLabel(src: string | null | undefined): string {
  const s = parseSource(src);
  if (!s) return "";
  if (s.kind === "GROUP") return `Group ${ordinal(s.pos)}`;
  return `${s.kind === "WINNER" ? "Winner" : "Loser"} of match ${s.matchNo}`;
}

/** Winner of a finished match (penalties count). null = not finished or still level. */
export function matchWinner(m: Match): string | null {
  if (m.status !== "finished" || !m.home_team_id || !m.away_team_id) return null;
  if (m.home_score !== m.away_score) return m.home_score > m.away_score ? m.home_team_id : m.away_team_id;
  if (m.home_pens != null && m.away_pens != null && m.home_pens !== m.away_pens) return m.home_pens > m.away_pens ? m.home_team_id : m.away_team_id;
  return null;
}

export function groupStageComplete(matches: Match[]): boolean {
  const g = matches.filter((m) => m.stage === "Group");
  return g.length > 0 && g.every((m) => m.status === "finished");
}

/**
 * Which team each auto-synced knockout slot should hold right now.
 * Group places use the same order as the points table (points → goal difference → head-to-head → shoot-out),
 * and only once every group match is finished. Returns null for "not decided yet".
 */
export function resolveSlots(teams: Team[], matches: Match[]): Map<string, { home?: string | null; away?: string | null }> {
  const out = new Map<string, { home?: string | null; away?: string | null }>();
  const complete = groupStageComplete(matches);
  const table = complete ? computeTable(teams, matches).rows : [];
  const byNo = new Map(matches.map((m) => [m.match_no, m]));
  let clinchCache: Map<string, Clinch> | null = null;
  const clinch = () => (clinchCache ??= clinchStatus(teams, matches));
  const pick = (src: string | undefined): string | null => {
    const s = parseSource(src);
    if (!s) return null;
    if (s.kind === "GROUP") {
      if (complete) return table[s.pos - 1]?.team.id ?? null;
      // Before the group ends, only a mathematically certain place counts (e.g. 1st clinched with games to spare)
      for (const [teamId, c] of clinch()) if (c.best === s.pos && c.worst === s.pos) return teamId;
      return null;
    }
    const ref = byNo.get(s.matchNo);
    if (!ref) return null;
    const w = matchWinner(ref);
    if (!w) return null;
    return s.kind === "WINNER" ? w : w === ref.home_team_id ? ref.away_team_id : ref.home_team_id;
  };
  for (const m of matches) {
    const r: { home?: string | null; away?: string | null } = {};
    if (parseSource(m.home_source) && !m.home_manual) r.home = pick(m.home_source);
    if (parseSource(m.away_source) && !m.away_manual) r.away = pick(m.away_source);
    if ("home" in r || "away" in r) out.set(m.id, r);
  }
  return out;
}

// ───────────────────────────── Line-up rules ─────────────────────────────

/**
 * Everything stopping kick-off, in plain words. Empty = ready.
 * Rule: each side has exactly `players_on_field` starters (9-a-side) including at least one goalkeeper.
 */
export function lineupIssues(
  m: Pick<Match, "home_team_id" | "away_team_id" | "home_lineup" | "away_lineup" | "players_on_field"> &
    Partial<Pick<Match, "home_label" | "away_label">>,
  teamName: (id: string | null) => string,
  positionOf: (playerId: string) => string | undefined,
): string[] {
  const issues: string[] = [];
  for (const side of ["home", "away"] as const) {
    const teamId = side === "home" ? m.home_team_id : m.away_team_id;
    if (!teamId) {
      const label = side === "home" ? m.home_label : m.away_label;
      issues.push(label ? `${label} is not decided yet. Finish the earlier matches or pick the team in Match settings.` : `${side === "home" ? "Home" : "Away"} team is not set yet.`);
      continue;
    }
    const name = teamName(teamId);
    const lineup = side === "home" ? m.home_lineup : m.away_lineup;
    const need = m.players_on_field;
    if (lineup.length === 0) {
      issues.push(`${name}: line-up not confirmed (pick ${need} starters and save).`);
      continue;
    }
    if (lineup.length < need) issues.push(`${name} needs ${need - lineup.length} more starter${need - lineup.length === 1 ? "" : "s"} (${lineup.length}/${need}).`);
    if (lineup.length > need) issues.push(`${name} has ${lineup.length - need} too many starters (${lineup.length}/${need}).`);
    if (!lineup.some((id) => isGoalkeeper({ position: positionOf(id) ?? "" }))) issues.push(`${name} has no goalkeeper in the starting line-up.`);
  }
  return issues;
}

// ───────────────────────────── What's mathematically decided ─────────────────────────────

export interface Clinch {
  /** Best and worst final group position still possible on points (a tie on points counts as possibly either place). */
  best: number;
  worst: number;
  remaining: number;
}

/**
 * Tries every win / draw / loss outcome of the unfinished group matches (3^n, fine for a 5-team group)
 * and reports each team's best and worst possible finishing place on points.
 * A position is only "certain" when worst === best: ties on points are never assumed to break in a team's favour.
 */
export function clinchStatus(teams: Team[], matches: Match[]): Map<string, Clinch> {
  const group = matches.filter((m) => m.stage === "Group" && m.home_team_id && m.away_team_id);
  const ids = teams.map((t) => t.id);
  const idx = new Map(ids.map((x, i) => [x, i]));
  const base = new Array(ids.length).fill(0);
  const left: [number, number][] = [];
  const remainingBy = new Array(ids.length).fill(0);
  for (const m of group) {
    const h = idx.get(m.home_team_id!);
    const a = idx.get(m.away_team_id!);
    if (h == null || a == null) continue;
    if (m.status === "finished") {
      if (m.home_score > m.away_score) base[h] += 3;
      else if (m.home_score < m.away_score) base[a] += 3;
      else {
        base[h] += 1;
        base[a] += 1;
      }
    } else {
      left.push([h, a]);
      remainingBy[h]++;
      remainingBy[a]++;
    }
  }
  const best = new Array(ids.length).fill(Infinity);
  const worst = new Array(ids.length).fill(0);
  const pts = base.slice();
  const score = () => {
    for (let i = 0; i < pts.length; i++) {
      let above = 0;
      let atLeast = 0;
      for (let j = 0; j < pts.length; j++) {
        if (j === i) continue;
        if (pts[j] > pts[i]) above++;
        if (pts[j] >= pts[i]) atLeast++;
      }
      best[i] = Math.min(best[i], above + 1);
      worst[i] = Math.max(worst[i], atLeast + 1);
    }
  };
  if (left.length > 13) {
    // Too many to enumerate (never the case for 5 teams): claim nothing.
    ids.forEach((_, i) => {
      best[i] = 1;
      worst[i] = ids.length;
    });
  } else {
    const walk = (k: number) => {
      if (k === left.length) return score();
      const [h, a] = left[k];
      pts[h] += 3;
      walk(k + 1);
      pts[h] -= 3;
      pts[a] += 3;
      walk(k + 1);
      pts[a] -= 3;
      pts[h] += 1;
      pts[a] += 1;
      walk(k + 1);
      pts[h] -= 1;
      pts[a] -= 1;
    };
    walk(0);
  }
  return new Map(ids.map((x, i) => [x, { best: best[i], worst: worst[i], remaining: remainingBy[i] }]));
}

// ───────────────────────────── Penalty shoot-out ─────────────────────────────

export const SHOOTOUT_ROUNDS = 5;

export interface ShootoutState {
  home: number;
  away: number;
  homeTaken: number;
  awayTaken: number;
  /** Team due to kick next (null when finished or not set up). */
  next: string | null;
  /** Winning team once mathematically decided. */
  winner: string | null;
  suddenDeath: boolean;
  round: number;
}

/** Best-of-5 then sudden death, alternating, first kicker from matches.shootout_first. */
export function shootoutState(m: Pick<Match, "home_team_id" | "away_team_id" | "shootout_first">, kicks: ShootoutKick[]): ShootoutState {
  const H = m.home_team_id;
  const A = m.away_team_id;
  const ks = [...kicks].sort((a, b) => a.seq - b.seq);
  let home = 0;
  let away = 0;
  let homeTaken = 0;
  let awayTaken = 0;
  for (const k of ks) {
    if (k.team_id === H) {
      homeTaken++;
      if (k.result === "SCORED") home++;
    } else if (k.team_id === A) {
      awayTaken++;
      if (k.result === "SCORED") away++;
    }
  }
  const R = SHOOTOUT_ROUNDS;
  let winner: string | null = null;
  if (homeTaken <= R && awayTaken <= R) {
    if (home > away + (R - awayTaken)) winner = H;
    else if (away > home + (R - homeTaken)) winner = A;
  }
  if (!winner && homeTaken === awayTaken && homeTaken >= R && home !== away) winner = home > away ? H : A;
  const first = m.shootout_first ?? null;
  const second = first === H ? A : first === A ? H : null;
  let next: string | null = null;
  if (!winner && first) next = ks.length % 2 === 0 ? first : second;
  return {
    home,
    away,
    homeTaken,
    awayTaken,
    next,
    winner,
    suddenDeath: Math.min(homeTaken, awayTaken) >= R,
    round: Math.floor(ks.length / 2) + 1,
  };
}

/**
 * Who may take the next kick for a team: players on the pitch at the end of the match
 * (the current line-up already reflects substitutions and red cards). A player kicks again
 * only after every eligible team-mate has kicked.
 */
export function eligibleTakers(lineup: string[], kicks: ShootoutKick[], teamId: string | null): { eligible: string[]; done: Set<string> } {
  const mine = kicks.filter((k) => k.team_id === teamId && k.taker_id).sort((a, b) => a.seq - b.seq);
  const n = lineup.length || 1;
  const cycleStart = Math.floor(mine.length / n) * n;
  const done = new Set(mine.slice(cycleStart).map((k) => k.taker_id as string));
  return { eligible: lineup.filter((id) => !done.has(id)), done };
}
