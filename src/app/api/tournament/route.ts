import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import { adminRoute, check, HttpError, readJson } from "@/lib/api";
import { getAdminSupabase } from "@/lib/supabase-admin";
import type { Team } from "@/lib/types";
import {
  elapsedSec,
  eligibleTakers,
  isGoalkeeper,
  lineupIssues,
  PENALTY_TYPES,
  shootoutState,
  type ShootoutKick,
  parseSource,
  resolveSlots,
  GOAL_TYPES,
  periodBounds,
  restFriendlyOrder,
  roundRobin,
  STAGES,
  type Match,
  type MatchEventType,
} from "@/lib/tournament";

/**
 * Match Centre admin API (one endpoint, `action` switch).
 * Reuses the auction's admin session: adminRoute() rejects anyone not logged in at /admin.
 */

type Body = Record<string, unknown> & { action?: string };

/**
 * Moment the operator pressed the button (sent by the control panel as `at`). Clock and event times use it,
 * so a slow connection never shifts a pause or a goal minute. Ignored if it's more than 20 s off the server clock.
 */
const requestTime = new AsyncLocalStorage<number>();
const nowMs = () => requestTime.getStore() ?? Date.now();
/**
 * When the button was actually pressed. The browser sends `ago` = milliseconds between the press and sending the
 * request (it may have waited behind earlier saves), so the device's own clock setting never matters.
 */
function clientTime(b: Body): number {
  const ago = Number(b.ago);
  const server = Date.now();
  return Number.isFinite(ago) && ago > 0 ? server - Math.min(ago, 30_000) : server;
}

const db = () => getAdminSupabase();

