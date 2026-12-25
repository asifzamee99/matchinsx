"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState } from "react";
import { CalendarDays, Download, Eye, ListOrdered, LogOut, Plus, RefreshCw, RotateCcw, Shirt, Wand2 } from "lucide-react";
import { exportJson, exportWorkbook } from "@/lib/exportLog";
import { adminFetch } from "@/lib/admin-client";
import { cn } from "@/lib/format";
import { useNow, useTournamentData, useTournamentStats, type Overlay } from "@/hooks/useTournamentData";
import { isActive, sideName } from "@/lib/tournament";
import { DataError } from "@/components/ui/DataError";
import { MatchCentreHeader } from "../TournamentDashboard";
import { kickoffDay, kickoffTime, RosterContext, StatusPill } from "../parts";
import { MatchControl } from "./MatchControl";
import { FixtureTools, MatchForm } from "./Forms";
import { ResetTournament, SquadManager, TiebreakManager } from "./Manage";

export type Runner = (body: Record<string, unknown>, okMsg?: string) => Promise<boolean>;
/** Instant action: the screen updates at once (overlay), the save runs in the background, in order. */
export type FastRunner = (body: Record<string, unknown>, opts?: { okMsg?: string; overlay?: Omit<Overlay, "id"> }) => void;

export function ControlPanel({ onLogout }: { onLogout: () => void }) {
  const data = useTournamentData({ withUndo: true });
  const stats = useTournamentStats(data);
  const now = useNow(1000);
  const { teams, players, matches, undo, status, error } = data;
  const [selId, setSelId] = useState<string | null>(null);
  const [mode, setMode] = useState<"match" | "generator" | "new" | "squads" | "table" | "reset">("match");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [pending, setPending] = useState(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((t: { kind: "ok" | "err"; text: string }, ms = 3500) => {
    setToast(t);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), ms);
  }, []);
  const { refresh, optimistic } = data;

  const runFast: FastRunner = useCallback(
    (body, opts = {}) => {
      const overlayId = opts.overlay ? optimistic.add(opts.overlay) : null;
      const pressed = performance.now();
      setPending((n) => n + 1);
      if (opts.okMsg) showToast({ kind: "ok", text: opts.okMsg }, 2000);
      queue.current = queue.current.then(async () => {
        try {
          await adminFetch("/api/tournament", { body: { ...body, ago: Math.round(performance.now() - pressed) }, quiet: true });
        } catch (err) {
          showToast({ kind: "err", text: `Not saved: ${err instanceof Error ? err.message : "connection problem"}. The screen has been corrected.` }, 7000);
        } finally {
          await refresh().catch(() => undefined);
          if (overlayId != null) optimistic.remove(overlayId);
          setPending((n) => n - 1);
        }
      });
    },
    [optimistic, refresh, showToast],
  );

  const selected = matches.find((m) => m.id === selId) ?? stats.active[0] ?? null;

  const run: Runner = useCallback(async (body, okMsg) => {
    setBusy(true);
    const pressed = performance.now();
    try {
      // let any background saves land first so actions reach the server in the order they were pressed
      await queue.current;
      const res = await adminFetch<{ id?: string; synced?: string[] } | null>("/api/tournament", {
        body: { ...body, ago: Math.round(performance.now() - pressed) },
      });
      const synced = res && typeof res === "object" && Array.isArray(res.synced) ? res.synced : [];
      if (body.action === "sync_fixtures") {
        setToast({ kind: "ok", text: synced.length ? `Fixtures updated: ${synced.join(" · ")}` : "Fixtures already match the standings. Nothing to change." });
      } else if (okMsg || synced.length) {
        setToast({ kind: "ok", text: [okMsg, synced.length ? `Fixtures updated: ${synced.join(" · ")}` : ""].filter(Boolean).join(" ") });
      }
      if (res && typeof res === "object" && res.id && body.action === "save_match" && !body.id) {
        setSelId(res.id);
        setMode("match");
      }
      return true;
    } catch (err) {
      setToast({ kind: "err", text: err instanceof Error ? err.message : "Something went wrong." });
      return false;
    } finally {
      setBusy(false);
      window.setTimeout(() => setToast(null), 6000);
    }
  }, []);

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    onLogout();
  }

  const roster = useMemo(() => ({ playerById: stats.playerById, captainIds: stats.captainIds }), [stats.playerById, stats.captainIds]);

  const days = new Map<string, typeof matches>();
  for (const m of matches) days.set(kickoffDay(m.kickoff_at), [...(days.get(kickoffDay(m.kickoff_at)) ?? []), m]);

  return (
    <RosterContext.Provider value={roster}>
    <div className="min-h-screen pb-16">
      <MatchCentreHeader
        status={status}
        right={
          <>
            <span
              className={cn("chip px-2.5 py-1", pending ? "border-amber-400/60 text-amber-200" : "border-live/50 text-green-200")}
              title={pending ? "Changes are saving in the background" : "Everything is saved"}
            >
              {pending ? `Saving… ${pending}` : "All saved ✓"}
            </span>
            <Link href="/tournament" className="btn" target="_blank">
              <Eye size={15} />
              <span className="hidden sm:inline">Public view</span>
            </Link>
            <button className="btn btn-ghost px-2.5" onClick={logout} title="Log out">
              <LogOut size={15} />
            </button>
          </>
        }
      />
      <main className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-3 pt-4 sm:px-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-3">
          <div className="panel p-3">
            <div className="panel-title mb-2 text-xs">Match control</div>
            <div className="grid grid-cols-2 gap-2">
              <button className={cn("btn text-xs", mode === "generator" && "border-cyan-accent")} onClick={() => setMode("generator")}>
                <Wand2 size={14} /> Fixtures
              </button>
              <button className={cn("btn text-xs", mode === "new" && "border-cyan-accent")} onClick={() => setMode("new")}>
                <Plus size={14} /> New match
              </button>
              <button className={cn("btn text-xs", mode === "squads" && "border-cyan-accent")} onClick={() => setMode("squads")}>
                <Shirt size={14} /> Squads
              </button>
              <button className={cn("btn text-xs", mode === "table" && "border-cyan-accent")} onClick={() => setMode("table")}>
                <ListOrdered size={14} /> Table
              </button>
              <button
                className="btn col-span-2 text-xs"
                disabled={busy}
                title="Fill Semi-final / Final slots from the current table and results"
                onClick={() => run({ action: "sync_fixtures" })}
              >
                <RefreshCw size={14} /> Recalculate / sync fixtures
              </button>
              <button
                className="btn btn-primary col-span-2 text-xs"
                title="Download everything: results, full event log, line-ups & minutes, player stats, table, MOTM (Excel)"
                onClick={() =>
                  exportWorkbook(data).then(
                    () => showToast({ kind: "ok", text: "Log exported (Excel)." }),
                    () => showToast({ kind: "err", text: "Export failed. Try again." }),
                  )
                }
              >
                <Download size={14} /> Export log (Excel)
              </button>
              <button className="btn col-span-2 text-xs" title="Raw backup of all tournament data (JSON)" onClick={() => exportJson(data)}>
                <Download size={14} /> Backup (JSON)
              </button>
              <button className={cn("btn col-span-2 text-xs text-rose-200", mode === "reset" && "border-danger")} onClick={() => setMode("reset")}>
                <RotateCcw size={14} /> Reset tournament
              </button>
            </div>
          </div>
          <div className="panel scroll-thin max-h-[70vh] overflow-y-auto p-2">
            {matches.length === 0 && (
              <p className="p-3 text-sm text-steel-400">
                No fixtures yet. Use <strong>Fixtures</strong> to generate the round robin.
              </p>
            )}
            {[...days.entries()].map(([day, list]) => (
              <div key={day} className="mb-2">
                <div className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-steel-500">
                  <CalendarDays size={11} /> {day}
                </div>
                {list.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setSelId(m.id);
                      setMode("match");
                    }}
                    className={cn(
                      "mb-1 flex w-full flex-col gap-1 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors",
                      mode === "match" && selected?.id === m.id ? "border-cyan-accent/70 bg-cyan-accent/10" : "border-transparent hover:bg-navy-800/60",
                      isActive(m) && "border-live/50",
                    )}
                  >
                    <span className="flex items-center justify-between gap-2 text-[11px] text-steel-400">
                      <span>
                        #{m.match_no} · {kickoffTime(m.kickoff_at)}
                      </span>
                      {m.status !== "scheduled" && <StatusPill match={m} className="text-[9px]" />}
                    </span>
                    <span className="truncate font-semibold text-white">
                      {sideName(m, "home", stats.teamById)}{" "}
                      <span className="num text-cyan-accent">
                        {m.status === "scheduled" ? "v" : `${m.home_score}–${m.away_score}`}
                      </span>{" "}
                      {sideName(m, "away", stats.teamById)}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </aside>

        <section className="min-w-0 space-y-4">
          {error && <DataError message={error} />}
          {error?.toLowerCase().includes("matches") && (
            <p className="rounded-lg border border-amber-400/50 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
              Run <code>supabase/tournament.sql</code> once in the Supabase SQL Editor to create the match tables.
            </p>
          )}
          {mode === "generator" && <FixtureTools run={run} busy={busy} hasFixtures={matches.length > 0} />}
          {mode === "new" && (
            <div className="panel p-4">
              <h2 className="display mb-3 text-xl font-bold uppercase text-white">New match</h2>
              <MatchForm teams={teams} run={run} busy={busy} matchNos={matches.map((m) => m.match_no)} />
            </div>
          )}
          {mode === "squads" && <SquadManager teams={teams} players={players} run={run} busy={busy} />}
          {mode === "table" && <TiebreakManager stats={stats} run={run} busy={busy} />}
          {mode === "reset" && <ResetTournament matches={matches} run={run} busy={busy} />}
          {mode === "match" &&
            (selected ? (
              <MatchControl
                key={selected.id}
                match={selected}
                players={players}
                teams={teams}
                stats={stats}
                now={now}
                run={run}
                busy={busy}
                runFast={runFast}
                undo={undo.filter((u) => u.match_id === selected.id)}
                matchNos={matches.map((m) => m.match_no)}
              />
            ) : (
              <div className="panel p-8 text-center text-sm text-steel-400">Pick a match on the left, or generate the fixtures.</div>
            ))}
        </section>
      </main>

      {toast && (
        <div
          role="status"
          className={cn(
            "fixed bottom-4 left-1/2 z-50 w-[min(92vw,28rem)] -translate-x-1/2 rounded-lg border px-4 py-3 text-sm shadow-xl",
            toast.kind === "ok" ? "border-live/50 bg-navy-900 text-green-200" : "border-danger/60 bg-navy-900 text-rose-200",
          )}
        >
          {toast.text}
        </div>
      )}
    </div>
    </RosterContext.Provider>
  );
}
