"use client";

import { ArrowDownLeft, ArrowUpRight, CircleSlash, Hand, Flag, Goal, MessageSquare, Repeat, Square, Timer, Whistle } from "lucide-react";
import { createContext, useContext } from "react";
import { TeamBadge } from "@/components/ui/TeamBadge";
import { cn } from "@/lib/format";
import type { Player, Team } from "@/lib/types";
import {
  elapsedSec,
  eventMinuteLabel,
  minuteLabel,
  mmss,
  statusLabel,
  TIER_STYLE,
  type Match,
  type MatchEvent,
} from "@/lib/tournament";

// ───────────────────────────── roster (jersey numbers, captains) ─────────────────────────────

export interface Roster {
  playerById: Map<string, Player>;
  captainIds: Set<string>;
}
export const RosterContext = createContext<Roster>({ playerById: new Map(), captainIds: new Set() });
export const useRoster = () => useContext(RosterContext);

/** "#10 Full Name (Nick)" for selects and plain text. */
export function playerLabel(p: Pick<Player, "name" | "jersey_no" | "nickname"> | null | undefined, fallback = "Player"): string {
  if (!p) return fallback;
  const nick = p.nickname && !p.name.toLowerCase().startsWith(p.nickname.toLowerCase()) ? ` (${p.nickname})` : "";
  return `${p.jersey_no != null ? `#${p.jersey_no} ` : ""}${p.name}${nick}`;
}

/** Nickname shown next to a full name, when it adds something. */
export function Nick({ p, className }: { p: Pick<Player, "name" | "nickname">; className?: string }) {
  if (!p.nickname || p.name.toLowerCase() === p.nickname.toLowerCase()) return null;
  return <span className={cn("text-steel-400", className)}>“{p.nickname}”</span>;
}

export function JerseyNo({ n, className }: { n: number | null | undefined; className?: string }) {
  return (
    <span
      className={cn(
        "num inline-flex h-6 min-w-[1.75rem] shrink-0 items-center justify-center rounded-md border border-steel-500/50 bg-navy-950/70 px-1 text-xs font-bold text-white",
        n == null && "border-dashed text-steel-500",
        className,
      )}
      title={n == null ? "No jersey number yet" : `Jersey #${n}`}
    >
      {n ?? "–"}
    </span>
  );
}

/** Player photo (copied from the auction site), or initials when there isn't one. */
export function PlayerAvatar({ p, size = 32, className }: { p: Pick<Player, "name" | "photo_url"> | undefined; size?: number; className?: string }) {
  const initials = (p?.name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return p?.photo_url ? (
    // eslint-disable-next-line @next/next/no-img-element -- small static photos from /public/players
    <img
      src={p.photo_url}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className={cn("shrink-0 rounded-full border border-steel-500/50 bg-navy-950 object-cover", className)}
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full border border-steel-500/50 bg-navy-800 font-bold text-steel-300", className)}
      style={{ width: size, height: size, fontSize: Math.max(9, size * 0.36) }}
      aria-hidden
    >
      {initials}
    </span>
  );
}

export function CaptainBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn("inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-gold-accent text-[9px] font-extrabold text-navy-950", className)}
      title="Captain"
    >
      C
    </span>
  );
}

/** Name with captain mark, looked up from the roster. */
export function PlayerName({ id, name, withNo }: { id: string | null; name: string | null; withNo?: boolean }) {
  const { playerById, captainIds } = useRoster();
  const p = id ? playerById.get(id) : undefined;
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      {withNo && p?.jersey_no != null && <span className="num text-steel-400">#{p.jersey_no}</span>}
      <span className="truncate">{p?.name ?? name ?? "Player"}</span>
      {id && captainIds.has(id) && <CaptainBadge />}
    </span>
  );
}

export function TierChip({ tier, className }: { tier: string; className?: string }) {
  const key = (tier || "").trim().toUpperCase();
  const s = TIER_STYLE[key];
  return (
    <span className={cn("chip min-w-[1.9rem] justify-center px-1.5", s?.cls, className)} title={s?.label ?? "Tier"}>
      {key || "—"}
    </span>
  );
}

export function TeamLine({
  team,
  fallback,
  size = 28,
  className,
  reverse,
  nameClass,
}: {
  team: Team | null | undefined;
  fallback?: string;
  size?: number;
  className?: string;
  reverse?: boolean;
  nameClass?: string;
}) {
  return (
    <span className={cn("flex min-w-0 items-center gap-2", reverse && "flex-row-reverse text-right", className)}>
      {team ? (
        <TeamBadge team={team} size={size} />
      ) : (
        <span
          className="inline-flex shrink-0 items-center justify-center rounded-[22%] border border-dashed border-steel-500/60 text-[10px] font-bold text-steel-400"
          style={{ width: size, height: size }}
        >
          ?
        </span>
      )}
      <span className={cn("min-w-0 truncate font-semibold", team ? "text-white" : "italic text-steel-400", nameClass)}>
        {team?.name ?? fallback ?? "TBD"}
      </span>
    </span>
  );
}

