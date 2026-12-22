"use client";

import { useMemo, useState } from "react";
import { Check, Flag, Hand, Play, Undo2, X } from "lucide-react";
import { TeamBadge } from "@/components/ui/TeamBadge";
import { cn } from "@/lib/format";
import type { Player, Team } from "@/lib/types";
import { eligibleTakers, SHOOTOUT_ROUNDS, shootoutState, type Match, type ShootoutKick } from "@/lib/tournament";
import { PlayerAvatar } from "../parts";
import type { Runner } from "./ControlPanel";

/** Row of kick results for one team: ✓ scored, ✕ saved/missed, ○ still to take. */
export function KickDots({ kicks, teamId, slots }: { kicks: ShootoutKick[]; teamId: string; slots: number }) {
  const mine = kicks.filter((k) => k.team_id === teamId).sort((a, b) => a.seq - b.seq);
  return (
    <span className="flex flex-wrap gap-1">
      {Array.from({ length: Math.max(slots, mine.length) }).map((_, i) => {
        const k = mine[i];
        return (
          <span
            key={i}
            title={k ? `${k.taker_name ?? "Kick"}: ${k.result.toLowerCase()}` : "To take"}
            className={cn(
              "flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold",
              !k && "border-steel-600 text-steel-600",
              k?.result === "SCORED" && "border-live bg-live/80 text-white",
              k && k.result !== "SCORED" && "border-danger bg-danger/70 text-white",
            )}
          >
            {k ? k.result === "SCORED" ? <Check size={13} /> : <X size={13} /> : ""}
          </span>
        );
      })}
    </span>
  );
}

function Scoreboard({ match, home, away, kicks }: { match: Match; home: Team; away: Team; kicks: ShootoutKick[] }) {
  const st = shootoutState(match, kicks);
  const slots = Math.max(SHOOTOUT_ROUNDS, st.homeTaken, st.awayTaken);
  const row = (t: Team, n: number) => (
    <div className={cn("flex items-center gap-3 rounded-lg px-3 py-2", st.winner === t.id && "bg-live/10 ring-1 ring-live/50")}>
      <TeamBadge team={t} size={30} />
      <span className="display w-36 truncate text-lg font-bold uppercase text-white">{t.name}</span>
      <KickDots kicks={kicks} teamId={t.id} slots={slots} />
      <span className="num display ml-auto text-3xl font-extrabold text-white">{n}</span>
    </div>
  );
  return (
    <div className="space-y-1.5">
      {row(home, st.home)}
      {row(away, st.away)}
      <div className="text-center text-[11px] uppercase tracking-[0.2em] text-steel-400">
        {st.winner ? "Decided" : st.suddenDeath ? `Sudden death · round ${st.round}` : `Round ${Math.min(st.round, SHOOTOUT_ROUNDS)} of ${SHOOTOUT_ROUNDS}`}
      </div>
    </div>
  );
}

