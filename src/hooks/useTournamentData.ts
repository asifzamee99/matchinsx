"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { getBrowserSupabase } from "@/lib/supabase-browser";
import { brandTeam } from "@/lib/brand";
import type { Player, Team } from "@/lib/types";
import type { ConnectionStatus } from "./useAuctionData";
import { clinchStatus, computeTable, groupStageComplete, type Match, type MatchEvent, type ShootoutKick } from "@/lib/tournament";

export interface UndoPoint {
  id: number;
  match_id: string;
  label: string;
  created_at: string;
}

/** A change shown on screen before the server confirms it (control panel only). */
export interface Overlay {
  id: number;
  /** Highest saved event id when the overlay was made: a newer saved twin replaces the temporary event. */
  baseMaxId?: number;
  match?: { id: string; fn: (m: Match) => Match };
  events?: MatchEvent[];
}

export interface TournamentData {
  teams: Team[];
  players: Player[];
  matches: Match[];
  events: MatchEvent[];
  /** Undo history (control panel only). */
  undo: UndoPoint[];
  /** Penalty shoot-out kicks (empty until update-5 SQL is run). */
  kicks: ShootoutKick[];
  status: ConnectionStatus;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /** Instant on-screen updates while a save is in flight. */
  optimistic: { add: (o: Omit<Overlay, "id">) => number; remove: (id: number) => void };
}

function apply<T extends { id: string | number }>(list: T[], p: RealtimePostgresChangesPayload<Record<string, unknown>>): T[] {
  if (p.eventType === "DELETE") {
    const gone = (p.old as { id?: unknown }).id;
    return list.filter((x) => x.id !== gone);
  }
  const row = p.new as unknown as T;
  const i = list.findIndex((x) => x.id === row.id);
  if (i === -1) return [...list, row];
  const next = list.slice();
  next[i] = row;
  return next;
}

const byKickoff = (a: Match, b: Match) =>
  (a.kickoff_at ?? "9999").localeCompare(b.kickoff_at ?? "9999") || a.match_no - b.match_no;

/**
 * Match Centre data: teams + sold players (squads & tiers, straight from the auction) plus
 * fixtures and match events, all kept live with Supabase Realtime. Read-only (anon key).
 */
export function useTournamentData({ withUndo = false }: { withUndo?: boolean } = {}): TournamentData {
  const [teams, setTeams] = useState<Team[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [events, setEvents] = useState<MatchEvent[]>([]);
  const [undo, setUndo] = useState<UndoPoint[]>([]);
  const [kicks, setKicks] = useState<ShootoutKick[]>([]);
  const [kicksOk, setKicksOk] = useState(false);
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const overlaySeq = useRef(0);
  const maxEventId = useRef(0);
  useEffect(() => {
    maxEventId.current = events.reduce((mx, e) => (e.id > mx ? e.id : mx), 0);
  }, [events]);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const wasLive = useRef(false);

  const refresh = useCallback(async () => {
    const sb = getBrowserSupabase();
    if (!sb) return;
    const [t, p, m, e, u, k] = await Promise.all([
      sb.from("teams").select("*").order("sort_order"),
      sb.from("players").select("*").eq("status", "sold").order("name"),
      sb.from("matches").select("*"),
      sb.from("match_events").select("*").order("id"),
      withUndo
        ? sb.from("match_undo").select("id,match_id,label,created_at").order("id")
        : Promise.resolve({ data: [] as UndoPoint[], error: null }),
      sb.from("shootout_kicks").select("*").order("seq"),
    ]);
    const err = t.error ?? p.error ?? m.error ?? e.error;
    if (err) {
      setError(err.message);
    } else {
      setError(null);
      setTeams(((t.data ?? []) as Team[]).map(brandTeam));
      setPlayers((p.data ?? []) as Player[]);
      setMatches(((m.data ?? []) as Match[]).sort(byKickoff));
      setEvents((e.data ?? []) as MatchEvent[]);
      // Undo history needs supabase/update-2-…sql; without it the rest still works.
      setUndo(u.error ? [] : ((u.data ?? []) as UndoPoint[]));
      setKicks(k.error ? [] : ((k.data ?? []) as ShootoutKick[]));
      setKicksOk(!k.error);
    }
    setLoading(false);
  }, [withUndo]);

  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time config check
      setStatus("unconfigured");
      setLoading(false);
      return;
    }
    void refresh();
    const channel = sb
      .channel("tournament-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "matches" }, (p) =>
        setMatches((prev) => apply<Match>(prev, p).sort(byKickoff)),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "match_events" }, (p) =>
        setEvents((prev) => apply<MatchEvent>(prev, p).sort((a, b) => a.id - b.id)),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "teams" }, (p) =>
        setTeams((prev) =>
          apply<Team>(prev, p)
            .map(brandTeam)
            .sort((a, b) => a.sort_order - b.sort_order),
        ),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "players" }, (p) =>
        setPlayers((prev) => apply<Player>(prev, p).filter((x) => x.status === "sold")),
      );
    // Only the control panel listens to undo history (the table arrives with update-2.sql).
    const live = withUndo
      ? channel
      .on("postgres_changes", { event: "*", schema: "public", table: "match_undo" }, (p) => {
        setUndo((prev) =>
          apply<UndoPoint>(
            prev,
            p.eventType === "DELETE" ? p : ({ ...p, new: { ...(p.new as object), match_row: undefined, events: undefined } } as typeof p),
          ).sort((a, b) => a.id - b.id),
        );
      })
      : channel;
    live.subscribe((s) => {
        if (s === "SUBSCRIBED") {
          if (wasLive.current) void refresh();
          wasLive.current = true;
          setStatus("live");
        } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
          setStatus("reconnecting");
        } else if (s === "CLOSED") {
          setStatus("offline");
        }
      });

    const onVisible = () => document.visibilityState === "visible" && void refresh();
    const onOnline = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("inx-admin-mutated", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("inx-admin-mutated", onOnline);
      void sb.removeChannel(channel);
    };
  }, [refresh, withUndo]);

  // Shoot-out kicks live on their own channel, opened only once the table is known to exist
  useEffect(() => {
    const sb = getBrowserSupabase();
    if (!sb || !kicksOk) return;
    const ch = sb
      .channel("tournament-kicks")
      .on("postgres_changes", { event: "*", schema: "public", table: "shootout_kicks" }, (p) =>
        setKicks((prev) => apply<ShootoutKick>(prev, p).sort((a, b) => a.match_id.localeCompare(b.match_id) || a.seq - b.seq)),
      )
      .subscribe();
    return () => {
      void sb.removeChannel(ch);
    };
  }, [kicksOk]);

  const optimistic = useMemo(
    () => ({
      add: (o: Omit<Overlay, "id">) => {
        const id = ++overlaySeq.current;
        setOverlays((prev) => [...prev, { ...o, id, baseMaxId: maxEventId.current }]);
        return id;
      },
      remove: (id: number) => setOverlays((prev) => prev.filter((o) => o.id !== id)),
    }),
    [],
  );
  // Pending changes drawn on top of the confirmed data, in the order they were made
  const matchesView = useMemo(
    () =>
      overlays.length
        ? matches.map((m) => overlays.reduce((acc, o) => (o.match && o.match.id === acc.id ? o.match.fn(acc) : acc), m))
        : matches,
    [matches, overlays],
  );
  const eventsView = useMemo(() => {
    if (!overlays.some((o) => o.events?.length)) return events;
    const used = new Set<number>();
    const extra = overlays.flatMap((o) =>
      (o.events ?? []).filter((t) => {
        const twin = events.find(
          (e) => e.id > (o.baseMaxId ?? 0) && !used.has(e.id) && e.match_id === t.match_id && e.type === t.type && e.team_id === t.team_id && e.player_id === t.player_id,
        );
        if (twin) used.add(twin.id);
        return !twin;
      }),
    );
    return extra.length ? [...events, ...extra] : events;
  }, [events, overlays]);

  return { teams, players, matches: matchesView, events: eventsView, undo, kicks, status, loading, error, refresh, optimistic };
}

