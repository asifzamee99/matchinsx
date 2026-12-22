"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Flag,
  Goal,
  Megaphone,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Save,
  Settings2,
  SkipForward,
  Square,
  Trash2,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { TeamBadge } from "@/components/ui/TeamBadge";
import { cn } from "@/lib/format";
import type { Player, Team } from "@/lib/types";
import { isGoalkeeper, lineupIssues, sideName, squadOf, tierRank, type Match, type MatchEvent } from "@/lib/tournament";
import type { TournamentStats, UndoPoint } from "@/hooks/useTournamentData";
import { CaptainBadge, EventMinute, EventText, eventMeta, JerseyNo, MatchClock, playerLabel, ScoreBox, TierChip } from "../parts";
import { Field, MatchForm } from "./Forms";
import type { Runner } from "./ControlPanel";

interface Props {
  match: Match;
  players: Player[];
  teams: Team[];
  stats: TournamentStats;
  now: number;
  run: Runner;
  busy: boolean;
  undo: UndoPoint[];
  matchNos: number[];
}

export function MatchControl({ match, players, teams, stats, now, run, busy, undo, matchNos }: Props) {
  const events = useMemo(() => stats.eventsByMatch.get(match.id) ?? [], [stats.eventsByMatch, match.id]);
  const home = match.home_team_id ? stats.teamById.get(match.home_team_id) : undefined;
  const away = match.away_team_id ? stats.teamById.get(match.away_team_id) : undefined;
  const [showSettings, setShowSettings] = useState(false);
  const [note, setNote] = useState("");
  const kickoffIssues = useMemo(
    () =>
      lineupIssues(
        match,
        (tid) => (tid && stats.teamById.get(tid)?.name) || "Team",
        (pid) => stats.playerById.get(pid)?.position,
      ),
    [match, stats.teamById, stats.playerById],
  );
  const clock = (op: string, extra: Record<string, unknown> = {}, msg?: string) => run({ action: "clock", matchId: match.id, op, ...extra }, msg);

  return (
    <div className="space-y-4">
      {/* Scoreboard + clock controls */}
      <div className="panel p-4 sm:p-5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <SideTitle team={home} name={sideName(match, "home", stats.teamById)} />
          <div className="flex flex-col items-center gap-2">
            <ScoreBox match={match} size="md" />
            <MatchClock match={match} now={now} />
          </div>
          <SideTitle team={away} name={sideName(match, "away", stats.teamById)} />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 border-t border-steel-600/30 pt-4">
          {(match.status === "scheduled" || match.status === "postponed") && (
            <>
              <button
                className="btn btn-success"
                disabled={busy || match.status === "postponed" || kickoffIssues.length > 0}
                title={kickoffIssues.length ? "Both line-ups must be complete first" : "Start the match clock"}
                onClick={() => clock("start", {}, "Kick-off! Clock running.")}
              >
                <Play size={16} /> Kick off
              </button>
              {match.status === "scheduled" ? (
                <button className="btn" disabled={busy} onClick={() => clock("postpone", {}, "Match postponed.")}>
                  Postpone
                </button>
              ) : (
                <button className="btn" disabled={busy} onClick={() => clock("reschedule", {}, "Back on the schedule.")}>
                  Back to scheduled
                </button>
              )}
            </>
          )}

          {match.status === "live" && match.period >= 1 && match.period <= 4 && (
            <>
              {match.clock_running ? (
                <button className="btn btn-gold" disabled={busy} onClick={() => clock("pause")}>
                  <Pause size={16} /> Pause clock
                </button>
              ) : (
                <button className="btn btn-success" disabled={busy} onClick={() => clock("resume")}>
                  <Play size={16} /> Resume clock
                </button>
              )}
              <button className="btn" disabled={busy} onClick={() => clock("end_period", {}, "Whistle: period ended.")}>
                <Flag size={15} /> {match.period === 1 ? "Half-time" : match.period === 2 ? "End of 2nd half" : `End ET ${match.period - 2}`}
              </button>
              <div className="flex items-center gap-1">
                {[
                  [-60, "−1m"],
                  [-10, "−10s"],
                  [10, "+10s"],
                  [60, "+1m"],
                ].map(([d, l]) => (
                  <button key={l} className="btn px-2 text-xs" disabled={busy} onClick={() => clock("adjust", { delta: d })} title="Correct the clock">
                    {l}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-1.5 text-xs text-steel-300">
                Added time
                <select
                  className="input w-16 py-1"
                  value={match.added_minutes}
                  onChange={(e) => clock("added", { minutes: +e.target.value }, e.target.value === "0" ? undefined : `+${e.target.value} min shown`)}
                >
                  {Array.from({ length: 11 }, (_, i) => (
                    <option key={i} value={i}>
                      {i ? `+${i}` : "—"}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {match.status === "break" && (
            <>
              {match.period < 4 && (
                <button className="btn btn-success" disabled={busy} onClick={() => clock("next_period", {}, "Play restarted.")}>
                  <SkipForward size={16} />
                  {match.period === 1 ? "Start 2nd half" : match.period === 2 ? "Start extra time" : "Start ET 2nd half"}
                </button>
              )}
              {(match.period === 2 || match.period === 4) && (
                <button className="btn btn-gold" disabled={busy} onClick={() => clock("penalties", {}, "Penalty shoot-out.")}>
                  <Goal size={16} /> Penalty shoot-out
                </button>
              )}
            </>
          )}

          {(match.status === "live" || match.status === "break") && (
            <button className="btn btn-danger" disabled={busy} onClick={() => clock("full_time", {}, "Full-time. Result saved.")}>
              <Flag size={15} /> Full-time
            </button>
          )}

          {match.status === "finished" && (
            <button className="btn" disabled={busy} onClick={() => clock("reopen", {}, "Match reopened.")}>
              <RotateCcw size={15} /> Reopen match
            </button>
          )}
        </div>

        {(match.status === "scheduled" || match.status === "postponed") && (
          <div
            role="status"
            className={cn(
              "mt-3 rounded-lg border px-3 py-2 text-sm",
              kickoffIssues.length ? "border-amber-400/50 bg-amber-400/10 text-amber-100" : "border-live/40 bg-live/10 text-green-200",
            )}
          >
            {kickoffIssues.length ? (
              <>
                <div className="font-semibold">Cannot start match yet ({match.players_on_field}-a-side line-ups needed):</div>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {kickoffIssues.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </>
            ) : (
              <>Both line-ups confirmed: {match.players_on_field} starters each, goalkeepers in. Ready to kick off.</>
            )}
          </div>
        )}

        {(match.period === 5 || match.home_pens != null) && <PensEditor match={match} run={run} busy={busy} />}

        <UndoResetBar match={match} undo={undo} run={run} busy={busy} onReset={() => clock("reset", {}, "Match reset to its starting state. Undo brings it back.")} />
      </div>

      {/* Big goal buttons for the two teams playing */}
      <GoalPad match={match} home={home} away={away} players={players} run={run} busy={busy} />

      {/* Per-team actions */}
      <div className="grid gap-4 xl:grid-cols-2">
        <TeamDesk side="home" team={home} match={match} players={players} events={events} run={run} busy={busy} opponent={away} />
        <TeamDesk side="away" team={away} match={match} players={players} events={events} run={run} busy={busy} opponent={home} />
      </div>

      {/* Announcement + event log */}
      <div className="panel p-4">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <span className="label">Post a live update</span>
            <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Drinks break · Kick-off delayed 10 minutes" />
          </div>
          <button
            className="btn btn-primary"
            disabled={busy || !note.trim()}
            onClick={async () => (await run({ action: "event", matchId: match.id, type: "NOTE", note }, "Update posted.")) && setNote("")}
          >
            <Megaphone size={15} /> Post
          </button>
        </div>
        <div className="panel-title mb-2 text-xs">Match log · newest first · delete to undo</div>
        {events.length === 0 ? (
          <p className="text-sm text-steel-400">Nothing recorded yet.</p>
        ) : (
          <ol className="space-y-1">
            {[...events].reverse().map((e) => (
              <EventRow key={e.id} e={e} match={match} teamById={stats.teamById} players={players} run={run} busy={busy} />
            ))}
          </ol>
        )}
      </div>

      <div className="panel p-4">
        <button className="flex w-full items-center gap-2 text-left" onClick={() => setShowSettings((v) => !v)}>
          <Settings2 size={16} className="text-cyan-accent" />
          <span className="panel-title text-sm">Match settings · teams, time, venue, format</span>
        </button>
        {showSettings && (
          <div className="mt-4 space-y-4">
            <MatchForm key={match.updated_at} match={match} teams={teams} run={run} busy={busy} matchNos={matchNos} />
          </div>
        )}
      </div>
    </div>
  );
}

function SideTitle({ team, name }: { team: Team | undefined; name: string }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-1 text-center">
      {team ? <TeamBadge team={team} size={48} /> : <span className="h-12 w-12 rounded-[22%] border border-dashed border-steel-500/60" />}
      <span className={cn("display truncate text-lg font-bold uppercase", team ? "text-white" : "italic text-steel-400")}>{name}</span>
    </div>
  );
}

function PensEditor({ match, run, busy }: { match: Match; run: Runner; busy: boolean }) {
  const [h, setH] = useState(match.home_pens ?? 0);
  const [a, setA] = useState(match.away_pens ?? 0);
  return (
    <div className="mt-4 flex flex-wrap items-end justify-center gap-2 border-t border-steel-600/30 pt-4">
      <Field label="Home pens">
        <input type="number" min={0} className="input w-20" value={h} onChange={(e) => setH(+e.target.value)} />
      </Field>
      <Field label="Away pens">
        <input type="number" min={0} className="input w-20" value={a} onChange={(e) => setA(+e.target.value)} />
      </Field>
      <button className="btn btn-primary" disabled={busy} onClick={() => run({ action: "pens", matchId: match.id, homePens: h, awayPens: a }, "Shoot-out score updated.")}>
        <Save size={15} /> Update shoot-out
      </button>
    </div>
  );
}

function UndoResetBar({ match, undo, run, busy, onReset }: { match: Match; undo: UndoPoint[]; run: Runner; busy: boolean; onReset: () => void }) {
  const [sure, setSure] = useState(false);
  const last = undo[undo.length - 1];
  const pristine = match.status === "scheduled" && match.home_lineup.length === 0 && match.away_lineup.length === 0;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-center gap-2 border-t border-steel-600/30 pt-4">
      <button
        className="btn"
        disabled={busy || !last}
        onClick={() => run({ action: "undo", matchId: match.id }, last ? `Undone: ${last.label}.` : undefined)}
        title={last ? `Undo: ${last.label}` : "Nothing to undo yet"}
      >
        <Undo2 size={15} /> {last ? `Undo: ${last.label}` : "Undo"}
        {undo.length > 1 && <span className="chip ml-1 px-1.5 text-[9px]">{undo.length}</span>}
      </button>
      {sure ? (
        <span className="flex flex-wrap items-center gap-2 rounded-lg border border-danger/40 bg-danger/5 px-3 py-1.5 text-sm">
          <span className="text-rose-200">Back to 0–0, clock, events and line-ups cleared?</span>
          <button
            className="btn btn-danger px-2.5 text-xs"
            disabled={busy}
            onClick={() => {
              onReset();
              setSure(false);
            }}
          >
            Yes, reset match
          </button>
          <button className="btn btn-ghost px-2 text-xs" onClick={() => setSure(false)}>
            Cancel
          </button>
        </span>
      ) : (
        <button className="btn text-rose-200" disabled={busy || pristine} onClick={() => setSure(true)}>
          <RotateCcw size={15} /> Reset this match
        </button>
      )}
    </div>
  );
}

/** Tap the scoring team, then tap the player (number + name). */
function GoalPad({
  match,
  home,
  away,
  players,
  run,
  busy,
}: {
  match: Match;
  home: Team | undefined;
  away: Team | undefined;
  players: Player[];
  run: Runner;
  busy: boolean;
}) {
  const [side, setSide] = useState<"home" | "away" | null>(null);
  const [own, setOwn] = useState(false);
  const [pen, setPen] = useState(false);
  const live = match.status === "live" && match.period >= 1 && match.period <= 4;
  if (!home || !away) return null;

  const scoring = side === "home" ? home : side === "away" ? away : undefined;
  const pickFrom = own ? (side === "home" ? away : home) : scoring;
  const pickLineup = own ? (side === "home" ? match.away_lineup : match.home_lineup) : side === "home" ? match.home_lineup : match.away_lineup;
  const close = () => {
    setSide(null);
    setOwn(false);
    setPen(false);
  };
  const record = async (playerId: string | null) => {
    if (!scoring) return;
    const type = own ? "OWN_GOAL" : pen ? "PENALTY_GOAL" : "GOAL";
    const ok = await run({ action: "event", matchId: match.id, type, teamId: scoring.id, playerId }, `GOAL for ${scoring.name}!`);
    if (ok) close();
  };

  const big = (t: Team, s: "home" | "away") => (
    <button
      key={s}
      disabled={busy || !live}
      onClick={() => {
        setSide(s);
        setOwn(false);
        setPen(false);
      }}
      className={cn(
        "flex min-h-[96px] flex-1 items-center justify-center gap-3 rounded-2xl border-2 px-4 py-4 text-left transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40",
        side === s ? "ring-4 ring-cyan-accent/60" : "",
      )}
      style={{ borderColor: t.dark ? "#cbd6e8" : t.fill, background: `${t.dark ? "#cbd6e8" : t.fill}22` }}
    >
      <TeamBadge team={t} size={52} />
      <span className="min-w-0">
        <span className="display block text-3xl font-extrabold uppercase leading-none text-white sm:text-4xl">Goal</span>
        <span className="block truncate text-sm font-semibold text-steel-200">{t.name}</span>
      </span>
    </button>
  );

  return (
    <div className="panel p-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        {big(home, "home")}
        {big(away, "away")}
      </div>
      {!live && <p className="mt-2 text-center text-xs text-steel-400">Goal buttons work while the match is live (after kick-off, not during breaks).</p>}

      {scoring && pickFrom && (
        <div className="mt-4 rounded-xl border border-cyan-accent/40 bg-abyss/50 p-3">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-steel-200">
              Who scored for <span className="font-bold text-white">{scoring.name}</span>?
            </span>
            <label className={cn("chip cursor-pointer gap-1.5 px-2.5 py-1 normal-case tracking-normal", pen && "border-cyan-accent text-cyan-200")}>
              <input type="checkbox" checked={pen} disabled={own} onChange={(e) => setPen(e.target.checked)} /> Penalty
            </label>
            <label className={cn("chip cursor-pointer gap-1.5 px-2.5 py-1 normal-case tracking-normal", own && "border-rose-400 text-rose-200")}>
              <input
                type="checkbox"
                checked={own}
                onChange={(e) => {
                  setOwn(e.target.checked);
                  setPen(false);
                }}
              />{" "}
              Own goal (by {(side === "home" ? away : home).name})
            </label>
            <button className="btn btn-ghost ml-auto px-2" onClick={close} title="Cancel">
              <X size={16} />
            </button>
          </div>
          <PlayerGrid team={pickFrom} lineup={pickLineup} players={players} onPick={(id) => void record(id)} busy={busy} />
          {!own && (
            <button className="btn mt-2 w-full text-xs" disabled={busy} onClick={() => void record(null)}>
              Not sure who scored: record the goal without a name
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function PlayerGrid({ team, lineup, players, onPick, busy }: { team: Team; lineup: string[]; players: Player[]; onPick: (id: string) => void; busy: boolean }) {
  const squad = squadOf(players, team.id);
  const onField = new Set(lineup);
  const byNo = (a: Player, b: Player) => (a.jersey_no ?? 1000) - (b.jersey_no ?? 1000) || a.name.localeCompare(b.name);
  const pitch = squad.filter((p) => onField.has(p.id)).sort(byNo);
  const bench = squad.filter((p) => !onField.has(p.id)).sort(byNo);
  const tile = (p: Player, dim?: boolean) => (
    <button
      key={p.id}
      disabled={busy}
      onClick={() => onPick(p.id)}
      className={cn(
        "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition active:scale-[0.97]",
        dim ? "border-steel-600/40 bg-navy-950/40 opacity-70" : "border-steel-500/60 bg-navy-800/70 hover:border-cyan-accent",
      )}
    >
      <span className="num display flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-abyss text-xl font-extrabold text-white">
        {p.jersey_no ?? "–"}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1 text-sm font-semibold text-white">
          <span className="truncate">{p.nickname || p.name}</span>
          {team.captain_id === p.id && <CaptainBadge />}
        </span>
        {p.nickname && <span className="line-clamp-1 text-[11px] text-steel-400">{p.name}</span>}
      </span>
    </button>
  );
  return (
    <div className="space-y-2">
      {pitch.length > 0 && (
        <>
          <div className="panel-title text-[11px]">On the pitch</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{pitch.map((p) => tile(p))}</div>
        </>
      )}
      <div className="panel-title text-[11px]">{pitch.length ? "Bench" : "Squad (no line-up set)"}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">{bench.map((p) => tile(p, pitch.length > 0))}</div>
    </div>
  );
}

const EDITABLE = new Set(["GOAL", "PENALTY_GOAL", "OWN_GOAL", "YELLOW", "RED", "NOTE", "SUB"]);

function EventRow({
  e,
  match,
  teamById,
  players,
  run,
  busy,
}: {
  e: MatchEvent;
  match: Match;
  teamById: Map<string, Team>;
  players: Player[];
  run: Runner;
  busy: boolean;
}) {
  const meta = eventMeta(e.type);
  const team = e.team_id ? teamById.get(e.team_id) : undefined;
  const deletable = !["KICKOFF", "PERIOD_START", "PERIOD_END", "FULL_TIME", "PENALTIES"].includes(e.type);
  const [editing, setEditing] = useState(false);
  return (
    <li className="rounded-md bg-navy-950/40 px-2.5 py-1.5 text-sm">
      <div className="flex items-center gap-2">
        <EventMinute match={match} e={e} className="w-11" />
        <span className={cn("shrink-0", meta.tone)}>{meta.icon}</span>
        {team && <TeamBadge team={team} size={16} />}
        <span className="min-w-0 flex-1 truncate">
          <span className="mr-1.5 text-[11px] uppercase tracking-wider text-steel-500">{meta.label}</span>
          <EventText e={e} />
        </span>
        {EDITABLE.has(e.type) && (
          <button className={cn("btn btn-ghost px-2", editing && "text-cyan-200")} disabled={busy} onClick={() => setEditing((v) => !v)} title="Edit">
            {editing ? <X size={14} /> : <Pencil size={14} />}
          </button>
        )}
        {deletable && (
          <button className="btn btn-ghost px-2 text-rose-300" disabled={busy} onClick={() => run({ action: "delete_event", eventId: e.id }, `${meta.label} removed.`)} title="Delete">
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {editing && <EventEditor e={e} match={match} players={players} run={run} busy={busy} onDone={() => setEditing(false)} />}
    </li>
  );
}

function EventEditor({ e, match, players, run, busy, onDone }: { e: MatchEvent; match: Match; players: Player[]; run: Runner; busy: boolean; onDone: () => void }) {
  const goals = ["GOAL", "PENALTY_GOAL", "OWN_GOAL"];
  const cards = ["YELLOW", "RED"];
  const [type, setType] = useState<string>(e.type);
  const [minute, setMinute] = useState(e.minute == null ? "" : String(e.minute));
  const [playerId, setPlayerId] = useState(e.player_id ?? "");
  const [relatedId, setRelatedId] = useState(e.related_player_id ?? "");
  const [note, setNote] = useState(e.note ?? "");
  const opponent = e.team_id === match.home_team_id ? match.away_team_id : match.home_team_id;
  const own = squadOf(players, e.team_id);
  const pickFrom = type === "OWN_GOAL" ? squadOf(players, opponent) : own;
  const isGoal = goals.includes(type);
  const isCard = cards.includes(type);
  const isSub = e.type === "SUB";

  async function save() {
    const body: Record<string, unknown> = { action: "event_update", eventId: e.id };
    if (type !== e.type) body.type = type;
    const m = minute.trim() === "" ? null : Number(minute);
    if (m !== (e.minute ?? null)) body.minute = m;
    if (note !== (e.note ?? "")) body.note = note;
    if ((isGoal || isCard) && playerId !== (e.player_id ?? "")) body.playerId = playerId || null;
    if (isGoal && type !== "OWN_GOAL" && relatedId !== (e.related_player_id ?? "")) body.relatedId = relatedId || null;
    if (type === "OWN_GOAL" && e.related_player_id) body.relatedId = null;
    if (Object.keys(body).length === 2) return onDone();
    if (await run(body, "Entry updated.")) onDone();
  }

  return (
    <div className="mt-2 grid gap-2 rounded-lg border border-cyan-accent/30 bg-abyss/40 p-2.5 sm:grid-cols-4">
      {(isGoal || isCard) && (
        <Field label="Type">
          <select className="input" value={type} onChange={(ev) => setType(ev.target.value)}>
            {(isGoal ? goals : cards).map((t) => (
              <option key={t} value={t}>
                {eventMeta(t).label}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Minute">
        <input className="input" type="number" min={1} max={200} value={minute} onChange={(ev) => setMinute(ev.target.value)} />
      </Field>
      {(isGoal || isCard) && (
        <Field label={type === "OWN_GOAL" ? "Player (opponent)" : isGoal ? "Scorer" : "Player"}>
          <select className="input" value={playerId} onChange={(ev) => setPlayerId(ev.target.value)}>
            {isGoal && <option value="">— Unknown —</option>}
            {pickFrom.map((p) => (
              <option key={p.id} value={p.id}>
                {playerLabel(p)}
              </option>
            ))}
          </select>
        </Field>
      )}
      {isGoal && type !== "OWN_GOAL" && (
        <Field label="Assist">
          <select className="input" value={relatedId} onChange={(ev) => setRelatedId(ev.target.value)}>
            <option value="">— None —</option>
            {own
              .filter((p) => p.id !== playerId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {playerLabel(p)}
                </option>
              ))}
          </select>
        </Field>
      )}
      {(
        <Field label={e.type === "NOTE" ? "Update text" : "Note (optional)"}>
          <input className="input" value={note} maxLength={200} onChange={(ev) => setNote(ev.target.value)} />
        </Field>
      )}
      <div className="flex items-end gap-2 sm:col-span-4">
        <button className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          <Save size={15} /> Save
        </button>
        <button className="btn btn-ghost" onClick={onDone}>
          Cancel
        </button>
        {isSub && <span className="text-[11px] text-steel-400">To change who came on or off, delete this sub and make it again.</span>}
      </div>
    </div>
  );
}

type Kind = "GOAL" | "PENALTY_GOAL" | "OWN_GOAL" | "YELLOW" | "RED";
const KINDS: { kind: Kind; label: string; icon: React.ReactNode; cls: string }[] = [
  { kind: "GOAL", label: "Goal", icon: <Goal size={15} />, cls: "btn-success" },
  { kind: "PENALTY_GOAL", label: "Penalty", icon: <Goal size={15} />, cls: "" },
  { kind: "OWN_GOAL", label: "Own goal", icon: <Goal size={15} />, cls: "" },
  { kind: "YELLOW", label: "Yellow", icon: <Square size={13} fill="#facc15" stroke="#facc15" />, cls: "" },
  { kind: "RED", label: "Red", icon: <Square size={13} fill="#ef4444" stroke="#ef4444" />, cls: "" },
];

function TeamDesk({
  side,
  team,
  opponent,
  match,
  players,
  events,
  run,
  busy,
}: {
  side: "home" | "away";
  team: Team | undefined;
  opponent: Team | undefined;
  match: Match;
  players: Player[];
  events: MatchEvent[];
  run: Runner;
  busy: boolean;
}) {
  const squad = useMemo(() => squadOf(players, team?.id), [players, team?.id]);
  const oppSquad = useMemo(() => squadOf(players, opponent?.id), [players, opponent?.id]);
  const lineup = side === "home" ? match.home_lineup : match.away_lineup;
  const oppLineup = side === "home" ? match.away_lineup : match.home_lineup;
  const onField = new Set(lineup);
  const sentOff = new Set(events.filter((e) => e.type === "RED" && e.team_id === team?.id).map((e) => e.player_id));

  const [kind, setKind] = useState<Kind | null>(null);
  const [playerId, setPlayerId] = useState("");
  const [assistId, setAssistId] = useState("");
  const [minute, setMinute] = useState("");
  const [outId, setOutId] = useState("");
  const [inId, setInId] = useState("");
  const [editLineup, setEditLineup] = useState(false);
  const [draft, setDraft] = useState<string[]>(lineup);

  if (!team) {
    return <div className="panel p-6 text-center text-sm text-steel-400">Set the {side} team in Match settings.</div>;
  }

  const order = (a: Player, b: Player) =>
    Number(onField.has(b.id)) - Number(onField.has(a.id)) || Number(isGoalkeeper(b)) - Number(isGoalkeeper(a)) || tierRank(a.category) - tierRank(b.category);
  const options = (list: Player[], fieldIds: string[]) => {
    const f = new Set(fieldIds);
    return [...list]
      .sort((a, b) => Number(f.has(b.id)) - Number(f.has(a.id)) || a.name.localeCompare(b.name))
      .map((p) => (
        <option key={p.id} value={p.id}>
          {f.has(p.id) ? "● " : ""}
          {playerLabel(p)} ({p.category} · {p.position})
        </option>
      ));
  };
  const pickList = kind === "OWN_GOAL" ? oppSquad : squad;
  const pickField = kind === "OWN_GOAL" ? oppLineup : lineup;
  const goalish = kind === "GOAL" || kind === "PENALTY_GOAL";
  const subsUsed = events.filter((e) => e.type === "SUB" && e.team_id === team.id).length;
  const bench = squad.filter((p) => !onField.has(p.id) && !sentOff.has(p.id));

  async function submitEvent() {
    if (!kind) return;
    const ok = await run(
      { action: "event", matchId: match.id, type: kind, teamId: team!.id, playerId: playerId || null, assistId: goalish ? assistId || null : null, minute: minute || null },
      kind === "YELLOW" || kind === "RED" ? "Card recorded." : `Goal for ${team!.name}!`,
    );
    if (ok) {
      setKind(null);
      setPlayerId("");
      setAssistId("");
      setMinute("");
    }
  }

  async function submitSub() {
    const ok = await run({ action: "sub", matchId: match.id, teamId: team!.id, outId, inId }, "Substitution made.");
    if (ok) {
      setOutId("");
      setInId("");
    }
  }

  return (
    <div className="panel overflow-hidden" style={{ borderTop: `3px solid ${team.dark ? "#cbd6e8" : team.fill}` }}>
      <div className="flex items-center gap-2 border-b border-steel-600/30 px-4 py-3">
        <TeamBadge team={team} size={30} />
        <span className="display min-w-0 flex-1 truncate text-lg font-bold uppercase text-white">{team.name}</span>
        <span className="chip">{side}</span>
      </div>

      <div className="space-y-4 p-4">
        {/* Event recorder */}
        <div>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {KINDS.map((k) => (
              <button
                key={k.kind}
                className={cn("btn px-2.5 text-xs", k.cls, kind === k.kind && "ring-2 ring-cyan-accent")}
                onClick={() => {
                  setKind(kind === k.kind ? null : k.kind);
                  setPlayerId("");
                  setAssistId("");
                }}
              >
                {k.icon} {k.label}
              </button>
            ))}
          </div>
          {kind && (
            <div className="grid gap-2 rounded-lg border border-steel-600/40 bg-abyss/40 p-3 sm:grid-cols-2">
              <Field label={kind === "OWN_GOAL" ? `Player (${opponent?.name ?? "opponent"})` : goalish ? "Scorer" : "Player"}>
                <select className="input" value={playerId} onChange={(e) => setPlayerId(e.target.value)}>
                  <option value="">{goalish ? "— Unknown scorer —" : "— Pick player —"}</option>
                  {options(pickList, pickField)}
                </select>
              </Field>
              {goalish && (
                <Field label="Assist (optional)">
                  <select className="input" value={assistId} onChange={(e) => setAssistId(e.target.value)}>
                    <option value="">— None —</option>
                    {options(squad.filter((p) => p.id !== playerId), lineup)}
                  </select>
                </Field>
              )}
              <Field label="Minute" hint="Blank = live clock">
                <input type="number" min={1} max={150} className="input" value={minute} onChange={(e) => setMinute(e.target.value)} />
              </Field>
              <div className="flex items-end">
                <button className="btn btn-primary w-full" disabled={busy || (!goalish && !playerId)} onClick={submitEvent}>
                  <Save size={15} /> Record {KINDS.find((k) => k.kind === kind)?.label.toLowerCase()}
                </button>
              </div>
              {kind === "OWN_GOAL" && <p className="text-[11px] text-steel-400 sm:col-span-2">Counts for {team.name}; pick the opposing player who put it in.</p>}
            </div>
          )}
        </div>

        {/* Substitution */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="panel-title text-xs">Substitution</span>
            <span className="text-[11px] text-steel-400">
              Used {subsUsed}
              {match.max_subs != null ? ` of ${match.max_subs}` : " · rolling"}
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <select className="input" value={outId} onChange={(e) => setOutId(e.target.value)} aria-label="Player off">
              <option value="">↓ Off (on pitch)</option>
              {squad
                .filter((p) => onField.has(p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {playerLabel(p)} ({p.category})
                  </option>
                ))}
            </select>
            <select className="input" value={inId} onChange={(e) => setInId(e.target.value)} aria-label="Player on">
              <option value="">↑ On (bench)</option>
              {bench.map((p) => (
                <option key={p.id} value={p.id}>
                  {playerLabel(p)} ({p.category} · {p.position})
                </option>
              ))}
            </select>
            <button className="btn btn-gold" disabled={busy || !outId || !inId} onClick={submitSub}>
              <ArrowUpRight size={14} />
              <ArrowDownLeft size={14} className="-ml-2" /> Sub
            </button>
          </div>
          {lineup.length === 0 && <p className="mt-1 text-[11px] text-amber-200">Set the starting line-up first.</p>}
        </div>

        {/* Line-up */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="panel-title flex items-center gap-1.5 text-xs">
              <Users size={13} /> On the pitch {lineup.length}/{match.players_on_field}
            </span>
            {editLineup ? (
              <span className="flex gap-1.5">
                <button className="btn btn-ghost px-2 text-xs" onClick={() => setEditLineup(false)}>
                  Cancel
                </button>
                <button
                  className="btn btn-primary px-2.5 text-xs"
                  disabled={busy || draft.length > match.players_on_field}
                  onClick={async () => (await run({ action: "lineup", matchId: match.id, side, playerIds: draft }, "Line-up saved.")) && setEditLineup(false)}
                >
                  <Save size={13} /> Save {draft.length}/{match.players_on_field}
                </button>
              </span>
            ) : (
              <button
                className="btn px-2.5 text-xs"
                onClick={() => {
                  setDraft(lineup);
                  setEditLineup(true);
                }}
              >
                Edit line-up
              </button>
            )}
          </div>
          <ul className="grid gap-1 sm:grid-cols-2">
            {[...squad].sort(order).map((p) => {
              const checked = editLineup ? draft.includes(p.id) : onField.has(p.id);
              const off = sentOff.has(p.id);
              return (
                <li key={p.id}>
                  <label
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                      checked ? "bg-cyan-accent/10 text-white" : "text-steel-400",
                      editLineup && "cursor-pointer hover:bg-navy-800/60",
                      off && "line-through opacity-60",
                    )}
                  >
                    {editLineup && (
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={off}
                        onChange={(e) => setDraft((d) => (e.target.checked ? [...d, p.id] : d.filter((x) => x !== p.id)))}
                      />
                    )}
                    <JerseyNo n={p.jersey_no} />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {team.captain_id === p.id && <CaptainBadge />}
                    <TierChip tier={p.category} />
                    <span className="shrink-0 text-[11px] text-steel-500">{p.position}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
