"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, BarChart3, CalendarDays, Hand, ListOrdered, Radio, Search, Shield, Shirt, Target, Star } from "lucide-react";
import { TeamBadge } from "@/components/ui/TeamBadge";
import { DataError } from "@/components/ui/DataError";
import { SetupNotice } from "@/components/public/SetupNotice";
import { cn } from "@/lib/format";
import { computePlayerStats, positionTokens, type PlayerStat } from "@/lib/stats";
import { useNow, useTournamentData } from "@/hooks/useTournamentData";
import { MatchCentreHeader } from "./TournamentDashboard";
import { CaptainBadge, PlayerAvatar } from "./parts";

type Key = "player" | "apps" | "minutes" | "goals" | "assists" | "ga" | "gpm" | "penConceded" | "penSaved" | "cleanSheets" | "yellows" | "reds" | "motm";

const COLS: { key: Key; label: string; title: string; fmt?: (s: PlayerStat) => string }[] = [
  { key: "apps", label: "Apps", title: "Appearances (started or came on)" },
  { key: "minutes", label: "Min", title: "Minutes played (normal and extra time)" },
  { key: "goals", label: "G", title: "Goals (open play and penalties; not own goals or shoot-outs)" },
  { key: "assists", label: "A", title: "Assists" },
  { key: "ga", label: "G+A", title: "Goals plus assists" },
  { key: "gpm", label: "G/M", title: "Goals per appearance", fmt: (s) => s.gpm.toFixed(2) },
  { key: "penConceded", label: "Pen C", title: "Penalties conceded" },
  { key: "penSaved", label: "Pen S", title: "Penalties saved (in matches; shoot-out saves are listed separately)" },
  { key: "cleanSheets", label: "CS", title: "Clean sheets: goalkeeper of a finished match with no goals conceded" },
  { key: "yellows", label: "YC", title: "Yellow cards" },
  { key: "reds", label: "RC", title: "Red cards" },
  { key: "motm", label: "MOTM", title: "Man of the match awards" },
];

const LEADERS: { key: Key; title: string; icon: ReactNode; unit: string }[] = [
  { key: "goals", title: "Top scorer", icon: <Target size={15} />, unit: "goals" },
  { key: "assists", title: "Top assists", icon: <BarChart3 size={15} />, unit: "assists" },
  { key: "ga", title: "Goals + assists", icon: <BarChart3 size={15} />, unit: "G+A" },
  { key: "minutes", title: "Minutes played", icon: <CalendarDays size={15} />, unit: "min" },
  { key: "cleanSheets", title: "Clean sheets", icon: <Shield size={15} />, unit: "clean sheets" },
  { key: "penSaved", title: "Penalties saved", icon: <Hand size={15} />, unit: "saved" },
  { key: "motm", title: "Man of the match", icon: <Star size={15} />, unit: "awards" },
];

