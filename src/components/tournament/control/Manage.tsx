"use client";

import { useMemo, useState } from "react";
import { Plus, RotateCcw, Save, Trash2, Trophy } from "lucide-react";
import { TeamBadge } from "@/components/ui/TeamBadge";
import { cn } from "@/lib/format";
import type { Player, Team } from "@/lib/types";
import { squadOf, type Match } from "@/lib/tournament";
import type { TournamentStats } from "@/hooks/useTournamentData";
import { StandingsTable } from "../Boards";
import { CaptainBadge, TierChip } from "../parts";
import { Field } from "./Forms";
import type { Runner } from "./ControlPanel";

// ───────────────────────────── Squads: numbers, captains, extra players ─────────────────────────────

export function SquadManager({ teams, players, run, busy }: { teams: Team[]; players: Player[]; run: Runner; busy: boolean }) {
  const [sel, setSel] = useState("");
  const team = teams.find((t) => t.id === (sel || teams[0]?.id));
  const squad = useMemo(() => squadOf(players, team?.id), [players, team?.id]);
  const [name, setName] = useState("");
  const [no, setNo] = useState("");
  const [pos, setPos] = useState("");
  const [tier, setTier] = useState("");

  if (!team) return <div className="panel p-6 text-sm text-steel-400">No teams yet.</div>;
  const dupes = new Set(
    squad.map((p) => p.jersey_no).filter((n, i, a) => n != null && a.indexOf(n) !== i),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {teams.map((t) => (
          <button key={t.id} onClick={() => setSel(t.id)} className={cn("btn gap-2", t.id === team.id && "border-cyan-accent bg-cyan-accent/10")}>
            <TeamBadge team={t} size={20} /> {t.name}
          </button>
        ))}
      </div>

      <div className="panel overflow-hidden" style={{ borderTop: `3px solid ${team.dark ? "#cbd6e8" : team.fill}` }}>
        <div className="border-b border-steel-600/30 px-4 py-3">
          <h2 className="display text-xl font-bold uppercase text-white">{team.name} squad</h2>
          <p className="text-xs text-steel-400">
            Type a jersey number and press Enter (or click away) to save. Pick the captain with the C button. Changes show on the public page straight away.
          </p>
          {dupes.size > 0 && <p className="mt-1 text-xs text-amber-200">Two players share number {[...dupes].join(", ")}. Check the jersey list.</p>}
        </div>
        <ul className="divide-y divide-steel-600/20">
          {squad.map((p) => (
            <SquadRow key={`${p.id}-${p.jersey_no ?? ""}`} p={p} isCaptain={team.captain_id === p.id} teamId={team.id} run={run} busy={busy} dupe={dupes.has(p.jersey_no ?? -1)} />
          ))}
        </ul>
        {team.captain_id && (
          <div className="border-t border-steel-600/30 px-4 py-2 text-right">
            <button className="btn btn-ghost text-xs" disabled={busy} onClick={() => run({ action: "captain", teamId: team.id, playerId: null }, "Captain cleared.")}>
              Clear captain
            </button>
          </div>
        )}
      </div>

      <div className="panel p-4">
        <div className="panel-title mb-2 text-xs">Add a player to {team.name}</div>
        <p className="mb-3 text-xs text-steel-400">For late additions that weren&apos;t in the auction. They appear in the squad, line-ups and goal buttons.</p>
        <div className="grid gap-2 sm:grid-cols-[2fr_6rem_1fr_6rem_auto]">
          <Field label="Name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
          </Field>
          <Field label="Jersey">
            <input className="input" type="number" min={0} max={999} value={no} onChange={(e) => setNo(e.target.value)} />
          </Field>
          <Field label="Position">
            <input className="input" value={pos} onChange={(e) => setPos(e.target.value)} placeholder="e.g. CM" />
          </Field>
          <Field label="Tier">
            <select className="input" value={tier} onChange={(e) => setTier(e.target.value)}>
              <option value="">—</option>
              {["S", "A", "B", "C"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <div className="flex items-end">
            <button
              className="btn btn-primary w-full"
              disabled={busy || !name.trim()}
              onClick={async () => {
                const ok = await run({ action: "player_add", teamId: team.id, name, jersey_no: no || null, position: pos, category: tier }, `${name} added to ${team.name}.`);
                if (ok) {
                  setName("");
                  setNo("");
                  setPos("");
                  setTier("");
                }
              }}
            >
              <Plus size={15} /> Add
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SquadRow({ p, isCaptain, teamId, run, busy, dupe }: { p: Player; isCaptain: boolean; teamId: string; run: Runner; busy: boolean; dupe: boolean }) {
  const [no, setNo] = useState(p.jersey_no == null ? "" : String(p.jersey_no));
  const added = (p.sold_price ?? 0) === 0 && p.base_price === 0;
  const save = () => {
    const next = no.trim() === "" ? null : Number(no);
    if (next === (p.jersey_no ?? null)) return;
    void run({ action: "player_update", playerId: p.id, jersey_no: next }, `#${next ?? "–"} saved for ${p.name}.`);
  };
  return (
    <li className="flex items-center gap-3 px-4 py-2">
      <input
        aria-label={`Jersey number for ${p.name}`}
        className={cn("input num w-16 py-1 text-center text-base font-bold", dupe && "border-amber-400")}
        type="number"
        min={0}
        max={999}
        value={no}
        placeholder="–"
        onChange={(e) => setNo(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      />
      <TierChip tier={p.category} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-white">{p.name}</span>
        <span className="block text-[11px] text-steel-400">
          {p.position || "—"}
          {added && " · added in panel"}
        </span>
      </span>
      <button
        className={cn("btn px-2 text-xs", isCaptain && "border-gold-accent bg-gold-accent/15 text-amber-200")}
        disabled={busy || isCaptain}
        title={isCaptain ? "Captain" : "Make captain"}
        onClick={() => run({ action: "captain", teamId, playerId: p.id }, `${p.name} is now captain.`)}
      >
        <CaptainBadge /> {isCaptain ? "Captain" : ""}
      </button>
      {added && (
        <button className="btn btn-ghost px-2 text-rose-300" disabled={busy} title="Remove player" onClick={() => run({ action: "player_remove", playerId: p.id }, `${p.name} removed.`)}>
          <Trash2 size={14} />
        </button>
      )}
    </li>
  );
}

// ───────────────────────────── Table & shoot-out tie-breaks ─────────────────────────────

export function TiebreakManager({ stats, run, busy }: { stats: TournamentStats; run: Runner; busy: boolean }) {
  const groups = stats.ties.flatMap((t) => t.needsShootout);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="display text-xl font-bold uppercase text-white">Points table</h2>
        <p className="text-sm text-steel-400">Same view as the public page. Positions use points, then goal difference, then head-to-head, then a penalty shoot-out.</p>
      </div>
      <StandingsTable rows={stats.standings} ties={stats.ties} />
      <div className="panel p-4">
        <div className="panel-title mb-2 flex items-center gap-2 text-xs">
          <Trophy size={14} /> Penalty shoot-out tie-breaks
        </div>
        {groups.length === 0 ? (
          <p className="text-sm text-steel-400">No teams are level after head-to-head, so no shoot-out is needed.</p>
        ) : (
          <div className="space-y-3">
            {groups.map((g) => (
              <ShootoutOrder key={g.map((t) => t.id).join("-")} group={g} run={run} busy={busy} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ShootoutOrder({ group, run, busy }: { group: Team[]; run: Runner; busy: boolean }) {
  const initial = [...group].sort((a, b) => (a.tiebreak_rank ?? 99) - (b.tiebreak_rank ?? 99)).map((t) => t.id);
  const [order, setOrder] = useState<string[]>(initial);
  const decided = group.every((t) => t.tiebreak_rank != null);
  const names = new Map(group.map((t) => [t.id, t]));
  const valid = new Set(order).size === group.length;
  return (
    <div className="rounded-lg border border-steel-600/40 bg-abyss/40 p-3">
      <p className="mb-2 text-sm text-steel-200">
        <span className="font-semibold text-white">{group.map((t) => t.name).join(", ").replace(/, ([^,]*)$/, " and $1")}</span> are level on points, goal difference and head-to-head.{" "}
        {decided ? <span className="text-amber-200">Shoot-out result saved.</span> : <span className="text-rose-200">Enter the shoot-out result.</span>}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        {group.map((_, i) => (
          <Field key={i} label={i === 0 ? "Shoot-out winner" : `${i + 1}${i === 1 ? "nd" : i === 2 ? "rd" : "th"}`}>
            <select className="input" value={order[i]} onChange={(e) => setOrder((o) => o.map((x, j) => (j === i ? e.target.value : x)))}>
              {group.map((t) => (
                <option key={t.id} value={t.id}>
                  {names.get(t.id)?.name}
                </option>
              ))}
            </select>
          </Field>
        ))}
        <button className="btn btn-primary" disabled={busy || !valid} onClick={() => run({ action: "tiebreak", order, teamIds: group.map((t) => t.id) }, "Shoot-out result saved.")}>
          <Save size={15} /> Save
        </button>
        {decided && (
          <button className="btn btn-ghost" disabled={busy} onClick={() => run({ action: "tiebreak", order: [], teamIds: group.map((t) => t.id) }, "Shoot-out result cleared.")}>
            Clear
          </button>
        )}
      </div>
      {!valid && <p className="mt-1 text-xs text-amber-200">Each team can appear only once.</p>}
    </div>
  );
}

// ───────────────────────────── Reset tournament ─────────────────────────────

export function ResetTournament({ matches, run, busy }: { matches: Match[]; run: Runner; busy: boolean }) {
  const [text, setText] = useState("");
  const played = matches.filter((m) => m.status !== "scheduled").length;
  return (
    <div className="panel space-y-4 border-danger/40 p-5">
      <div>
        <h2 className="display text-xl font-bold uppercase text-rose-200">Reset the whole tournament</h2>
        <p className="text-sm text-steel-300">Use this after a test run to put the site back to how it was before any match was played.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm">
          <div className="mb-1 font-semibold text-rose-200">Goes back to the start</div>
          <ul className="list-disc space-y-0.5 pl-5 text-steel-300">
            <li>All {matches.length} matches: scheduled, 0–0, clock cleared</li>
            <li>Goals, cards, subs and live updates removed</li>
            <li>Line-ups and undo history cleared</li>
            <li>Semi-final and Final back to “2nd place v 3rd place” etc.</li>
            <li>Shoot-out tie-breaks cleared, so the table shows all zeros</li>
          </ul>
        </div>
        <div className="rounded-lg border border-live/30 bg-live/5 p-3 text-sm">
          <div className="mb-1 font-semibold text-green-200">Kept as they are</div>
          <ul className="list-disc space-y-0.5 pl-5 text-steel-300">
            <li>Fixtures, kick-off times, venues, half lengths</li>
            <li>Teams, squads, tiers and auction prices</li>
            <li>Jersey numbers and captains</li>
          </ul>
        </div>
      </div>
      <p className="text-sm text-steel-300">
        {played} match{played === 1 ? "" : "es"} currently have results or are in progress. This can&apos;t be undone.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Type RESET to confirm">
          <input className="input w-40" value={text} onChange={(e) => setText(e.target.value)} placeholder="RESET" />
        </Field>
        <button
          className="btn btn-danger"
          disabled={busy || text !== "RESET"}
          onClick={async () => (await run({ action: "reset_tournament", confirm: "RESET" }, "Tournament reset. Every match is back to scheduled.")) && setText("")}
        >
          <RotateCcw size={15} /> Reset everything
        </button>
      </div>
    </div>
  );
}