/** Derived lookups shared by the public dashboard and the control panel. */
export function useTournamentStats(d: Pick<TournamentData, "teams" | "players" | "matches" | "events"> & { kicks?: ShootoutKick[] }) {
  const { teams, players, matches, events } = d;
  const allKicks = d.kicks;
  return useMemo(() => {
    const teamById = new Map(teams.map((t) => [t.id, t]));
    const playerById = new Map(players.map((p) => [p.id, p]));
    const eventsByMatch = new Map<string, MatchEvent[]>();
    for (const e of events) {
      const list = eventsByMatch.get(e.match_id) ?? [];
      list.push(e);
      eventsByMatch.set(e.match_id, list);
    }
    const active = matches.filter((m) => m.status === "live" || m.status === "break");
    const upcoming = matches.filter((m) => m.status === "scheduled");
    const finished = matches.filter((m) => m.status === "finished");
    const { rows: standings, ties } = computeTable(teams, matches);
    const groupComplete = groupStageComplete(matches);
    const groupLeft = matches.filter((m) => m.stage === "Group" && m.status !== "finished").length;
    const clinch = clinchStatus(teams, matches);
    const kicksByMatch = new Map<string, ShootoutKick[]>();
    for (const k of allKicks ?? []) kicksByMatch.set(k.match_id, [...(kicksByMatch.get(k.match_id) ?? []), k]);
    const captainIds = new Set(teams.map((t) => t.captain_id).filter((x): x is string => Boolean(x)));

    const scorers = new Map<string, { id: string; name: string; teamId: string | null; goals: number }>();
    for (const e of events) {
      if ((e.type !== "GOAL" && e.type !== "PENALTY_GOAL") || !e.player_id) continue;
      const row = scorers.get(e.player_id) ?? {
        id: e.player_id,
        name: e.player_name ?? playerById.get(e.player_id)?.name ?? "Player",
        teamId: playerById.get(e.player_id)?.team_id ?? e.team_id,
        goals: 0,
      };
      row.goals++;
      scorers.set(e.player_id, row);
    }
    const topScorers = [...scorers.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name));
    const totalGoals = finished.concat(active).reduce((s, m) => s + m.home_score + m.away_score, 0);

    return { teamById, playerById, captainIds, eventsByMatch, active, upcoming, finished, standings, ties, groupComplete, groupLeft, clinch, kicksByMatch, topScorers, totalGoals };
  }, [teams, players, matches, events, allKicks]);
}

export type TournamentStats = ReturnType<typeof useTournamentStats>;

/**
 * Current time, re-rendered every `ms` so running clocks and countdowns tick.
 * Returns 0 during server rendering (callers show a placeholder until hydrated).
 */
export function useNow(ms = 1000): number {
  const subscribe = useCallback(
    (cb: () => void) => {
      const t = window.setInterval(cb, ms);
      return () => window.clearInterval(t);
    },
    [ms],
  );
  return useSyncExternalStore(subscribe, nowSnapshot(ms), serverNow);
}

const serverNow = () => 0;
/** Snapshot rounded to the tick so React sees a stable value between ticks. */
function nowSnapshot(ms: number) {
  return () => Math.floor(Date.now() / ms) * ms;
}