export function StatsBoard() {
  const data = useTournamentData();
  const { teams, players, matches, events, kicks, status, error } = data;
  const now = useNow(5000);
  const stats = useMemo(() => computePlayerStats(teams, players, matches, events, kicks, now), [teams, players, matches, events, kicks, now]);
  const captainIds = useMemo(() => new Set(teams.map((t) => t.captain_id).filter(Boolean) as string[]), [teams]);
  const positions = useMemo(() => positionTokens(players), [players]);

  const [team, setTeam] = useState("");
  const [pos, setPos] = useState("");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<{ key: Key; dir: 1 | -1 }>({ key: "goals", dir: -1 });

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    const list = stats.filter(
      (s) =>
        (all || s.apps > 0) &&
        (!team || s.team?.id === team) &&
        (!pos || (s.player.position ?? "").toUpperCase().split(/[/,\s]+/).includes(pos)) &&
        (!query || s.player.name.toLowerCase().includes(query) || (s.player.nickname ?? "").toLowerCase().includes(query) || String(s.player.jersey_no ?? "") === query),
    );
    const val = (s: PlayerStat) => (sort.key === "player" ? s.player.name : (s[sort.key] as number));
    return list.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number);
      return c * sort.dir || b.goals - a.goals || b.assists - a.assists || a.player.name.localeCompare(b.player.name);
    });
  }, [stats, all, team, pos, q, sort]);

  const played = matches.filter((m) => m.status !== "scheduled" && m.status !== "postponed").length;
  const anyKicks = kicks.length > 0;
  const head = (k: Key, label: string, title: string) => (
    <th key={k} className="px-2 py-2 text-center" title={title}>
      <button
        onClick={() => setSort((s) => (s.key === k ? { key: k, dir: (s.dir * -1) as 1 | -1 } : { key: k, dir: k === "player" ? 1 : -1 }))}
        className={cn("inline-flex items-center gap-0.5 uppercase tracking-wider", sort.key === k ? "text-cyan-200" : "hover:text-white")}
      >
        {label}
        {sort.key === k && (sort.dir === -1 ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </button>
    </th>
  );

  return (
    <div className="min-h-screen pb-16">
      <MatchCentreHeader status={status} />
      <nav className="sticky top-[69px] z-20 border-b border-steel-600/20 bg-abyss/70 backdrop-blur-md">
        <div className="scroll-thin mx-auto flex max-w-[1600px] gap-1 overflow-x-auto px-3 py-2 sm:px-6">
          {[
            { href: "/tournament#live", label: "Live", icon: <Radio size={14} /> },
            { href: "/tournament#fixtures", label: "Fixtures", icon: <CalendarDays size={14} /> },
            { href: "/tournament#table", label: "Table", icon: <ListOrdered size={14} /> },
            { href: "/tournament#squads", label: "Squads", icon: <Shirt size={14} /> },
          ].map((n) => (
            <Link key={n.href} href={n.href} className="chip gap-1.5 px-3 py-1 text-[11px] hover:border-cyan-accent/60 hover:text-cyan-200">
              {n.icon}
              {n.label}
            </Link>
          ))}
          <span className="chip gap-1.5 border-cyan-accent/60 bg-cyan-accent/10 px-3 py-1 text-[11px] text-cyan-200">
            <BarChart3 size={14} /> Stats
          </span>
        </div>
      </nav>

      <main className="mx-auto max-w-[1600px] space-y-6 px-3 pt-4 sm:px-6 sm:pt-6">
        {status === "unconfigured" && <SetupNotice />}
        {error && <DataError message={error} />}

        <div>
          <h1 className="display text-3xl font-extrabold uppercase text-white">Player stats</h1>
          <p className="text-sm text-steel-400">
            From {played} match{played === 1 ? "" : "es"} played so far. Updates live. Match stats cover normal and extra time; penalty shoot-outs are counted separately
            at the bottom.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {LEADERS.map((l) => {
            const top = [...stats]
              .filter((s) => (s[l.key] as number) > 0)
              .sort((a, b) => (b[l.key] as number) - (a[l.key] as number) || a.player.name.localeCompare(b.player.name))
              .slice(0, 3);
            return (
              <div key={l.key} className="panel p-3">
                <div className="mb-2 flex items-center gap-1.5 text-cyan-accent">
                  {l.icon}
                  <span className="panel-title text-[11px]">{l.title}</span>
                </div>
                {top.length === 0 ? (
                  <p className="py-3 text-center text-xs text-steel-500">Nothing yet</p>
                ) : (
                  <ol className="space-y-1.5">
                    {top.map((s, i) => (
                      <li key={s.player.id} className="flex items-center gap-2">
                        <span className={cn("num w-4 text-xs font-bold", i === 0 ? "text-gold-accent" : "text-steel-500")}>{i + 1}</span>
                        <PlayerAvatar p={s.player} size={i === 0 ? 34 : 26} />
                        <span className="min-w-0 flex-1">
                          <span className={cn("block truncate text-white", i === 0 ? "text-sm font-semibold" : "text-xs")}>{s.player.nickname || s.player.name}</span>
                          {i === 0 && <span className="block truncate text-[10px] text-steel-400">{s.team?.name}</span>}
                        </span>
                        <span className={cn("num font-extrabold", i === 0 ? "text-xl text-white" : "text-sm text-steel-200")}>{s[l.key] as number}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="scroll-thin flex gap-1.5 overflow-x-auto">
              <button onClick={() => setTeam("")} className={cn("chip", !team && "border-cyan-accent/60 text-cyan-200")}>
                All teams
              </button>
              {teams.map((t) => (
                <button key={t.id} onClick={() => setTeam(team === t.id ? "" : t.id)} className={cn("chip gap-1.5 normal-case tracking-normal", team === t.id && "border-cyan-accent/60 text-cyan-200")}>
                  <TeamBadge team={t} size={14} />
                  {t.short_code}
                </button>
              ))}
            </div>
            <select className="input w-auto py-1.5 text-sm" value={pos} onChange={(e) => setPos(e.target.value)} aria-label="Filter by position">
              <option value="">All positions</option>
              {positions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <label className="relative">
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-steel-500" />
              <input className="input w-48 py-1.5 pl-8 text-sm" placeholder="Name, nickname or #" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-steel-300">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Include players who haven&apos;t played
            </label>
          </div>

          <div className="panel overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-steel-600/30 text-[11px] text-steel-400">
                  <th className="w-8 px-3 py-2 text-left">#</th>
                  <th className="px-2 py-2 text-left">
                    <button onClick={() => setSort((s) => ({ key: "player", dir: s.key === "player" ? ((s.dir * -1) as 1 | -1) : 1 }))} className="uppercase tracking-wider hover:text-white">
                      Player
                    </button>
                  </th>
                  <th className="px-2 py-2 text-left uppercase tracking-wider">Pos</th>
                  {COLS.map((c) => head(c.key, c.label, c.title))}
                </tr>
              </thead>
              <tbody>
                {rows.map((s, i) => (
                  <tr key={s.player.id} className="border-b border-steel-600/15 last:border-0 hover:bg-navy-800/40">
                    <td className="num px-3 py-2 text-xs text-steel-500">{i + 1}</td>
                    <td className="px-2 py-2">
                      <span className="flex items-center gap-2">
                        <PlayerAvatar p={s.player} size={30} />
                        <span className="num w-7 text-center text-xs font-bold text-steel-300">{s.player.jersey_no ?? "–"}</span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 font-medium text-white">
                            <span className="truncate">{s.player.name}</span>
                            {captainIds.has(s.player.id) && <CaptainBadge />}
                          </span>
                          <span className="flex items-center gap-1 text-[11px] text-steel-400">
                            {s.team && <TeamBadge team={s.team} size={12} />}
                            {s.team?.name}
                            {s.player.nickname && ` · “${s.player.nickname}”`}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-2 text-xs text-steel-300">{s.player.position || "—"}</td>
                    {COLS.map((c) => {
                      const v = c.fmt ? c.fmt(s) : String(s[c.key] as number);
                      const zero = v === "0" || v === "0.00";
                      return (
                        <td key={c.key} className={cn("num px-2 py-2 text-center", sort.key === c.key ? "font-bold text-white" : zero ? "text-steel-600" : "text-steel-200")}>
                          {v}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && (
              <p className="p-6 text-center text-sm text-steel-400">{played ? "No players match these filters." : "Stats appear once the first match kicks off."}</p>
            )}
          </div>
          <p className="text-[11px] text-steel-500">
            Click a column to sort. Minutes come from the starting line-ups and substitutions. Clean sheets go to the goalkeeper(s) of a finished match where the team
            conceded nothing in normal or extra time. G/M = goals per appearance.
          </p>
        </div>

        {anyKicks && (
          <div className="space-y-2">
            <h2 className="flex items-center gap-2 text-cyan-accent">
              <Target size={16} />
              <span className="panel-title text-sm">Penalty shoot-outs</span>
            </h2>
            <div className="panel overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-steel-600/30 text-[11px] uppercase tracking-wider text-steel-400">
                    <th className="px-3 py-2 text-left">Player</th>
                    <th className="px-2 py-2 text-center">Kicks</th>
                    <th className="px-2 py-2 text-center">Scored</th>
                    <th className="px-2 py-2 text-center">Faced (GK)</th>
                    <th className="px-2 py-2 text-center">Saved (GK)</th>
                  </tr>
                </thead>
                <tbody>
                  {stats
                    .filter((s) => s.soTaken || s.soFaced)
                    .sort((a, b) => b.soSaved - a.soSaved || b.soScored - a.soScored || b.soTaken - a.soTaken)
                    .map((s) => (
                      <tr key={s.player.id} className="border-b border-steel-600/15 last:border-0">
                        <td className="px-3 py-2">
                          <span className="flex items-center gap-2">
                            <PlayerAvatar p={s.player} size={26} />
                            <span className="text-white">{s.player.name}</span>
                            {s.team && <TeamBadge team={s.team} size={14} />}
                          </span>
                        </td>
                        <td className="num px-2 py-2 text-center text-steel-200">{s.soTaken}</td>
                        <td className="num px-2 py-2 text-center text-green-300">{s.soScored}</td>
                        <td className="num px-2 py-2 text-center text-steel-200">{s.soFaced}</td>
                        <td className="num px-2 py-2 text-center text-amber-200">{s.soSaved}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
