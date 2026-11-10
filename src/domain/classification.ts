import {
  AGE_GROUP_KEYS,
  TEAM_CATEGORIES,
  type AgeGroupKey,
  type Gender,
  type TeamCategory,
} from "./types";

/**
 * Team classification (category + age group) and player eligibility.
 *
 * Age groups follow the usual "Under N" convention: a player is eligible for
 * U15 if they are *younger than 15* on the tournament's age cut-off date.
 */

export interface AgeGroup {
  key: AgeGroupKey;
  label: string;
  short: string;
  /** Must be younger than this on the cut-off date. */
  maxAge?: number;
  /** Must be at least this old on the cut-off date. */
  minAge?: number;
  youth: boolean;
}

export const AGE_GROUPS: Record<AgeGroupKey, AgeGroup> = {
  u11: { key: "u11", label: "Under 11", short: "U11", maxAge: 11, youth: true },
  u13: { key: "u13", label: "Under 13", short: "U13", maxAge: 13, youth: true },
  u15: { key: "u15", label: "Under 15", short: "U15", maxAge: 15, youth: true },
  u17: { key: "u17", label: "Under 17", short: "U17", maxAge: 17, youth: true },
  u19: { key: "u19", label: "Under 19", short: "U19", maxAge: 19, youth: true },
  open: { key: "open", label: "Open age", short: "Open", youth: false },
  o40: { key: "o40", label: "Over 40", short: "40+", minAge: 40, youth: false },
};

export function ageGroup(key: string | null | undefined): AgeGroup {
  return AGE_GROUPS[(key ?? "open") as AgeGroupKey] ?? AGE_GROUPS.open;
}

/** "Girls" for youth age groups, "Women" for adults, etc. */
export function categoryLabel(category: TeamCategory, ageGroupKey: AgeGroupKey = "open"): string {
  const youth = ageGroup(ageGroupKey).youth;
  if (category === "male") return youth ? "Boys" : "Men";
  if (category === "female") return youth ? "Girls" : "Women";
  return youth ? "Mixed" : "Open";
}

/** e.g. "U15 Girls", "Open Women", "40+ Men", "Open". */
export function classificationLabel(category: TeamCategory, ageGroupKey: AgeGroupKey): string {
  const ag = ageGroup(ageGroupKey);
  const cat = categoryLabel(category, ageGroupKey);
  if (ag.key === "open" && category === "open") return "Open";
  return `${ag.short} ${cat}`;
}

export function classificationKey(category: TeamCategory, ageGroupKey: AgeGroupKey): string {
  return `${ageGroupKey}:${category}`;
}

export function genderLabel(g: Gender | null | undefined, youth = true): string {
  if (g === "male") return youth ? "Boy" : "Man";
  if (g === "female") return youth ? "Girl" : "Woman";
  return "Not set";
}

/** Whole years between `dob` and `on` (both `YYYY-MM-DD`). */
export function ageOn(dob: string, on: string): number {
  const [by, bm, bd] = dob.split("-").map(Number);
  const [y, m, d] = on.split("-").map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age;
}

export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export type EligibilityCode = "gender-mismatch" | "gender-unknown" | "too-old" | "too-young" | "age-unknown";

export interface EligibilityIssue {
  code: EligibilityCode;
  /** `error` = breaks the classification rule; `warning` = missing info or soft rule. */
  severity: "error" | "warning";
  message: string;
}

export function eligibilityIssues(
  player: { gender: Gender | null; dateOfBirth: string | null },
  cls: { category: TeamCategory; ageGroup: AgeGroupKey },
  cutoffDate: string,
): EligibilityIssue[] {
  const issues: EligibilityIssue[] = [];
  const ag = ageGroup(cls.ageGroup);

  if (cls.category === "female") {
    if (!player.gender) issues.push({ code: "gender-unknown", severity: "warning", message: "Gender not set" });
    else if (player.gender !== "female")
      issues.push({ code: "gender-mismatch", severity: "error", message: `Not eligible for a ${categoryLabel("female", ag.key).toLowerCase()} team` });
  } else if (cls.category === "male" && player.gender === "female") {
    issues.push({ code: "gender-mismatch", severity: "warning", message: `Playing in a ${categoryLabel("male", ag.key).toLowerCase()} team` });
  }

  if (ag.maxAge !== undefined || ag.minAge !== undefined) {
    if (!player.dateOfBirth) {
      issues.push({ code: "age-unknown", severity: "warning", message: "Date of birth not set" });
    } else {
      const age = ageOn(player.dateOfBirth, cutoffDate);
      if (ag.maxAge !== undefined && age >= ag.maxAge)
        issues.push({ code: "too-old", severity: "error", message: `Age ${age}: over the ${ag.short} limit` });
      if (ag.minAge !== undefined && age < ag.minAge)
        issues.push({ code: "too-young", severity: "error", message: `Age ${age}: under ${ag.minAge}` });
    }
  }
  return issues;
}

export interface ClassifiedTeam {
  id: string;
  category: TeamCategory;
  ageGroup: AgeGroupKey;
}

export interface ClassificationBucket {
  key: string;
  category: TeamCategory;
  ageGroup: AgeGroupKey;
  name: string;
  teamIds: string[];
}

/** Split teams into divisions by classification (youngest first, then Boys, Girls, Open). */
export function groupByClassification(teams: ClassifiedTeam[]): ClassificationBucket[] {
  const buckets = new Map<string, ClassificationBucket>();
  for (const t of teams) {
    const key = classificationKey(t.category, t.ageGroup);
    const b = buckets.get(key) ?? {
      key,
      category: t.category,
      ageGroup: t.ageGroup,
      name: classificationLabel(t.category, t.ageGroup),
      teamIds: [],
    };
    b.teamIds.push(t.id);
    buckets.set(key, b);
  }
  return [...buckets.values()].sort(
    (a, b) =>
      AGE_GROUP_KEYS.indexOf(a.ageGroup) - AGE_GROUP_KEYS.indexOf(b.ageGroup) ||
      TEAM_CATEGORIES.indexOf(a.category) - TEAM_CATEGORIES.indexOf(b.category),
  );
}
