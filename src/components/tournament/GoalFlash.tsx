"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { TeamBadge } from "@/components/ui/TeamBadge";
import { playRecord } from "@/lib/sounds";
import type { Player, Team } from "@/lib/types";
import { eventMinuteLabel, type Match, type MatchEvent } from "@/lib/tournament";
import { PlayerAvatar, useRoster } from "./parts";

const GOALS = new Set(["GOAL", "PENALTY_GOAL", "OWN_GOAL"]);
const MAX_AGE_MS = 3 * 60 * 1000;

/** Full-width "GOAL!" moment when a new goal arrives after the page loaded (never replays old ones). */
export function GoalFlash({
  events,
  matches,
  teamById,
  ready,
}: {
  events: MatchEvent[];
  matches: Match[];
  teamById: Map<string, Team>;
  ready: boolean;
}) {
  const [goal, setGoal] = useState<MatchEvent | null>(null);
  const lastSeen = useRef<number | null>(null);
  const reduce = useReducedMotion();
  const { playerById } = useRoster();

  useEffect(() => {
    if (!ready) return;
    const maxId = events.reduce((m, e) => Math.max(m, e.id), 0);
    if (lastSeen.current === null) {
      lastSeen.current = maxId;
      return;
    }
    const fresh = events.filter((e) => e.id > (lastSeen.current ?? 0) && GOALS.has(e.type));
    lastSeen.current = Math.max(lastSeen.current, maxId);
    const latest = fresh[fresh.length - 1];
    if (!latest || Date.now() - new Date(latest.created_at).getTime() > MAX_AGE_MS) return;
    setGoal(latest);
    playRecord();
  }, [events, ready]);

  useEffect(() => {
    if (!goal) return;
    const t = window.setTimeout(() => setGoal(null), 9000);
    return () => window.clearTimeout(t);
  }, [goal]);

  const match = goal ? matches.find((m) => m.id === goal.match_id) : undefined;
  const team = goal?.team_id ? teamById.get(goal.team_id) : undefined;
  const home = match?.home_team_id ? teamById.get(match.home_team_id) : undefined;
  const away = match?.away_team_id ? teamById.get(match.away_team_id) : undefined;
  const scorer = goal?.player_id ? playerById.get(goal.player_id) : undefined;
  const assist = goal?.type === "GOAL" && goal.related_player_id ? playerById.get(goal.related_player_id) : undefined;
  const scorerTeam = scorer?.team_id ? teamById.get(scorer.team_id) : team;
  const glow = team?.dark ? "#cbd6e8" : team?.fill ?? "#22c55e";
  const label = goal?.type === "OWN_GOAL" ? "Own goal" : goal?.type === "PENALTY_GOAL" ? "Penalty goal" : "Goal!";

  return (
    <AnimatePresence>
      {goal && match && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-abyss/80 p-3 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setGoal(null)}
          role="status"
          aria-live="assertive"
        >
          <motion.div
            className="panel relative w-full max-w-3xl overflow-hidden p-5 text-center sm:p-8"
            initial={{ scale: reduce ? 1 : 0.85, y: reduce ? 0 : 30 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: reduce ? 1 : 0.95, opacity: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 22 }}
            style={{ borderColor: `${glow}aa`, boxShadow: `0 0 0 2px ${glow}55, 0 30px 120px -20px ${glow}88` }}
          >
            <div className="pointer-events-none absolute inset-0 opacity-50" style={{ background: `radial-gradient(600px 300px at 50% 0%, ${glow}55, transparent 70%)` }} />
            <div className="relative space-y-5">
              {/* Team + GOAL! + minute */}
              <div className="flex items-center justify-center gap-4">
                {team && <TeamBadge team={team} size={72} />}
                <div>
                  <div className={`display text-6xl font-extrabold uppercase italic leading-none tracking-wide sm:text-8xl ${goal.type === "OWN_GOAL" ? "text-rose-300" : "text-green-300"}`}>
                    {label}
                  </div>
                  <div className="mt-1 text-sm font-semibold uppercase tracking-[0.25em] text-steel-300">
                    {team?.name}
                    <span className="num ml-3 rounded-md bg-cyan-accent/15 px-2 py-0.5 text-lg tracking-normal text-cyan-200">{eventMinuteLabel(match, goal)}</span>
                  </div>
                </div>
              </div>

              {/* Scorer + assist */}
              <div className="flex flex-col items-center justify-center gap-6 sm:flex-row sm:items-end">
                <PersonCard p={scorer} fallback={goal.player_name ?? "Scorer unknown"} role={goal.type === "OWN_GOAL" ? `Own goal · ${scorerTeam?.name ?? ""}` : "Scorer"} size={180} accent={glow} />
                {assist && <PersonCard p={assist} fallback={assist.name} role="Assist" size={110} accent={glow} />}
              </div>

              {/* Score line */}
              <div className="flex items-center justify-center gap-3 sm:gap-5">
                {home && <TeamBadge team={home} size={44} />}
                <span className="display hidden text-xl font-bold uppercase text-white sm:inline">{home?.short_code}</span>
                <span className="num display text-5xl font-extrabold text-white sm:text-6xl">
                  {match.home_score} <span className="text-steel-500">–</span> {match.away_score}
                </span>
                <span className="display hidden text-xl font-bold uppercase text-white sm:inline">{away?.short_code}</span>
                {away && <TeamBadge team={away} size={44} />}
              </div>
              <div className="text-[11px] uppercase tracking-[0.2em] text-steel-500">Tap anywhere to close</div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function PersonCard({ p, fallback, role, size, accent }: { p: Player | undefined; fallback: string; role: string; size: number; accent: string }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="rounded-full p-1" style={{ background: `linear-gradient(135deg, ${accent}, transparent)` }}>
        <PlayerAvatar p={p} size={size} className="border-2 border-abyss" />
      </div>
      <div className="text-[11px] font-semibold uppercase tracking-[0.25em] text-steel-400">{role}</div>
      <div className="flex items-baseline gap-2">
        {p?.jersey_no != null && <span className="num display text-2xl font-extrabold text-cyan-accent">#{p.jersey_no}</span>}
        <span className={`display font-bold uppercase leading-tight text-white ${size > 150 ? "text-3xl sm:text-4xl" : "text-xl"}`}>{p?.nickname || p?.name || fallback}</span>
      </div>
      {p?.nickname && <div className="-mt-1 text-xs text-steel-400">{p.name}</div>}
    </div>
  );
}
