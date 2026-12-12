/**
 * Bracket slots (§7.2): every "Winner/Loser of Match N" side is recomputed from the source
 * match's outcome. Fills, changes and clears (after an undo) scheduled matches only; started
 * dependents are reported as warnings. Idempotent; no transaction needed.
 */
import { cols } from "@/db/collections";
import type { MatchDoc } from "@/db/types";
import { matchOutcome, sideLabel, type MatchState } from "@/domain/match-engine";
import { forgetMatch } from "@/server/public/cache";

type SlotDoc = Pick<MatchDoc, "_id" | "matchNo" | "status" | "sideA" | "sideB" | "result" | "version">;

export async function syncTournamentSlots(tournamentId: string): Promise<{ changed: string[]; warnings: string[] }> {
  const { matches, teams } = await cols();
  const ms = (await matches
    .find({ tournamentId }, { projection: { _id: 1, matchNo: 1, status: 1, sideA: 1, sideB: 1, result: 1, version: 1 } })
    .toArray()) as SlotDoc[];
  const byNo = new Map(ms.filter((m) => m.matchNo !== null).map((m) => [m.matchNo as number, m]));
  const changed: string[] = [];
  const warnings: string[] = [];
  const names = new Map<string, string>();
  const teamName = async (id: string) => {
    if (!names.has(id)) {
      const t = await teams.findOne({ _id: id }, { projection: { name: 1 } });
      names.set(id, t?.name ?? "Team");
    }
    return names.get(id) as string;
  };

  for (const m of ms) {
    const set: Record<string, unknown> = {};
    for (const key of ["sideA", "sideB"] as const) {
      const side = m[key];
      const source = side.source;
      if (source.kind !== "from") continue;
      const src = byNo.get(source.fromMatchNo);
      const o = src ? matchOutcome(src as unknown as MatchState) : { decided: false, winnerTeamId: null, loserTeamId: null };
      const want = o.decided ? (source.take === "winner" ? o.winnerTeamId : o.loserTeamId) : null;
      if (want === side.teamId) continue;
      if (m.status === "scheduled") {
        set[`${key}.teamId`] = want;
        set[`${key}.name`] = want ? await teamName(want) : sideLabel(source);
      } else {
        warnings.push(`Match ${m.matchNo} already started; Match ${source.fromMatchNo}'s result changed.`);
      }
    }
    if (Object.keys(set).length) {
      const r = await matches.updateOne({ _id: m._id, version: m.version }, { $set: { ...set, updatedAt: new Date() }, $inc: { version: 1 } });
      if (r.modifiedCount) {
        changed.push(m._id);
        forgetMatch(m._id);
      }
    }
  }
  return { changed, warnings };
}
