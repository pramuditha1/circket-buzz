/**
 * Deleting matches in any state (the admin confirms first in the UI).
 * In the same tournament, a match that took "Winner/Loser of" a deleted match keeps the team it
 * already has, or becomes "To be decided", so no slot points at a match that no longer exists.
 */
import { cols } from "@/db/collections";
import { sideLabel, type MatchSide } from "@/domain/match-engine";
import { forgetMatch } from "@/server/public/cache";

const IN_PLAY = new Set(["live", "innings-break"]);

export async function removeMatches(tournamentId: string | null, ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const { matches } = await cols();
  const gone = await matches.find({ _id: { $in: ids } }, { projection: { matchNo: 1 } }).toArray();
  const nos = gone.map((g) => g.matchNo).filter((n): n is number => typeof n === "number");

  if (tournamentId && nos.length) {
    const deps = await matches
      .find(
        {
          tournamentId,
          _id: { $nin: ids },
          $or: [{ "sideA.source.fromMatchNo": { $in: nos } }, { "sideB.source.fromMatchNo": { $in: nos } }],
        },
        { projection: { sideA: 1, sideB: 1, status: 1 } },
      )
      .toArray();
    const detach = (s: MatchSide): MatchSide => {
      if (s.source.kind !== "from" || !nos.includes(s.source.fromMatchNo)) return s;
      return s.teamId
        ? { source: { kind: "team", teamId: s.teamId }, teamId: s.teamId, name: s.name }
        : { source: { kind: "tbd" }, teamId: null, name: sideLabel({ kind: "tbd" }) };
    };
    for (const d of deps) {
      // Don't bump the version of a match being scored right now (the scorer's phone would
      // think someone else scored); its teams are already fixed, so nothing it shows changes.
      await matches.updateOne(
        { _id: d._id },
        {
          $set: { sideA: detach(d.sideA), sideB: detach(d.sideB), updatedAt: new Date() },
          ...(IN_PLAY.has(d.status) ? {} : { $inc: { version: 1 } }),
        },
      );
      forgetMatch(d._id);
    }
  }

  const r = await matches.deleteMany({ _id: { $in: ids } });
  for (const id of ids) forgetMatch(id);
  return r.deletedCount;
}