/** Kick-by-kick penalty shoot-out for a level Semi-final or Final. Only players on the pitch at the end can kick. */
export function ShootoutConsole({
  match,
  home,
  away,
  players,
  kicks,
  run,
  busy,
}: {
  match: Match;
  home: Team;
  away: Team;
  players: Player[];
  kicks: ShootoutKick[];
  run: Runner;
  busy: boolean;
}) {
  const st = shootoutState(match, kicks);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const [first, setFirst] = useState<string>("");
  const [hk, setHk] = useState(match.home_keeper ?? "");
  const [ak, setAk] = useState(match.away_keeper ?? "");
  const [taker, setTaker] = useState("");

  const onPitch = (lineup: string[]) => lineup.map((id) => byId.get(id)).filter((p): p is Player => Boolean(p));
  const keeperSelect = (team: Team, lineup: string[], value: string, set: (v: string) => void) => (
    <label className="block">
      <span className="label">{team.name} goalkeeper</span>
      <select className="input" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">— Pick —</option>
        {onPitch(lineup).map((p) => (
          <option key={p.id} value={p.id}>
            #{p.jersey_no ?? "–"} {p.name}
          </option>
        ))}
      </select>
    </label>
  );

  // ── Setup: who kicks first, goalkeepers ──
  if (!match.shootout_first) {
    return (
      <div className="panel space-y-4 border-gold-accent/50 p-5">
        <div>
          <h2 className="display text-2xl font-bold uppercase text-amber-200">Penalty shoot-out</h2>
          <p className="text-sm text-steel-300">
            {SHOOTOUT_ROUNDS} kicks each, then sudden death. Only the {match.home_lineup.length} + {match.away_lineup.length} players on the pitch at
            the final whistle can kick (substituted, benched and sent-off players are excluded).
          </p>
        </div>
        <div>
          <span className="label">Who kicks first? (after the coin toss)</span>
          <div className="grid grid-cols-2 gap-2">
            {[home, away].map((t) => (
              <button key={t.id} onClick={() => setFirst(t.id)} className={cn("btn justify-center gap-2 py-3", first === t.id && "border-cyan-accent bg-cyan-accent/15")}>
                <TeamBadge team={t} size={22} /> {t.name}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {keeperSelect(home, match.home_lineup, hk, setHk)}
          {keeperSelect(away, match.away_lineup, ak, setAk)}
        </div>
        <button
          className="btn btn-gold w-full justify-center py-3"
          disabled={busy || !first || !hk || !ak}
          onClick={() => run({ action: "shootout_setup", matchId: match.id, firstTeamId: first, homeKeeperId: hk, awayKeeperId: ak }, "Shoot-out ready.")}
        >
          <Play size={16} /> Start the shoot-out
        </button>
      </div>
    );
  }

  const nextTeam = st.next === home.id ? home : st.next === away.id ? away : null;
  const nextSide = nextTeam?.id === home.id ? "home" : "away";
  const nextLineup = nextSide === "home" ? match.home_lineup : match.away_lineup;
  const keeperId = nextSide === "home" ? match.away_keeper : match.home_keeper;
  const keeper = keeperId ? byId.get(keeperId) : undefined;
  const { eligible, done } = eligibleTakers(nextLineup, kicks, nextTeam?.id ?? null);
  const winner = st.winner === home.id ? home : st.winner === away.id ? away : null;

  const kick = async (result: "SCORED" | "SAVED" | "MISSED") => {
    if (!taker) return;
    const ok = await run({ action: "shootout_kick", matchId: match.id, takerId: taker, result, keeperId: keeperId ?? null });
    if (ok) setTaker("");
  };

  return (
    <div className="panel space-y-4 border-gold-accent/50 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="display text-2xl font-bold uppercase text-amber-200">Penalty shoot-out</h2>
        <button className="btn ml-auto text-xs" disabled={busy || kicks.length === 0} onClick={() => run({ action: "shootout_undo", matchId: match.id }, "Last kick removed.")}>
          <Undo2 size={14} /> Undo last kick
        </button>
      </div>

      <Scoreboard match={match} home={home} away={away} kicks={kicks} />

      {winner ? (
        <div className="space-y-3 rounded-xl border border-live/50 bg-live/10 p-4 text-center">
          <div className="display text-2xl font-extrabold uppercase text-green-200">
            {winner.name} win {Math.max(st.home, st.away)}–{Math.min(st.home, st.away)} on penalties
          </div>
          <button
            className="btn btn-success mx-auto justify-center px-6 py-3"
            disabled={busy}
            onClick={() => run({ action: "shootout_finish", matchId: match.id }, `${winner.name} win the shoot-out. Result saved.`)}
          >
            <Flag size={16} /> Confirm result &amp; full-time
          </button>
          <p className="text-[11px] text-steel-400">The winner moves into the next fixture automatically.</p>
        </div>
      ) : nextTeam ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-steel-300">Kick {kicks.length + 1}:</span>
            <TeamBadge team={nextTeam} size={22} />
            <span className="font-bold text-white">{nextTeam.name}</span>
            <span className="ml-auto flex items-center gap-1.5 text-xs text-steel-300">
              <Hand size={13} /> In goal:
              <select
                className="input w-auto py-1 text-xs"
                value={keeperId ?? ""}
                onChange={(e) =>
                  run({ action: "shootout_setup", matchId: match.id, [nextSide === "home" ? "awayKeeperId" : "homeKeeperId"]: e.target.value }, "Goalkeeper changed.")
                }
              >
                {onPitch(nextSide === "home" ? match.away_lineup : match.home_lineup).map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.jersey_no ?? "–"} {p.name}
                  </option>
                ))}
              </select>
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {onPitch(nextLineup).map((p) => {
              const used = done.has(p.id) && !eligible.includes(p.id);
              return (
                <button
                  key={p.id}
                  disabled={busy || used}
                  onClick={() => setTaker(p.id)}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition disabled:opacity-35",
                    taker === p.id ? "border-cyan-accent bg-cyan-accent/15 ring-2 ring-cyan-accent/60" : "border-steel-500/60 bg-navy-800/70 hover:border-cyan-accent",
                  )}
                  title={used ? "Already kicked. Everyone else must kick first." : undefined}
                >
                  <PlayerAvatar p={p} size={34} />
                  <span className="num display flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-abyss text-lg font-extrabold text-white">{p.jersey_no ?? "–"}</span>
                  <span className="min-w-0 truncate text-sm font-semibold text-white">{p.nickname || p.name}</span>
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button className="btn btn-success justify-center py-3 text-base font-bold" disabled={busy || !taker} onClick={() => void kick("SCORED")}>
              Scored
            </button>
            <button className="btn btn-gold justify-center py-3 text-base font-bold" disabled={busy || !taker || !keeper} onClick={() => void kick("SAVED")}>
              Saved{keeper ? ` (${keeper.nickname || keeper.name.split(" ")[0]})` : ""}
            </button>
            <button className="btn btn-danger justify-center py-3 text-base font-bold" disabled={busy || !taker} onClick={() => void kick("MISSED")}>
              Missed
            </button>
          </div>
          <p className="text-[11px] text-steel-400">
            Tap the kicker, then the result. Greyed-out players have already kicked; they can kick again once every team-mate on the pitch has.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** Read-only result for a finished match that had a shoot-out. */
export function ShootoutSummary({ match, home, away, kicks }: { match: Match; home: Team; away: Team; kicks: ShootoutKick[] }) {
  const sorted = [...kicks].sort((a, b) => a.seq - b.seq);
  return (
    <div className="panel space-y-3 p-4">
      <div className="panel-title text-xs">Penalty shoot-out</div>
      <Scoreboard match={match} home={home} away={away} kicks={kicks} />
      <ol className="grid gap-1 text-sm sm:grid-cols-2">
        {sorted.map((k) => (
          <li key={k.id} className="flex items-center gap-2 rounded-md bg-navy-950/40 px-2.5 py-1">
            <span className="num w-5 text-xs text-steel-500">{k.seq}</span>
            <span className={cn("font-bold", k.result === "SCORED" ? "text-green-300" : "text-rose-300")}>{k.result === "SCORED" ? "✓" : "✕"}</span>
            <span className="min-w-0 flex-1 truncate text-white">{k.taker_name}</span>
            <span className="text-[11px] text-steel-400">{k.team_id === home.id ? home.short_code : away.short_code}</span>
            {k.result === "SAVED" && <span className="text-[11px] text-amber-200">saved by {k.keeper_name}</span>}
            {k.result === "MISSED" && <span className="text-[11px] text-rose-200">missed</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

