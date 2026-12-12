/** zod schemas shared by Server Actions, route handlers and services (server-side). */
import { z } from "zod";
import { BATTING_HANDS, BOWLING_STYLES, DISMISSAL_KINDS, PLAYER_ROLES, RETIREMENT_KINDS } from "@/domain/types";

export const Id = z.string().trim().min(1).max(100);
export const Name = z.string().trim().min(1, "Name is required.").max(80);
export const OptText = z.string().trim().max(200).nullish();
export const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-13.")
  .nullish();
export const IsoDateTime = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date/time.")
  .nullish();

export const MatchRulesSchema = z.object({
  oversPerInnings: z.number().int().min(1).max(50),
  playersPerSide: z.number().int().min(2).max(15),
  maxOversPerBowler: z.number().int().min(0).max(50),
  wideRuns: z.number().int().min(0).max(5),
  noBallRuns: z.number().int().min(0).max(5),
  freeHit: z.boolean(),
  lastManStands: z.boolean(),
  lastBatterCanBat: z.boolean().optional(),
  retireAtRuns: z.number().int().min(0).max(500).nullish(),
});

export const PointsRulesSchema = z.object({
  win: z.number().int().min(0).max(10),
  tie: z.number().int().min(0).max(10),
  noResult: z.number().int().min(0).max(10),
  loss: z.number().int().min(0).max(10),
  walkoverWin: z.number().int().min(0).max(10).optional(),
  walkoverLoss: z.number().int().min(0).max(10).optional(),
});

export const SideSourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("team"), teamId: Id }),
  z.object({ kind: z.literal("from"), fromMatchNo: z.number().int().min(1), take: z.enum(["winner", "loser"]) }),
  z.object({ kind: z.literal("tbd") }),
]);

export const GroupSchema = z.object({ name: z.string().trim().min(1).max(20), teamIds: z.array(Id).max(64) });

export const TeamInputSchema = z.object({
  name: Name,
  shortName: z.string().trim().max(4).optional(),
  colour: z.string().trim().max(40).optional(),
  icon: z.string().trim().max(40).optional(),
  logoUrl: z.string().trim().max(300).nullish(),
  posterUrl: z.string().trim().max(300).nullish(),
});
export const TeamPatchSchema = TeamInputSchema.partial().extend({ archived: z.boolean().optional() });

export const PlayerInputSchema = z.object({
  name: Name,
  teamId: Id.nullish(),
  role: z.enum(PLAYER_ROLES).optional(),
  battingHand: z.enum(BATTING_HANDS).optional(),
  bowlingStyle: z.enum(BOWLING_STYLES).optional(),
  jerseyNo: z.number().int().min(0).max(999).nullish(),
  isGuest: z.boolean().optional(),
});
export const PlayerPatchSchema = PlayerInputSchema.omit({ teamId: true }).partial().extend({ archived: z.boolean().optional() });

export const TournamentInputSchema = z.object({
  name: Name,
  venue: OptText,
  startDate: IsoDate,
  rules: MatchRulesSchema,
  points: PointsRulesSchema.optional(),
  teamIds: z.array(Id).max(64),
  groups: z.array(GroupSchema).max(16).optional(),
});
export const TournamentPatchSchema = z.object({
  name: Name.optional(),
  venue: OptText,
  startDate: IsoDate,
  status: z.enum(["draft", "live", "completed"]).optional(),
  rules: MatchRulesSchema.optional(),
  points: PointsRulesSchema.optional(),
});

export const FixtureInputSchema = z.object({
  stage: z.string().trim().min(1, "Stage is required.").max(40),
  round: z.number().int().min(1).max(20).optional(),
  groupName: z.string().trim().max(20).nullish(),
  sideA: SideSourceSchema,
  sideB: SideSourceSchema,
  scheduledAt: IsoDateTime,
  venue: OptText,
  rules: MatchRulesSchema.partial().optional(),
});
export const FixturePatchSchema = FixtureInputSchema.partial();

export const FriendlyInputSchema = z.object({
  teamAId: Id,
  teamBId: Id,
  rules: MatchRulesSchema,
  venue: OptText,
  scheduledAt: IsoDateTime,
});

export const UsernameSchema = z.string().trim().min(3).max(30);
export const PasswordSchema = z.string().min(1).max(200);

// ─── scoring events (envelope strict, payload shapes checked; cricket rules are the engine's job) ──

const Count = z.number().int().min(0).max(99);
const ExtrasSchema = z.object({ wides: Count, noBalls: Count, byes: Count, legByes: Count, penalty: Count });
const WicketSchema = z.object({ kind: z.enum(DISMISSAL_KINDS), playerOutId: Id, fielderId: Id.nullish() });
const IdLists = z.record(z.string().max(100), z.array(Id).max(30));
const Reason = z.string().trim().max(200).nullish();
const env = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({ id: Id, seq: z.number().int().min(0), type: z.literal(type), at: z.string().max(40), payload });

export const ScoringEventSchema = z.discriminatedUnion("type", [
  env(
    "start",
    z.object({
      tossWinnerId: Id,
      tossDecision: z.enum(["bat", "bowl"]),
      playingXi: IdLists,
      substitutes: IdLists.optional(),
      oversLimit: z.number().int().min(1).max(50).nullish(),
    }),
  ),
  env("crease", z.object({ strikerId: Id.nullish(), nonStrikerId: Id.nullish(), bowlerId: Id.nullish(), allowExtraOver: z.boolean().optional() })),
  env("swap", z.object({})),
  env("ball", z.object({ batRuns: z.number().int().min(0).max(12), extras: ExtrasSchema, wicket: WicketSchema.nullish() })),
  env("undo", z.object({ ballId: Id })),
  env("retire", z.object({ playerId: Id, kind: z.enum(RETIREMENT_KINDS) })),
  env("addPlayer", z.object({ teamId: Id, playerId: Id, name: z.string().trim().min(1).max(80), as: z.enum(["playing", "substitute"]) })),
  env("endInnings", z.object({ reason: z.enum(["manual", "no-batters"]).optional() })),
  env("startInnings", z.object({})),
  env(
    "adjust",
    z.object({ inningsNumber: z.number().int().min(1).max(4), target: z.number().int().min(1).max(2000).nullish(), oversLimit: z.number().int().min(1).max(50).nullish() }),
  ),
  env("decideTie", z.object({ winnerTeamId: Id, method: z.enum(["super-over", "decision"]), reason: Reason })),
  env("abandon", z.object({ reason: Reason })),
  env("walkover", z.object({ winnerTeamId: Id, reason: Reason })),
  env("playerOfMatch", z.object({ playerId: Id.nullable() })),
  env("reopen", z.object({})),
]);

export const EventsRequestSchema = z
  .object({ baseVersion: z.number().int().min(0), events: z.array(ScoringEventSchema).min(1).max(50) })
  .refine((r) => r.events.every((e, i) => e.seq === r.baseVersion + i), "events[i].seq must equal baseVersion + i")
  .refine((r) => new Set(r.events.map((e) => e.id)).size === r.events.length, "Event ids must be unique");
