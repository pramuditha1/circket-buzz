/** Initial teams and players from the team posters (docs/v2/00-BRIEF.md §5). */
export interface SeedTeam {
  slug: string;
  name: string;
  shortName: string;
  colour: string;
  icon: string;
  captain: string | null;
  players: string[];
}

export const SEED_TEAMS: SeedTeam[] = [
  { slug: "stars", name: "SR Stars", shortName: "STA", colour: "orange", icon: "star", captain: null,
    players: ["Kasun", "Wasantha", "Gayan", "Thanasha (F)", "Thanura (F)", "Nalinda", "Savidya (F)", "Sanula (F)"] },
  { slug: "kings", name: "SR Kings", shortName: "KIN", colour: "gold", icon: "crown", captain: "Mangala",
    players: ["Mangala", "Dilan", "Vajira", "Milan", "Nuwantha", "Sanumith (F)", "Kavishni (F)", "Risindu (F)"] },
  { slug: "legends", name: "SR Legends", shortName: "LEG", colour: "dark-gold", icon: "trophy", captain: null,
    players: ["Pramuditha", "Subhash", "Sudath", "Dasan", "Nuwan", "Sanjeewa", "Vidura", "Sameera"] },
  { slug: "titans", name: "SR Titans", shortName: "TIT", colour: "steel", icon: "shield", captain: null,
    players: ["Heshali Amma", "Kawishni Amma", "Methuli Amma", "Ronald Amma", "Methuja Amma", "Risindu Amma", "Kaweesha Amma", "Pawan Amma"] },
  { slug: "lions", name: "SR Lions", shortName: "LIO", colour: "gold-red", icon: "flame", captain: "Sohan Amma",
    players: ["Sohan Amma", "Ometh Amma", "Abhinithi Amma", "Methvidu Amma", "Kethaka Amma", "Senash Amma", "Runithi Amma", "Senithi Amma"] },
  { slug: "ninjas", name: "SR Ninjas", shortName: "NIN", colour: "red", icon: "swords", captain: "Sohan",
    players: ["Sohan", "Esanda", "Thanura", "Vian", "Ramithu", "Aswitha", "Nodula", "Methuja"] },
  { slug: "panthers", name: "SR Panthers", shortName: "PAN", colour: "electric", icon: "cat", captain: "Kaveesha",
    players: ["Kaveesha", "Heshali", "Thanasha", "Sandamini", "Sarasani", "Hasadi"] },
  { slug: "falcons", name: "SR Falcons", shortName: "FAL", colour: "amber", icon: "bird", captain: "Venushi",
    players: ["Venushi", "Methuli", "Kavishni", "Runithi", "Abhinithi", "Sayumi"] },
  { slug: "sharks", name: "SR Sharks", shortName: "SHA", colour: "ocean", icon: "waves", captain: "Sanula",
    players: ["Sanula", "Sanumitha", "Hiruja", "Dulsas", "Siharu", "Ronal", "Senhiru", "Rasindu"] },
];

export const SEED_TOURNAMENTS: { slug: string; name: string; teams: string[] }[] = [
  { slug: "fathers", name: "SR League - Fathers", teams: ["stars", "kings", "legends"] },
  { slug: "mothers", name: "SR League - Mothers", teams: ["titans", "lions"] },
  { slug: "kids", name: "SR League - Kids", teams: ["ninjas", "panthers", "falcons", "sharks"] },
];

export const SEED_VERSION = 1;

export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