export function StatusPill({ match, className }: { match: Match; className?: string }) {
  const live = match.status === "live";
  const brk = match.status === "break";
  const done = match.status === "finished";
  return (
    <span
      className={cn(
        "chip",
        live && "border-live/50 bg-live/15 text-green-200",
        brk && "border-amber-400/50 bg-amber-400/10 text-amber-200",
        done && "border-steel-500/50 bg-steel-600/30 text-steel-200",
        match.status === "postponed" && "border-danger/50 bg-danger/10 text-rose-200",
        className,
      )}
    >
      {live && <span className="live-dot h-1.5 w-1.5 rounded-full bg-live" />}
      {live ? "Live" : statusLabel(match)}
    </span>
  );
}

/** Running match clock: big mm:ss plus football minute (e.g. 20+2'). */
export function MatchClock({ match, now, big }: { match: Match; now: number; big?: boolean }) {
  if (match.status === "scheduled" || match.status === "postponed") return null;
  const sec = now ? elapsedSec(match, now) : match.clock_base_sec;
  const penalties = match.period === 5;
  return (
    <div className="flex flex-col items-center gap-1">
      {!penalties && (
        <div
          className={cn(
            "num display font-bold tracking-wider",
            big ? "text-3xl sm:text-4xl" : "text-xl",
            match.clock_running ? "text-cyan-accent" : "text-steel-300",
          )}
          aria-live="off"
        >
          {mmss(sec)}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <StatusPill match={match} />
        {match.status === "live" && !penalties && (
          <span className="chip border-cyan-accent/40 bg-cyan-accent/10 text-cyan-200">
            <Timer size={11} /> {minuteLabel(match, match.period, sec)}
          </span>
        )}
        {match.status === "live" && !match.clock_running && !penalties && (
          <span className="chip border-amber-400/50 text-amber-200">Clock paused</span>
        )}
        {match.added_minutes > 0 && match.status === "live" && (
          <span className="chip border-gold-accent/60 bg-gold-accent/15 text-amber-200">+{match.added_minutes} added</span>
        )}
      </div>
    </div>
  );
}

export function Countdown({ to, now }: { to: string; now: number }) {
  if (!now) return <span className="num">--:--:--</span>;
  const diff = Math.floor((new Date(to).getTime() - now) / 1000);
  if (diff <= 0) return <span className="text-amber-200">Kick-off due</span>;
  const d = Math.floor(diff / 86400);
  const h = Math.floor((diff % 86400) / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  const cell = (v: number, l: string) => (
    <span className="flex flex-col items-center">
      <span className="num display text-3xl font-bold text-white sm:text-4xl">{String(v).padStart(2, "0")}</span>
      <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-steel-400">{l}</span>
    </span>
  );
  return (
    <span className="flex items-start gap-3 sm:gap-5">
      {d > 0 && cell(d, "days")}
      {cell(h, "hrs")}
      {cell(m, "min")}
      {cell(s, "sec")}
    </span>
  );
}

export function ScoreBox({ match, size = "md" }: { match: Match; size?: "sm" | "md" | "xl" }) {
  const played = match.status !== "scheduled" && match.status !== "postponed";
  const pens = match.home_pens != null && match.away_pens != null && (match.period === 5 || match.status === "finished");
  const cls = size === "xl" ? "text-6xl sm:text-7xl" : size === "md" ? "text-3xl" : "text-lg";
  return (
    <div className="flex flex-col items-center">
      <div className={cn("num display flex items-center gap-2 font-extrabold leading-none text-white", cls)}>
        {played ? (
          <>
            <span>{match.home_score}</span>
            <span className="text-steel-500">–</span>
            <span>{match.away_score}</span>
          </>
        ) : (
          <span className="text-steel-400" style={{ fontSize: "0.6em" }}>
            VS
          </span>
        )}
      </div>
      {pens && (
        <div className="num mt-1 text-xs font-semibold text-amber-200">
          ({match.home_pens} – {match.away_pens} pens)
        </div>
      )}
    </div>
  );
}

const EVENT_META: Record<string, { label: string; icon: React.ReactNode; tone: string }> = {
  GOAL: { label: "Goal", icon: <Goal size={14} />, tone: "text-green-300" },
  PENALTY_GOAL: { label: "Penalty goal", icon: <Goal size={14} />, tone: "text-green-300" },
  OWN_GOAL: { label: "Own goal", icon: <Goal size={14} />, tone: "text-rose-300" },
  PENALTY_MISSED: { label: "Penalty missed", icon: <CircleSlash size={14} />, tone: "text-rose-300" },
  PENALTY_SAVED: { label: "Penalty saved", icon: <Hand size={14} />, tone: "text-amber-200" },
  YELLOW: { label: "Yellow card", icon: <Square size={13} fill="#facc15" stroke="#facc15" />, tone: "text-yellow-300" },
  RED: { label: "Red card", icon: <Square size={13} fill="#ef4444" stroke="#ef4444" />, tone: "text-rose-300" },
  SUB: { label: "Substitution", icon: <Repeat size={14} />, tone: "text-cyan-200" },
  KICKOFF: { label: "Kick-off", icon: <Whistle size={14} />, tone: "text-steel-300" },
  PERIOD_END: { label: "Whistle", icon: <Whistle size={14} />, tone: "text-steel-300" },
  PERIOD_START: { label: "Whistle", icon: <Whistle size={14} />, tone: "text-steel-300" },
  FULL_TIME: { label: "Full-time", icon: <Flag size={14} />, tone: "text-white" },
  PENALTIES: { label: "Penalties", icon: <Goal size={14} />, tone: "text-amber-200" },
  NOTE: { label: "Update", icon: <MessageSquare size={14} />, tone: "text-steel-200" },
};

export function eventMeta(type: string) {
  return EVENT_META[type] ?? EVENT_META.NOTE;
}

/** One line describing an event (used in timelines and feeds). */
export function EventText({ e }: { e: MatchEvent }) {
  if (e.type === "SUB") {
    return (
      <span className="min-w-0">
        <span className="inline-flex items-center gap-0.5 text-green-300">
          <ArrowUpRight size={12} />
          <PlayerName id={e.player_id} name={e.player_name} withNo />
        </span>{" "}
        <span className="inline-flex items-center gap-0.5 text-rose-300/90">
          <ArrowDownLeft size={12} />
          <PlayerName id={e.related_player_id} name={e.related_player_name} withNo />
        </span>
      </span>
    );
  }
  if (e.type === "GOAL" || e.type === "PENALTY_GOAL" || e.type === "OWN_GOAL") {
    return (
      <span className="min-w-0">
        <span className="font-semibold text-white">{e.player_id ? <PlayerName id={e.player_id} name={e.player_name} withNo /> : "Goal"}</span>
        {e.type === "PENALTY_GOAL" && <span className="text-steel-400"> (pen)</span>}
        {e.type === "PENALTY_GOAL" && e.conceded_by_id && (
          <span className="text-steel-400">
            {" "}
            · conceded by <PlayerName id={e.conceded_by_id} name={e.conceded_by_name ?? null} withNo />
          </span>
        )}
        {e.type === "OWN_GOAL" && <span className="text-rose-300"> (o.g.)</span>}
        {e.related_player_id && (
          <span className="text-steel-400">
            {" "}
            · assist <PlayerName id={e.related_player_id} name={e.related_player_name} withNo />
          </span>
        )}
        {e.note && <span className="text-steel-400"> · {e.note}</span>}
      </span>
    );
  }
  if (e.type === "PENALTY_MISSED" || e.type === "PENALTY_SAVED") {
    return (
      <span className="min-w-0">
        <span className="font-semibold text-white">
          <PlayerName id={e.player_id} name={e.player_name} withNo />
        </span>
        <span className="text-steel-300">{e.type === "PENALTY_SAVED" ? " · saved by " : " · missed"}</span>
        {e.type === "PENALTY_SAVED" && <PlayerName id={e.related_player_id} name={e.related_player_name} withNo />}
        {e.conceded_by_id && (
          <span className="text-steel-400">
            {" "}
            · conceded by <PlayerName id={e.conceded_by_id} name={e.conceded_by_name ?? null} withNo />
          </span>
        )}
      </span>
    );
  }
  if (e.type === "YELLOW" || e.type === "RED") {
    return (
      <span className="min-w-0">
        <span className="font-semibold text-white">
          <PlayerName id={e.player_id} name={e.player_name} withNo />
        </span>
        {e.note && <span className="text-steel-400"> · {e.note}</span>}
      </span>
    );
  }
  return <span className="min-w-0 text-steel-200">{e.note || eventMeta(e.type).label}</span>;
}

export function EventMinute({ match, e, className }: { match: Match; e: MatchEvent; className?: string }) {
  const label = eventMinuteLabel(match, e);
  if (!label) return null;
  return <span className={cn("num shrink-0 text-xs font-bold text-cyan-accent", className)}>{label}</span>;
}

export function kickoffDay(iso: string | null): string {
  if (!iso) return "Date to be confirmed";
  return new Date(iso).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
}

export function kickoffTime(iso: string | null): string {
  if (!iso) return "TBC";
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