function str(v: unknown, max = 200): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
function int(v: unknown, fallback: number | null = null): number | null {
  if (v === null || v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}
function id(v: unknown, what = "id"): string {
  const s = str(v, 64);
  if (!/^[0-9a-f-]{32,36}$/i.test(s)) throw new HttpError(400, `Missing or invalid ${what}.`);
  return s;
}
function optId(v: unknown): string | null {
  return v ? id(v) : null;
}

async function getMatch(matchId: string): Promise<Match> {
  const m = check(await db().from("matches").select("*").eq("id", matchId).maybeSingle()) as Match | null;
  if (!m) throw new HttpError(404, "Match not found.");
  return m;
}

async function squad(teamId: string | null): Promise<Map<string, string>> {
  if (!teamId) return new Map();
  const rows = check(
    await db().from("players").select("id,name").eq("team_id", teamId).eq("status", "sold"),
  ) as { id: string; name: string }[];
  return new Map(rows.map((r) => [r.id, r.name]));
}

async function patchMatch(matchId: string, patch: Partial<Match>) {
  check(await db().from("matches").update(patch).eq("id", matchId));
}

/** For columns added by update-5 SQL: never blocks the action if that SQL hasn't been run yet. */
async function patchMatchSoft(matchId: string, patch: Partial<Match>) {
  await db().from("matches").update(patch).eq("id", matchId);
}

async function kicksOf(matchId: string): Promise<ShootoutKick[]> {
  const { data, error } = await db().from("shootout_kicks").select("*").eq("match_id", matchId).order("seq");
  return error ? [] : ((data ?? []) as ShootoutKick[]);
}

/** Keeper for a line-up: the chosen one if still on the pitch, else the first player whose position includes GK. */
async function pickKeeper(lineup: string[], preferred: string | null | undefined): Promise<string | null> {
  if (preferred && lineup.includes(preferred)) return preferred;
  if (!lineup.length) return null;
  const rows = check(await db().from("players").select("id,position").in("id", lineup)) as { id: string; position: string }[];
  const pos = new Map(rows.map((r) => [r.id, r.position]));
  return lineup.find((x) => isGoalkeeper({ position: pos.get(x) ?? "" })) ?? null;
}

/** The half (1, 2) or extra-time half (3, 4) a typed-in minute falls in. */
function periodForMinute(m: Pick<Match, "half_minutes" | "et_minutes">, minute: number): number {
  const sec = (minute - 1) * 60;
  for (let p = 1; p <= 4; p++) if (sec < periodBounds(m, p).end) return p;
  return 4;
}

/** Clock position for an event: now, or a manual minute override. */
function stamp(m: Match, minute: number | null) {
  if (minute && minute > 0) return { period: periodForMinute(m, minute), minute, second: (minute - 1) * 60 };
  if (m.period === 0 || m.status === "scheduled") return { period: 0, minute: null, second: null };
  const s = elapsedSec(m, nowMs());
  return { period: m.period, minute: Math.floor(s / 60) + 1, second: s };
}

async function addEvent(
  m: Match,
  type: MatchEventType,
  fields: {
    team_id?: string | null;
    player_id?: string | null;
    player_name?: string | null;
    related_player_id?: string | null;
    related_player_name?: string | null;
    conceded_by_id?: string | null;
    conceded_by_name?: string | null;
    note?: string;
    minute?: number | null;
  } = {},
) {
  const { minute, ...rest } = fields;
  check(await db().from("match_events").insert({ match_id: m.id, type, ...stamp(m, minute ?? null), ...rest }));
}

async function recalcScore(matchId: string) {
  const m = await getMatch(matchId);
  const rows = check(
    await db().from("match_events").select("team_id,type").eq("match_id", matchId).in("type", GOAL_TYPES),
  ) as { team_id: string | null }[];
  const home = rows.filter((r) => r.team_id && r.team_id === m.home_team_id).length;
  const away = rows.filter((r) => r.team_id && r.team_id === m.away_team_id).length;
  await patchMatch(matchId, { home_score: home, away_score: away });
}

function sideOf(m: Match, teamId: string): "home" | "away" {
  if (teamId === m.home_team_id) return "home";
  if (teamId === m.away_team_id) return "away";
  throw new HttpError(400, "That team is not playing in this match.");
}

// ───────────────────────────── actions ─────────────────────────────

async function generateFixtures(b: Body) {
  const start = new Date(str(b.startAt, 40));
  if (Number.isNaN(start.getTime())) throw new HttpError(400, "Pick a valid first kick-off date and time.");
  const slot = int(b.slotMinutes, 50)!;
  const perDay = Math.max(1, int(b.perDay, 6)!);
  const half = int(b.halfMinutes, 20)!;
  const onField = int(b.playersOnField, 9)!;
  if (slot < 10 || slot > 300) throw new HttpError(400, "Slot length must be 10–300 minutes.");

  const existing = check(await db().from("matches").select("id,status")) as { id: string; status: string }[];
  if (existing.length && !b.replace) {
    throw new HttpError(400, "Fixtures already exist. Tick “Replace scheduled fixtures” to regenerate them.");
  }
  if (b.replace) {
    if (existing.some((x) => x.status !== "scheduled" && x.status !== "postponed")) {
      throw new HttpError(400, "Some matches have already started. Delete or reset them individually instead.");
    }
    check(await db().from("matches").delete().in("id", existing.map((x) => x.id)));
  }

  const teams = check(await db().from("teams").select("id").order("sort_order")) as { id: string }[];
  if (teams.length < 2) throw new HttpError(400, "At least two teams are needed.");
  const order = restFriendlyOrder(roundRobin(teams.map((t) => t.id)));

  // Every row carries the same keys: in a bulk insert a missing key is sent as NULL, not the default.
  const rows: Partial<Match>[] = order.map(({ pair, round }) => ({
    stage: "Group",
    round_label: `Matchday ${round}`,
    home_team_id: pair[0],
    away_team_id: pair[1],
    home_label: "",
    away_label: "",
  }));
  if (b.includeFinal) {
    rows.push({ stage: "Final", round_label: "Final", home_team_id: null, away_team_id: null, home_label: "Group 1st", away_label: "Group 2nd" });
  }
  const venue = str(b.venue, 120);
  const out = rows.map((r, i) => {
    const day = Math.floor(i / perDay);
    const slotIdx = i % perDay;
    const ko = new Date(start.getTime() + day * 86_400_000 + slotIdx * slot * 60_000);
    return { ...r, match_no: i + 1, kickoff_at: ko.toISOString(), venue, half_minutes: half, players_on_field: onField };
  });
  check(await db().from("matches").insert(out));
  return { created: out.length };
}

async function saveMatch(b: Body) {
  const home = optId(b.home_team_id);
  const away = optId(b.away_team_id);
  if (home && away && home === away) throw new HttpError(400, "A team cannot play itself.");
  const stage = str(b.stage, 40) || "Group";
  if (!(STAGES as readonly string[]).includes(stage)) throw new HttpError(400, "Unknown stage.");
  const ko = str(b.kickoff_at, 40);
  const koDate = ko ? new Date(ko) : null;
  if (koDate && Number.isNaN(koDate.getTime())) throw new HttpError(400, "Invalid kick-off time.");
  const row: Partial<Match> = {
    match_no: int(b.match_no, 0)!,
    stage,
    round_label: str(b.round_label, 60),
    home_team_id: home,
    away_team_id: away,
    home_label: str(b.home_label, 60),
    away_label: str(b.away_label, 60),
    kickoff_at: koDate ? koDate.toISOString() : null,
    venue: str(b.venue, 120),
    half_minutes: Math.min(60, Math.max(1, int(b.half_minutes, 20)!)),
    et_minutes: Math.min(30, Math.max(1, int(b.et_minutes, 5)!)),
    players_on_field: Math.min(11, Math.max(3, int(b.players_on_field, 9)!)),
    max_subs: int(b.max_subs, null),
    notes: str(b.notes, 500),
  };
  // Knockout slot sources and manual overrides (only sent by the current form)
  for (const side of ["home", "away"] as const) {
    if (has(b, `${side}_source`)) {
      const src = str(b[`${side}_source`], 20).toUpperCase();
      if (src && !parseSource(src)) throw new HttpError(400, "Unknown slot source.");
      row[`${side}_source`] = src;
    }
    if (has(b, `${side}_manual`)) row[`${side}_manual`] = Boolean(b[`${side}_manual`]);
  }
  if (b.id) {
    const matchId = id(b.id);
    const m = await getMatch(matchId);
    // Status from the form: only between Scheduled and Postponed (Live / Full-time go through the clock buttons)
    if (has(b, "status")) {
      const st = str(b.status, 20);
      if (st !== m.status) {
        if (!["scheduled", "postponed"].includes(st) || !["scheduled", "postponed"].includes(m.status)) {
          throw new HttpError(400, "Use Kick off / Full-time to start or finish a match. The form only switches Scheduled ↔ Postponed.");
        }
        row.status = st as Match["status"];
      }
    }
    // A team picked in a slot that has a source becomes a manual override automatically
    for (const side of ["home", "away"] as const) {
      const key = `${side}_team_id` as const;
      const src = (row[`${side}_source`] as string | undefined) ?? m[`${side}_source`] ?? "";
      if (src && !has(b, `${side}_manual`) && row[key] !== m[key]) row[`${side}_manual`] = true;
    }
    if (m.status !== "scheduled" && m.status !== "postponed") {
      for (const side of ["home", "away"] as const) {
        if (row[`${side}_team_id`] !== m[`${side}_team_id`]) throw new HttpError(400, "Teams can't be changed once a match has kicked off. Reset the match first.");
      }
    }
    // Changing a team clears that side's lineup (those players no longer belong to it).
    if (m.home_team_id !== home) row.home_lineup = [];
    if (m.away_team_id !== away) row.away_lineup = [];
    await patchMatch(matchId, row);
    return { id: matchId };
  }
  if (!row.match_no) {
    const last = check(await db().from("matches").select("match_no").order("match_no", { ascending: false }).limit(1)) as {
      match_no: number;
    }[];
    row.match_no = (last[0]?.match_no ?? 0) + 1;
  }
  const created = check(await db().from("matches").insert(row).select("id").single()) as { id: string };
  return created;
}

async function clock(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  const now = new Date(nowMs()).toISOString();
  const el = elapsedSec(m, nowMs());
  const op = str(b.op, 20);
  switch (op) {
    case "start": {
      if (m.status !== "scheduled" && m.status !== "postponed") throw new HttpError(400, "This match has already kicked off.");
      if (!m.home_team_id || !m.away_team_id) throw new HttpError(400, "Set both teams before kick-off.");
      {
        // 9-a-side rule: both line-ups saved with exactly players_on_field starters, including a goalkeeper
        const ids = [...m.home_lineup, ...m.away_lineup];
        const rows = ids.length
          ? (check(await db().from("players").select("id,position").in("id", ids)) as { id: string; position: string }[])
          : [];
        const pos = new Map(rows.map((r) => [r.id, r.position]));
        const teams = check(await db().from("teams").select("id,name").in("id", [m.home_team_id, m.away_team_id])) as { id: string; name: string }[];
        const names = new Map(teams.map((t) => [t.id, t.name]));
        const issues = lineupIssues(m, (tid) => (tid && names.get(tid)) || "Team", (pid) => pos.get(pid));
        if (issues.length) throw new HttpError(400, `Cannot start match: ${issues.join(" ")}`);
      }
      await patchMatch(m.id, {
        status: "live",
        period: 1,
        clock_base_sec: 0,
        clock_running: true,
        clock_started_at: now,
        added_minutes: 0,
      });
      await addEvent({ ...m, status: "live", period: 1, clock_base_sec: 0, clock_running: false }, "KICKOFF", { note: "Kick-off" });
      {
        // Starting line-ups and keepers, for minutes played and clean sheets
        const hk = await pickKeeper(m.home_lineup, m.home_keeper);
        const ak = await pickKeeper(m.away_lineup, m.away_keeper);
        await patchMatchSoft(m.id, {
          home_start: m.home_lineup,
          away_start: m.away_lineup,
          home_keeper: hk,
          away_keeper: ak,
          home_start_keeper: hk,
          away_start_keeper: ak,
        });
      }
      return;
    }
    case "pause":
      await patchMatch(m.id, { clock_base_sec: el, clock_running: false, clock_started_at: null });
      return;
    case "resume":
      if (m.status !== "live") throw new HttpError(400, "The match is not live.");
      await patchMatch(m.id, { clock_running: true, clock_started_at: now });
      return;
    case "end_period": {
      if (m.status !== "live" || m.period < 1 || m.period > 4) throw new HttpError(400, "No period is running.");
      await patchMatch(m.id, { status: "break", clock_base_sec: el, clock_running: false, clock_started_at: null, added_minutes: 0 });
      await addEvent(m, "PERIOD_END", { note: m.period === 1 ? "Half-time" : m.period === 2 ? "End of normal time" : `End of extra time ${m.period - 2}` });
      return;
    }
    case "next_period": {
      if (m.status !== "break" || m.period >= 4) throw new HttpError(400, "Start the next period from a break.");
      const period = m.period + 1;
      const base = periodBounds(m, period).start;
      await patchMatch(m.id, { status: "live", period, clock_base_sec: base, clock_running: true, clock_started_at: now, added_minutes: 0 });
      await addEvent({ ...m, period, clock_base_sec: base, clock_running: false }, "PERIOD_START", {
        note: period === 2 ? "Second half underway" : `Extra time ${period - 2} underway`,
      });
      return;
    }
    case "penalties":
      if (m.status !== "break") throw new HttpError(400, "End the period first.");
      if (m.stage !== "Semi-final" && m.stage !== "Final") throw new HttpError(400, "Penalty shoot-outs are only for the Semi-final and the Final.");
      if (m.home_score !== m.away_score) throw new HttpError(400, "A shoot-out is only needed when the score is level.");
      await db().from("shootout_kicks").delete().eq("match_id", m.id);
      await patchMatchSoft(m.id, { shootout_first: null });
      await patchMatch(m.id, { status: "live", period: 5, clock_running: false, clock_started_at: null, home_pens: m.home_pens ?? 0, away_pens: m.away_pens ?? 0 });
      await addEvent({ ...m, period: 5, clock_running: false, clock_base_sec: el }, "PENALTIES", { note: "Penalty shoot-out" });
      return;
    case "full_time":
      if (m.status !== "live" && m.status !== "break") throw new HttpError(400, "The match is not in progress.");
      await patchMatch(m.id, { status: "finished", clock_base_sec: el, clock_running: false, clock_started_at: null, added_minutes: 0 });
      await addEvent({ ...m, clock_running: false, clock_base_sec: el }, "FULL_TIME", { note: "Full-time" });
      return;
    case "reopen":
      if (m.status !== "finished") throw new HttpError(400, "Only a finished match can be reopened.");
      await patchMatch(m.id, { status: "break" });
      check(await db().from("match_events").delete().eq("match_id", m.id).eq("type", "FULL_TIME"));
      return;
    case "adjust": {
      const delta = int(b.delta, 0)!;
      const base = Math.max(0, el + delta);
      await patchMatch(m.id, { clock_base_sec: base, clock_started_at: m.clock_running ? now : null });
      return;
    }
    case "added":
      await patchMatch(m.id, { added_minutes: Math.min(30, Math.max(0, int(b.minutes, 0)!)) });
      return;
    case "postpone":
      if (m.status !== "scheduled") throw new HttpError(400, "Only a scheduled match can be postponed.");
      await patchMatch(m.id, { status: "postponed" });
      return;
    case "reschedule":
      if (m.status !== "postponed") throw new HttpError(400, "This match is not postponed.");
      await patchMatch(m.id, { status: "scheduled" });
      return;
    case "reset":
      check(await db().from("match_events").delete().eq("match_id", m.id));
      await db().from("shootout_kicks").delete().eq("match_id", m.id);
      await patchMatchSoft(m.id, {
        home_start: [],
        away_start: [],
        home_keeper: null,
        away_keeper: null,
        home_start_keeper: null,
        away_start_keeper: null,
        shootout_first: null,
      });
      await patchMatch(m.id, {
        status: "scheduled",
        period: 0,
        clock_base_sec: 0,
        clock_running: false,
        clock_started_at: null,
        added_minutes: 0,
        home_score: 0,
        away_score: 0,
        home_pens: null,
        away_pens: null,
        home_lineup: [],
        away_lineup: [],
      });
      return;
    default:
      throw new HttpError(400, "Unknown clock action.");
  }
}

async function recordEvent(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  const type = str(b.type, 20) as MatchEventType;
  if (!["GOAL", "PENALTY_GOAL", "OWN_GOAL", "YELLOW", "RED", "NOTE"].includes(type)) throw new HttpError(400, "Unknown event type.");
  const teamId = optId(b.teamId);
  const minute = int(b.minute, null);
  const note = str(b.note, 200);
  if (type === "NOTE") {
    if (!note) throw new HttpError(400, "Write the update first.");
    await addEvent(m, "NOTE", { team_id: teamId, note, minute });
    return;
  }
  if (!teamId) throw new HttpError(400, "Pick a team.");
  const side = sideOf(m, teamId);
  const opponent = side === "home" ? m.away_team_id : m.home_team_id;
  // Own goal: the team the goal counts FOR is teamId; the player comes from the opponent.
  const playerSquad = await squad(type === "OWN_GOAL" ? opponent : teamId);
  const playerId = optId(b.playerId);
  if (type !== "GOAL" && type !== "PENALTY_GOAL" && !playerId) throw new HttpError(400, "Pick the player.");
  if (playerId && !playerSquad.has(playerId)) throw new HttpError(400, "That player is not in the right squad.");
  let relatedId: string | null = null;
  let relatedName: string | null = null;
  if (b.assistId && (type === "GOAL" || type === "PENALTY_GOAL")) {
    relatedId = id(b.assistId, "assist");
    const own = await squad(teamId);
    if (!own.has(relatedId)) throw new HttpError(400, "The assist must come from the scoring team.");
    if (relatedId === playerId) throw new HttpError(400, "A player cannot assist their own goal.");
    relatedName = own.get(relatedId) ?? null;
  }
  await addEvent(m, type, {
    team_id: teamId,
    player_id: playerId,
    player_name: playerId ? playerSquad.get(playerId) ?? null : null,
    related_player_id: relatedId,
    related_player_name: relatedName,
    note,
    minute,
  });
  if (type === "RED" && playerId) {
    const key = side === "home" ? "home_lineup" : "away_lineup";
    await patchMatch(m.id, { [key]: (m[key] ?? []).filter((x) => x !== playerId) });
    if (m[`${side}_keeper`] === playerId) await patchMatchSoft(m.id, { [`${side}_keeper`]: null });
  }
  if (GOAL_TYPES.includes(type)) await recalcScore(m.id);
}

async function deleteEvent(b: Body) {
  const eventId = int(b.eventId, null);
  if (!eventId) throw new HttpError(400, "Missing event.");
  const ev = check(await db().from("match_events").select("*").eq("id", eventId).maybeSingle()) as
    | { id: number; match_id: string; type: string; team_id: string | null; player_id: string | null; related_player_id: string | null }
    | null;
  if (!ev) throw new HttpError(404, "Event not found.");
  const m = await getMatch(ev.match_id);
  // Undoing a substitution swaps the players back if the lineup still allows it.
  if (ev.type === "SUB" && ev.team_id && ev.player_id && ev.related_player_id) {
    const key = sideOf(m, ev.team_id) === "home" ? "home_lineup" : "away_lineup";
    const lineup = m[key] ?? [];
    if (lineup.includes(ev.player_id) && !lineup.includes(ev.related_player_id)) {
      await patchMatch(m.id, { [key]: lineup.map((x) => (x === ev.player_id ? ev.related_player_id! : x)) });
    }
  }
  check(await db().from("match_events").delete().eq("id", eventId));
  if ((GOAL_TYPES as string[]).includes(ev.type)) await recalcScore(m.id);
}

async function substitute(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  const teamId = id(b.teamId, "team");
  const side = sideOf(m, teamId);
  const outId = id(b.outId, "player off");
  const inId = id(b.inId, "player on");
  const key = side === "home" ? "home_lineup" : "away_lineup";
  const lineup = m[key] ?? [];
  if (!lineup.includes(outId)) throw new HttpError(400, "The player coming off is not on the pitch.");
  if (lineup.includes(inId)) throw new HttpError(400, "The player coming on is already on the pitch.");
  const sq = await squad(teamId);
  if (!sq.has(inId) || !sq.has(outId)) throw new HttpError(400, "Both players must be in this team's squad.");
  const sentOff = check(
    await db().from("match_events").select("id").eq("match_id", m.id).eq("type", "RED").eq("player_id", inId),
  ) as unknown[];
  if (sentOff.length) throw new HttpError(400, "A sent-off player cannot come back on.");
  if (m.max_subs != null) {
    const used = check(
      await db().from("match_events").select("id").eq("match_id", m.id).eq("type", "SUB").eq("team_id", teamId),
    ) as unknown[];
    if (used.length >= m.max_subs) throw new HttpError(400, `Substitution limit reached (${m.max_subs}).`);
  }
  await patchMatch(m.id, { [key]: lineup.map((x) => (x === outId ? inId : x)) });
  // The player coming on takes the gloves if the keeper went off
  if (m[`${side}_keeper`] === outId) await patchMatchSoft(m.id, { [`${side}_keeper`]: inId });
  await addEvent(m, "SUB", {
    team_id: teamId,
    player_id: inId,
    player_name: sq.get(inId) ?? null,
    related_player_id: outId,
    related_player_name: sq.get(outId) ?? null,
    minute: int(b.minute, null),
  });
}

async function setLineup(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  const side = str(b.side, 8);
  if (side !== "home" && side !== "away") throw new HttpError(400, "Invalid side.");
  const teamId = side === "home" ? m.home_team_id : m.away_team_id;
  if (!teamId) throw new HttpError(400, "Set the team first.");
  const ids = Array.isArray(b.playerIds) ? [...new Set(b.playerIds.map((x) => id(x, "player")))] : [];
  if (ids.length > m.players_on_field) throw new HttpError(400, `At most ${m.players_on_field} players can be on the pitch.`);
  const sq = await squad(teamId);
  if (ids.some((x) => !sq.has(x))) throw new HttpError(400, "Every player must belong to this squad.");
  await patchMatch(m.id, { [side === "home" ? "home_lineup" : "away_lineup"]: ids });
  const wanted = optId(b.keeperId);
  if (wanted && !ids.includes(wanted)) throw new HttpError(400, "The goalkeeper must be in the line-up.");
  await patchMatchSoft(m.id, { [`${side}_keeper`]: await pickKeeper(ids, wanted ?? m[`${side}_keeper`]) });
}

async function setPens(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  const hp = int(b.homePens, null);
  const ap = int(b.awayPens, null);
  if ((hp != null && hp < 0) || (ap != null && ap < 0)) throw new HttpError(400, "Invalid penalty score.");
  await patchMatch(m.id, { home_pens: hp, away_pens: ap });
}


// ───────────────────────────── several subs at once, man of the match ─────────────────────────────

/** Several substitutions for one team in one go (one undo step). pairs = [{ outId, inId }]. */
async function substituteMany(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  if (m.status !== "live" && m.status !== "break") throw new HttpError(400, "Substitutions can only be made during a match.");
  const teamId = id(b.teamId, "team");
  const side = sideOf(m, teamId);
  const pairs = Array.isArray(b.pairs) ? (b.pairs as { outId?: unknown; inId?: unknown }[]) : [];
  if (!pairs.length) throw new HttpError(400, "Add at least one substitution.");
  const key = side === "home" ? "home_lineup" : "away_lineup";
  let lineup = [...(m[key] ?? [])];
  const sq = await squad(teamId);
  const sentOff = new Set(
    (check(await db().from("match_events").select("player_id").eq("match_id", m.id).eq("type", "RED")) as { player_id: string | null }[]).map((r) => r.player_id),
  );
  const used = m.max_subs != null ? (check(await db().from("match_events").select("id").eq("match_id", m.id).eq("type", "SUB").eq("team_id", teamId)) as unknown[]).length : 0;
  if (m.max_subs != null && used + pairs.length > m.max_subs) throw new HttpError(400, `Substitution limit is ${m.max_subs}; ${used} already used.`);
  const seen = new Set<string>();
  const clean = pairs.map((p) => {
    const outId = id(p.outId, "player off");
    const inId = id(p.inId, "player on");
    if (seen.has(outId) || seen.has(inId)) throw new HttpError(400, "A player appears in more than one of these substitutions.");
    seen.add(outId);
    seen.add(inId);
    if (!lineup.includes(outId)) throw new HttpError(400, `${sq.get(outId) ?? "A player"} is not on the pitch.`);
    if (lineup.includes(inId)) throw new HttpError(400, `${sq.get(inId) ?? "A player"} is already on the pitch.`);
    if (!sq.has(inId) || !sq.has(outId)) throw new HttpError(400, "All players must be in this team's squad.");
    if (sentOff.has(inId)) throw new HttpError(400, `${sq.get(inId)} was sent off and can't come back on.`);
    lineup = lineup.map((x) => (x === outId ? inId : x));
    return { outId, inId };
  });
  let keeper = m[`${side}_keeper`] ?? null;
  for (const c of clean) if (keeper === c.outId) keeper = c.inId;
  await patchMatch(m.id, { [key]: lineup });
  if (keeper !== (m[`${side}_keeper`] ?? null)) await patchMatchSoft(m.id, { [`${side}_keeper`]: keeper });
  const minute = int(b.minute, null);
  const at = stamp(m, minute);
  check(
    await db()
      .from("match_events")
      .insert(
        clean.map((c) => ({
          match_id: m.id,
          type: "SUB",
          ...at,
          team_id: teamId,
          player_id: c.inId,
          player_name: sq.get(c.inId) ?? null,
          related_player_id: c.outId,
          related_player_name: sq.get(c.outId) ?? null,
          note: "",
        })),
      ),
  );
}

/** Man of the match: any player from either squad (or null to clear). */
async function setMotm(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  const playerId = optId(b.playerId);
  if (playerId) {
    const [h, a] = await Promise.all([squad(m.home_team_id), squad(m.away_team_id)]);
    if (!h.has(playerId) && !a.has(playerId)) throw new HttpError(400, "The man of the match must play for one of the two teams.");
  }
  const { error } = await db().from("matches").update({ motm_id: playerId }).eq("id", m.id);
  if (error) throw new HttpError(400, "Run update-6 SQL in Supabase to enable Man of the Match.");
}

// ───────────────────────────── in-match penalties ─────────────────────────────

/** Penalty awarded to teamId: conceded by a defender, then scored / missed / saved. */
async function recordPenalty(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  if (m.status !== "live" || m.period < 1 || m.period > 4) throw new HttpError(400, "Penalties can only be logged while the match is live.");
  const teamId = id(b.teamId, "team");
  const side = sideOf(m, teamId);
  const opp = side === "home" ? m.away_team_id : m.home_team_id;
  const attackers = await squad(teamId);
  const defenders = await squad(opp);
  const outcome = str(b.outcome, 10).toUpperCase();
  if (!["SCORED", "MISSED", "SAVED"].includes(outcome)) throw new HttpError(400, "Pick Scored, Missed or Saved.");
  const takerId = id(b.takerId, "penalty taker");
  if (!attackers.has(takerId)) throw new HttpError(400, "The taker must be in the attacking team's squad.");
  const concededBy = optId(b.concededById);
  if (concededBy && !defenders.has(concededBy)) throw new HttpError(400, "The player who conceded must be on the defending team.");
  let keeperId: string | null = null;
  if (outcome === "SAVED") {
    keeperId = id(b.keeperId, "goalkeeper");
    if (!defenders.has(keeperId)) throw new HttpError(400, "The goalkeeper must be on the defending team.");
  }
  const type: MatchEventType = outcome === "SCORED" ? "PENALTY_GOAL" : outcome === "SAVED" ? "PENALTY_SAVED" : "PENALTY_MISSED";
  const fields = {
    team_id: teamId,
    player_id: takerId,
    player_name: attackers.get(takerId) ?? null,
    related_player_id: keeperId,
    related_player_name: keeperId ? defenders.get(keeperId) ?? null : null,
    minute: int(b.minute, null),
  };
  const extra = { conceded_by_id: concededBy, conceded_by_name: concededBy ? defenders.get(concededBy) ?? null : null };
  try {
    await addEvent(m, type, { ...fields, ...extra });
  } catch (err) {
    // Before update-5 SQL: only a scored penalty can be stored, without "conceded by"
    if (type !== "PENALTY_GOAL") throw new HttpError(400, "Run update-5 SQL in Supabase to log missed or saved penalties.");
    await addEvent(m, type, fields);
    void err;
  }
  if (type === "PENALTY_GOAL") await recalcScore(m.id);
}

// ───────────────────────────── penalty shoot-out ─────────────────────────────

async function shootoutMatch(b: Body) {
  const m = await getMatch(id(b.matchId, "match"));
  if (m.status !== "live" || m.period !== 5) throw new HttpError(400, "Start the penalty shoot-out first (after a level Semi-final or Final).");
  return m;
}

async function writePens(m: Match, kicks: ShootoutKick[]) {
  const st = shootoutState(m, kicks);
  await patchMatch(m.id, { home_pens: st.home, away_pens: st.away });
  return st;
}

async function shootoutSetup(b: Body) {
  const m = await shootoutMatch(b);
  const kicks = await kicksOf(m.id);
  const first = optId(b.firstTeamId);
  if (first) {
    if (kicks.length) throw new HttpError(400, "Kicks have already been taken. Undo them to change who goes first.");
    sideOf(m, first);
  }
  const patch: Partial<Match> = {};
  if (first) patch.shootout_first = first;
  for (const side of ["home", "away"] as const) {
    const k = optId(b[`${side}KeeperId`]);
    if (!k) continue;
    if (!m[`${side}_lineup`].includes(k)) throw new HttpError(400, "A shoot-out goalkeeper must be on the pitch at the end of the match.");
    patch[`${side}_keeper`] = k;
  }
  const { error } = await db().from("matches").update(patch).eq("id", m.id);
  if (error) throw new HttpError(400, "Run update-5 SQL in Supabase to use the shoot-out console.");
}

async function shootoutKick(b: Body) {
  const m = await shootoutMatch(b);
  const kicks = await kicksOf(m.id);
  const st = shootoutState(m, kicks);
  if (!m.shootout_first) throw new HttpError(400, "Choose which team kicks first.");
  if (st.winner) throw new HttpError(400, "The shoot-out is already decided. Confirm the result.");
  const teamId = st.next!;
  const side = sideOf(m, teamId);
  const lineup = m[`${side}_lineup`];
  const takerId = id(b.takerId, "penalty taker");
  const { eligible } = eligibleTakers(lineup, kicks, teamId);
  if (!lineup.includes(takerId)) throw new HttpError(400, "Only players on the pitch at the end of the match can take a kick.");
  if (!eligible.includes(takerId)) throw new HttpError(400, "Every eligible team-mate must kick before anyone kicks a second time.");
  const result = str(b.result, 10).toUpperCase();
  if (!["SCORED", "SAVED", "MISSED"].includes(result)) throw new HttpError(400, "Pick Scored, Saved or Missed.");
  const oppSide = side === "home" ? "away" : "home";
  const keeperId = optId(b.keeperId) ?? m[`${oppSide}_keeper`] ?? null;
  if (keeperId && !m[`${oppSide}_lineup`].includes(keeperId)) throw new HttpError(400, "The goalkeeper must be on the pitch.");
  const names = check(
    await db().from("players").select("id,name").in("id", [takerId, ...(keeperId ? [keeperId] : [])]),
  ) as { id: string; name: string }[];
  const nm = new Map(names.map((r) => [r.id, r.name]));
  const row = {
    match_id: m.id,
    seq: (kicks[kicks.length - 1]?.seq ?? 0) + 1,
    team_id: teamId,
    taker_id: takerId,
    taker_name: nm.get(takerId) ?? null,
    keeper_id: keeperId,
    keeper_name: keeperId ? nm.get(keeperId) ?? null : null,
    result,
  };
  check(await db().from("shootout_kicks").insert(row));
  const after = await writePens(m, [...kicks, row as unknown as ShootoutKick]);
  return { decided: Boolean(after.winner) };
}

async function shootoutUndo(b: Body) {
  const m = await shootoutMatch(b);
  const kicks = await kicksOf(m.id);
  const last = kicks[kicks.length - 1];
  if (!last) throw new HttpError(400, "No kicks to undo.");
  check(await db().from("shootout_kicks").delete().eq("id", last.id));
  await writePens(m, kicks.slice(0, -1));
}

async function shootoutFinish(b: Body) {
  const m = await shootoutMatch(b);
  const kicks = await kicksOf(m.id);
  const st = await writePens(m, kicks);
  if (!st.winner) throw new HttpError(400, "The shoot-out isn't decided yet.");
  const el = elapsedSec(m);
  await patchMatch(m.id, { status: "finished", clock_running: false, clock_started_at: null, added_minutes: 0 });
  await addEvent({ ...m, clock_running: false, clock_base_sec: el }, "FULL_TIME", { note: `Full-time · ${st.home}–${st.away} on penalties` });
}

// ───────────────────────────── undo history ─────────────────────────────

const UNDO_KEEP = 60;
const RESTORE_SKIP = new Set(["id", "created_at", "updated_at"]);

const CLOCK_LABELS: Record<string, string> = {
  start: "Kick-off",
  pause: "Pause clock",
  resume: "Resume clock",
  end_period: "End of period",
  next_period: "Restart",
  penalties: "Penalty shoot-out",
  full_time: "Full-time",
  reopen: "Reopen match",
  adjust: "Clock correction",
  added: "Added time",
  postpone: "Postpone",
  reschedule: "Reschedule",
  reset: "Reset match",
};
const EVENT_LABELS: Record<string, string> = {
  GOAL: "Goal",
  PENALTY_GOAL: "Penalty goal",
  OWN_GOAL: "Own goal",
  PENALTY_MISSED: "Penalty missed",
  PENALTY_SAVED: "Penalty saved",
  YELLOW: "Yellow card",
  RED: "Red card",
  NOTE: "Live update",
};

interface Snap {
  match_id: string;
  label: string;
  match_row: Match;
  events: unknown[];
  kicks: ShootoutKick[];
  created_at: string;
}

/** Reads the match row, its events and shoot-out kicks (in parallel) before a change, for Undo. */
async function captureSnapshot(matchId: string, label: string): Promise<Snap> {
  const [m, ev, kicks] = await Promise.all([getMatch(matchId), db().from("match_events").select("*").eq("match_id", matchId).order("id"), kicksOf(matchId)]);
  return { match_id: matchId, label, match_row: m, events: (check(ev) as unknown[]) ?? [], kicks, created_at: new Date().toISOString() };
}

/** Stores an undo point (runs after the response has been sent) and trims old ones. */
async function saveSnapshot(snap: Snap) {
  let ins = await db().from("match_undo").insert(snap);
  if (ins.error) {
    const { kicks: _k, ...rest } = snap;
    void _k;
    ins = await db().from("match_undo").insert(rest);
  }
  const old = check(
    await db()
      .from("match_undo")
      .select("id")
      .eq("match_id", snap.match_id)
      .order("created_at", { ascending: false })
      .range(UNDO_KEEP, UNDO_KEEP + 200),
  ) as { id: number }[];
  if (old.length) await db().from("match_undo").delete().in("id", old.map((o) => o.id));
}

async function undo(b: Body) {
  const matchId = id(b.matchId, "match");
  const snap = check(
    await db()
      .from("match_undo")
      .select("*")
      .eq("match_id", matchId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ) as { id: number; label: string; match_row: Record<string, unknown>; events: Record<string, unknown>[]; kicks?: Record<string, unknown>[] } | null;
  if (!snap) throw new HttpError(400, "Nothing to undo for this match.");
  const row = Object.fromEntries(Object.entries(snap.match_row).filter(([k]) => !RESTORE_SKIP.has(k)));
  check(await db().from("matches").update(row).eq("id", matchId));
  check(await db().from("match_events").delete().eq("match_id", matchId));
  if (snap.events.length) check(await db().from("match_events").insert(snap.events));
  if (Array.isArray(snap.kicks)) {
    await db().from("shootout_kicks").delete().eq("match_id", matchId);
    if (snap.kicks.length) check(await db().from("shootout_kicks").insert(snap.kicks));
  }
  check(await db().from("match_undo").delete().eq("id", snap.id));
  return { undone: snap.label };
}

/** Every match back to "scheduled", 0–0, no events. Fixtures, kick-off times, venues, squads and captains stay. */
async function resetTournament(b: Body) {
  if (str(b.confirm, 10) !== "RESET") throw new HttpError(400, "Type RESET to confirm.");
  const all = check(await db().from("matches").select("id")) as { id: string }[];
  const ids = all.map((m) => m.id);
  if (ids.length) {
    check(await db().from("match_events").delete().in("match_id", ids));
    check(await db().from("match_undo").delete().in("match_id", ids));
    await db().from("shootout_kicks").delete().in("match_id", ids);
    await db()
      .from("matches")
      .update({ home_start: [], away_start: [], home_keeper: null, away_keeper: null, home_start_keeper: null, away_start_keeper: null, shootout_first: null })
      .in("id", ids);
    const initial: Partial<Match> = {
      status: "scheduled",
      period: 0,
      clock_running: false,
      clock_started_at: null,
      clock_base_sec: 0,
      added_minutes: 0,
      home_score: 0,
      away_score: 0,
      home_pens: null,
      away_pens: null,
      home_lineup: [],
      away_lineup: [],
    };
    check(await db().from("matches").update(initial).in("id", ids));
    // Knockout ties go back to their placeholders ("2nd place", "Semi-final winner"…)
    check(
      await db()
        .from("matches")
        .update({ home_team_id: null, away_team_id: null, home_manual: false, away_manual: false })
        .neq("stage", "Group")
        .in("id", ids),
    );
  }
  check(await db().from("teams").update({ tiebreak_rank: null }).not("id", "is", null));
  return { reset: ids.length };
}

// ───────────────────────────── squads ─────────────────────────────

function jersey(v: unknown): number | null {
  const n = int(v, null);
  if (n == null) return null;
  if (n < 0 || n > 999) throw new HttpError(400, "Jersey number must be 0–999.");
  return n;
}

const has = (b: Body, k: string) => Object.prototype.hasOwnProperty.call(b, k);

/** Re-derives a team's spend from its players' prices (keeps the auction purse numbers right after edits). */
async function recomputeSpend(teamIds: (string | null | undefined)[]) {
  for (const teamId of new Set(teamIds.filter((x): x is string => Boolean(x)))) {
    const rows = check(await db().from("players").select("sold_price").eq("team_id", teamId).eq("status", "sold")) as { sold_price: number | null }[];
    const spent = rows.reduce((t, r) => t + (r.sold_price ?? 0), 0);
    const { error } = await db().from("teams").update({ budget_spent: spent }).eq("id", teamId);
    if (error) throw new HttpError(400, "Those prices take the team over its purse. Raise the purse in Team details first.");
  }
}

/** Takes a player out of the line-ups of matches that haven't finished (after a transfer or deletion). */
async function dropFromLineups(playerId: string) {
  const ms = check(await db().from("matches").select("id,home_lineup,away_lineup,status").neq("status", "finished")) as Match[];
  for (const m of ms) {
    if (!m.home_lineup.includes(playerId) && !m.away_lineup.includes(playerId)) continue;
    await patchMatch(m.id, { home_lineup: m.home_lineup.filter((x) => x !== playerId), away_lineup: m.away_lineup.filter((x) => x !== playerId) });
  }
}

/** Edit any player field. Only the fields sent are changed. */
async function updatePlayer(b: Body) {
  const playerId = id(b.playerId, "player");
  const cur = check(await db().from("players").select("*").eq("id", playerId).maybeSingle()) as
    | { id: string; team_id: string | null; name: string }
    | null;
  if (!cur) throw new HttpError(404, "Player not found.");
  const patch: Record<string, unknown> = {};
  if (has(b, "name")) {
    const name = str(b.name, 80);
    if (!name) throw new HttpError(400, "Name can't be empty.");
    patch.name = name;
  }
  if (has(b, "nickname")) patch.nickname = str(b.nickname, 40);
  if (has(b, "jersey_no")) patch.jersey_no = jersey(b.jersey_no);
  if (has(b, "position")) patch.position = str(b.position, 40);
  if (has(b, "preferred_foot")) patch.preferred_foot = str(b.preferred_foot, 20);
  if (has(b, "category")) {
    const c = str(b.category, 2).toUpperCase();
    if (c && !["S", "A", "B", "C"].includes(c)) throw new HttpError(400, "Tier must be S, A, B or C.");
    patch.category = c;
  }
  if (has(b, "age")) {
    const age = int(b.age, null);
    if (age != null && (age < 1 || age > 99)) throw new HttpError(400, "Age must be 1–99.");
    patch.age = age;
  }
  if (has(b, "sold_price")) {
    const v = int(b.sold_price, 0)!;
    if (v < 0) throw new HttpError(400, "Price can't be negative.");
    patch.sold_price = v;
  }
  if (has(b, "base_price")) {
    const v = int(b.base_price, 0)!;
    if (v < 0) throw new HttpError(400, "Price can't be negative.");
    patch.base_price = v;
  }
  let moved = false;
  if (has(b, "team_id")) {
    const teamId = id(b.team_id, "team");
    if (teamId !== cur.team_id) {
      const t = check(await db().from("teams").select("id").eq("id", teamId).maybeSingle());
      if (!t) throw new HttpError(400, "Team not found.");
      patch.team_id = teamId;
      patch.status = "sold";
      moved = true;
    }
  }
  if (!Object.keys(patch).length) return;
  // Check purses before changing anything (the database refuses a team spending more than its purse)
  if (moved || has(b, "sold_price")) {
    const target = (patch.team_id as string | undefined) ?? cur.team_id;
    const price = has(b, "sold_price") ? (patch.sold_price as number) : ((cur as { sold_price?: number | null }).sold_price ?? 0);
    if (target) {
      const t = check(await db().from("teams").select("name,purse").eq("id", target).maybeSingle()) as { name: string; purse: number } | null;
      const rows = check(await db().from("players").select("id,sold_price").eq("team_id", target).eq("status", "sold")) as {
        id: string;
        sold_price: number | null;
      }[];
      const spend = rows.filter((r) => r.id !== playerId).reduce((x, r) => x + (r.sold_price ?? 0), 0) + price;
      if (t && spend > t.purse) {
        throw new HttpError(
          400,
          `${t.name} would spend ${spend.toLocaleString()} pts, more than its ${t.purse.toLocaleString()} pts purse. Raise the purse in Team details first, or lower this player's price.`,
        );
      }
    }
  }
  check(await db().from("players").update(patch).eq("id", playerId));
  if (moved) {
    // No longer captain of the old team, and out of its line-ups
    check(await db().from("teams").update({ captain_id: null }).eq("captain_id", playerId));
    await dropFromLineups(playerId);
  }
  if (moved || has(b, "sold_price")) await recomputeSpend([cur.team_id, patch.team_id as string | undefined]);
  // Keep names in the match log in step with a rename
  if (patch.name) {
    check(await db().from("match_events").update({ player_name: patch.name }).eq("player_id", playerId));
    check(await db().from("match_events").update({ related_player_name: patch.name }).eq("related_player_id", playerId));
  }
}

async function updateTeam(b: Body) {
  const teamId = id(b.teamId, "team");
  const patch: Record<string, unknown> = {};
  if (has(b, "name")) {
    const name = str(b.name, 60);
    if (!name) throw new HttpError(400, "Team name can't be empty.");
    patch.name = name;
  }
  if (has(b, "short_code")) {
    const code = str(b.short_code, 6).toUpperCase();
    if (!code) throw new HttpError(400, "Short code can't be empty.");
    patch.short_code = code;
  }
  if (has(b, "purse")) {
    const purse = int(b.purse, null);
    if (purse == null || purse < 0) throw new HttpError(400, "Purse must be 0 or more.");
    patch.purse = purse;
  }
  if (!Object.keys(patch).length) return;
  const { error } = await db().from("teams").update(patch).eq("id", teamId);
  if (error) {
    if (/unique|duplicate/i.test(error.message)) throw new HttpError(400, "Another team already has that name.");
    if (/budget/i.test(error.message)) throw new HttpError(400, "The purse can't be lower than what the team has already spent.");
    throw new HttpError(400, error.message);
  }
}

/** Change a recorded goal / card / sub / note: minute, players, type, note. */
async function updateEvent(b: Body) {
  const eventId = int(b.eventId, null);
  if (!eventId) throw new HttpError(400, "Missing event.");
  const ev = check(await db().from("match_events").select("*").eq("id", eventId).maybeSingle()) as
    | { id: number; match_id: string; type: MatchEventType; team_id: string | null; period: number }
    | null;
  if (!ev) throw new HttpError(404, "Event not found.");
  const m = await getMatch(ev.match_id);
  const patch: Record<string, unknown> = {};
  let type = ev.type;
  if (has(b, "type")) {
    const t = str(b.type, 20) as MatchEventType;
    const goals: MatchEventType[] = ["GOAL", "PENALTY_GOAL", "OWN_GOAL"];
    const cards: MatchEventType[] = ["YELLOW", "RED"];
    const pens: MatchEventType[] = PENALTY_TYPES;
    const ok =
      (goals.includes(ev.type) && goals.includes(t)) ||
      (cards.includes(ev.type) && cards.includes(t)) ||
      (pens.includes(ev.type) && pens.includes(t)) ||
      t === ev.type;
    if (!ok) throw new HttpError(400, "A goal can only become another kind of goal, a penalty another penalty outcome, and a card another card.");
    type = t;
    patch.type = t;
  }
  if (has(b, "minute")) {
    const minute = int(b.minute, null);
    if (minute != null && (minute < 1 || minute > 200)) throw new HttpError(400, "Minute must be 1–200.");
    patch.minute = minute;
    patch.second = minute == null ? null : (minute - 1) * 60;
    if (minute != null && ev.type !== "PENALTIES") patch.period = periodForMinute(m, minute);
  }
  if (has(b, "note")) patch.note = str(b.note, 200);
  const teamId = ev.team_id;
  if (teamId && (has(b, "playerId") || has(b, "relatedId"))) {
    const side = sideOf(m, teamId);
    const opponent = side === "home" ? m.away_team_id : m.home_team_id;
    if (has(b, "playerId")) {
      const pid = optId(b.playerId);
      const fromSquad = await squad(type === "OWN_GOAL" ? opponent : teamId);
      if (pid && !fromSquad.has(pid)) throw new HttpError(400, "That player is not in the right squad.");
      if (!pid && type !== "GOAL") throw new HttpError(400, "Pick the player.");
      patch.player_id = pid;
      patch.player_name = pid ? fromSquad.get(pid) ?? null : null;
    }
    if (has(b, "relatedId")) {
      const rid = optId(b.relatedId);
      // Saved penalty: related = the opposing goalkeeper; otherwise = an assist from this team
      const from = await squad(type === "PENALTY_SAVED" ? opponent : teamId);
      if (rid && !from.has(rid)) throw new HttpError(400, type === "PENALTY_SAVED" ? "The goalkeeper must be on the defending team." : "That player is not in this team's squad.");
      if (!rid && type === "PENALTY_SAVED") throw new HttpError(400, "Pick the goalkeeper who saved it.");
      patch.related_player_id = rid;
      patch.related_player_name = rid ? from.get(rid) ?? null : null;
    }
    if (has(b, "concededById")) {
      const cid = optId(b.concededById);
      const def = await squad(opponent);
      if (cid && !def.has(cid)) throw new HttpError(400, "The player who conceded must be on the defending team.");
      patch.conceded_by_id = cid;
      patch.conceded_by_name = cid ? def.get(cid) ?? null : null;
    }
  }
  if (!Object.keys(patch).length) return;
  check(await db().from("match_events").update(patch).eq("id", eventId));
  if ((GOAL_TYPES as string[]).includes(ev.type) || (GOAL_TYPES as string[]).includes(type)) await recalcScore(m.id);
}

async function setCaptain(b: Body) {
  const teamId = id(b.teamId, "team");
  const playerId = optId(b.playerId);
  if (playerId) {
    const sq = await squad(teamId);
    if (!sq.has(playerId)) throw new HttpError(400, "The captain must be in this team's squad.");
  }
  check(await db().from("teams").update({ captain_id: playerId }).eq("id", teamId));
}

async function addPlayer(b: Body) {
  const teamId = id(b.teamId, "team");
  const name = str(b.name, 80);
  if (!name) throw new HttpError(400, "Enter the player's name.");
  const category = str(b.category, 2).toUpperCase();
  check(
    await db().from("players").insert({
      name,
      team_id: teamId,
      status: "sold",
      base_price: 0,
      sold_price: 0,
      position: str(b.position, 40),
      category: ["S", "A", "B", "C"].includes(category) ? category : "",
      jersey_no: jersey(b.jersey_no),
      nickname: str(b.nickname, 40),
      preferred_foot: str(b.preferred_foot, 20),
      age: int(b.age, null),
      sold_at: new Date().toISOString(),
    }),
  );
}

async function removePlayer(b: Body) {
  const playerId = id(b.playerId, "player");
  const p = check(await db().from("players").select("id,team_id,sold_price,base_price").eq("id", playerId).maybeSingle()) as
    | { team_id: string | null; sold_price: number | null; base_price: number }
    | null;
  if (!p) throw new HttpError(404, "Player not found.");
  const used = check(
    await db().from("match_events").select("id").or(`player_id.eq.${playerId},related_player_id.eq.${playerId}`).limit(1),
  ) as unknown[];
  if (used.length) throw new HttpError(400, "This player appears in a match log. Delete or change those entries first.");
  const fromAuction = (p.sold_price ?? 0) > 0 || p.base_price > 0;
  if (fromAuction && str(b.confirm, 10) !== "DELETE") throw new HttpError(400, "This player came from the auction. Type DELETE to confirm.");
  await dropFromLineups(playerId);
  check(await db().from("teams").update({ captain_id: null }).eq("captain_id", playerId));
  check(await db().from("players").delete().eq("id", playerId));
  await recomputeSpend([p.team_id]);
}

/** Shoot-out tie-break: ordered team ids, first = winner. An empty list clears it. */
async function setTiebreak(b: Body) {
  const order = Array.isArray(b.order) ? b.order.map((x) => id(x, "team")) : [];
  const teamIds = Array.isArray(b.teamIds) ? b.teamIds.map((x) => id(x, "team")) : order;
  if (teamIds.length) check(await db().from("teams").update({ tiebreak_rank: null }).in("id", teamIds));
  for (let i = 0; i < order.length; i++) {
    check(await db().from("teams").update({ tiebreak_rank: i + 1 }).eq("id", order[i]));
  }
}

// ───────────────────────────── knockout auto-sync ─────────────────────────────

/**
 * Fills knockout slots ("Group 2nd", "Winner of match 11"…) from the table and results.
 * Skips manual overrides and matches that have kicked off. Clears an auto slot when its source is no longer decided
 * (e.g. a group match was reopened). Returns a list of what changed.
 */
async function syncKnockouts(): Promise<string[]> {
  const [teams, matches] = await Promise.all([
    db().from("teams").select("*").then((r) => check(r) as Team[]),
    db().from("matches").select("*").then((r) => check(r) as Match[]),
  ]);
  const want = resolveSlots(teams, matches);
  const names = new Map(teams.map((t) => [t.id, t.name]));
  const changes: string[] = [];
  for (const m of matches) {
    const w = want.get(m.id);
    if (!w || (m.status !== "scheduled" && m.status !== "postponed")) continue;
    const patch: Partial<Match> = {};
    for (const side of ["home", "away"] as const) {
      if (!(side in w)) continue;
      const next = w[side] ?? null;
      if (next === m[`${side}_team_id`]) continue;
      patch[`${side}_team_id`] = next;
      patch[`${side}_lineup`] = [];
      changes.push(`Match ${m.match_no} ${side}: ${next ? names.get(next) : "back to TBD"}`);
    }
    if (Object.keys(patch).length) await patchMatch(m.id, patch);
  }
  return changes;
}


/** Which match an action touches, and how it reads in the undo button. */
async function undoTarget(b: Body): Promise<{ matchId: string; label: string } | null> {
  switch (b.action) {
    case "clock":
      return { matchId: id(b.matchId, "match"), label: CLOCK_LABELS[str(b.op, 20)] ?? "Clock" };
    case "event":
      return { matchId: id(b.matchId, "match"), label: EVENT_LABELS[str(b.type, 20)] ?? "Event" };
    case "sub":
      return { matchId: id(b.matchId, "match"), label: "Substitution" };
    case "subs": {
      const n = Array.isArray(b.pairs) ? b.pairs.length : 0;
      return { matchId: id(b.matchId, "match"), label: n > 1 ? `${n} substitutions` : "Substitution" };
    }
    case "motm":
      return { matchId: id(b.matchId, "match"), label: "Man of the match" };
    case "penalty":
      return { matchId: id(b.matchId, "match"), label: `Penalty ${str(b.outcome, 10).toLowerCase()}` };
    case "shootout_setup":
      return { matchId: id(b.matchId, "match"), label: "Shoot-out setup" };
    case "shootout_kick":
      return { matchId: id(b.matchId, "match"), label: "Shoot-out kick" };
    case "shootout_undo":
      return { matchId: id(b.matchId, "match"), label: "Remove shoot-out kick" };
    case "shootout_finish":
      return { matchId: id(b.matchId, "match"), label: "Shoot-out result" };
    case "lineup":
      return { matchId: id(b.matchId, "match"), label: "Line-up change" };
    case "pens":
      return { matchId: id(b.matchId, "match"), label: "Shoot-out score" };
    case "save_match":
      return b.id ? { matchId: id(b.id), label: "Match settings" } : null;
    case "event_update": {
      const eventId = int(b.eventId, null);
      const ev = eventId
        ? (check(await db().from("match_events").select("match_id,type").eq("id", eventId).maybeSingle()) as { match_id: string; type: string } | null)
        : null;
      return ev ? { matchId: ev.match_id, label: `Edit ${(EVENT_LABELS[ev.type] ?? "event").toLowerCase()}` } : null;
    }
    case "delete_event": {
      const eventId = int(b.eventId, null);
      const ev = eventId
        ? (check(await db().from("match_events").select("match_id,type").eq("id", eventId).maybeSingle()) as { match_id: string; type: string } | null)
        : null;
      return ev ? { matchId: ev.match_id, label: `Delete ${(EVENT_LABELS[ev.type] ?? "event").toLowerCase()}` } : null;
    }
    default:
      return null;
  }
}

/** Does this action change finished results (so knockout slots may need re-syncing)? */
async function needsSync(b: Body): Promise<boolean> {
  switch (b.action) {
    case "clock":
      return ["full_time", "reopen", "reset", "postpone", "reschedule"].includes(str(b.op, 20));
    case "event":
    case "penalty": {
      // Goals in a live match don't change the table (only finished matches count)
      const m = b.matchId ? await getMatch(id(b.matchId, "match")).catch(() => null) : null;
      return m?.status === "finished";
    }
    case "event_update":
    case "delete_event":
    case "undo":
    case "pens":
    case "tiebreak":
    case "save_match":
    case "reset_tournament":
    case "team_update":
    case "shootout_finish":
      return true;
    default:
      return false;
  }
}

export const POST = adminRoute(async (req) => {
  const b = await readJson<Body>(req);
  return requestTime.run(clientTime(b), async () => {
    const target = await undoTarget(b);
    // Undo point = state before the change. Read now, stored only if the change succeeds, after the reply.
    const snap = target ? await captureSnapshot(target.matchId, target.label).catch(() => null) : null;
    const sync = await needsSync(b);
    const result = await run(b);
    if (snap) after(() => saveSnapshot(snap).catch(() => undefined));
    if (sync && b.action !== "sync_fixtures") {
      // Best-effort: a sync problem must never undo the action itself
      try {
        const synced = await syncKnockouts();
        if (synced.length) return { ...(typeof result === "object" && result ? result : {}), synced };
      } catch {
        /* columns missing until update-4 SQL is run */
      }
    }
    return result;
  });
});

async function run(b: Body) {
  switch (b.action) {
    case "generate_fixtures":
      return generateFixtures(b);
    case "save_match":
      return saveMatch(b);
    case "delete_match":
      check(await db().from("matches").delete().eq("id", id(b.matchId, "match")));
      return;
    case "clock":
      return clock(b);
    case "event":
      return recordEvent(b);
    case "delete_event":
      return deleteEvent(b);
    case "sub":
      return substitute(b);
    case "lineup":
      return setLineup(b);
    case "pens":
      return setPens(b);
    case "undo":
      return undo(b);
    case "penalty":
      return recordPenalty(b);
    case "subs":
      return substituteMany(b);
    case "motm":
      return setMotm(b);
    case "shootout_setup":
      return shootoutSetup(b);
    case "shootout_kick":
      return shootoutKick(b);
    case "shootout_undo":
      return shootoutUndo(b);
    case "shootout_finish":
      return shootoutFinish(b);
    case "sync_fixtures":
      return { synced: await syncKnockouts() };
    case "reset_tournament":
      return resetTournament(b);
    case "player_update":
      return updatePlayer(b);
    case "player_add":
      return addPlayer(b);
    case "team_update":
      return updateTeam(b);
    case "event_update":
      return updateEvent(b);
    case "player_remove":
      return removePlayer(b);
    case "captain":
      return setCaptain(b);
    case "tiebreak":
      return setTiebreak(b);
    default:
      throw new HttpError(400, "Unknown action.");
  }
}
