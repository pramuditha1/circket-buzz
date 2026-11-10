import type { BallRow } from "@/db/schema";
import type { BallEvent } from "@/domain/types";

export function toBallEvent(b: BallRow): BallEvent {
  return {
    seq: b.seq,
    strikerId: b.strikerId,
    nonStrikerId: b.nonStrikerId,
    bowlerId: b.bowlerId,
    batRuns: b.batRuns,
    extras: { wides: b.wides, noBalls: b.noBalls, byes: b.byes, legByes: b.legByes, penalty: b.penalty },
    wicket: b.wicketKind && b.playerOutId ? { kind: b.wicketKind, playerOutId: b.playerOutId, fielderId: b.fielderId } : null,
    freeHit: b.freeHit,
  };
}
