/**
 * npm run db:seed: load a demo tournament (girls U15 + boys U15 divisions) into an EMPTY database,
 * so you can explore the app straight away. Refuses to run if data already exists.
 */
import "./_env";
import { count } from "drizzle-orm";
import { db, pool } from "../src/db";
import { players, teams } from "../src/db/schema";
import { defaultMatchRules } from "../src/domain/defaults";
import { createPlayersInSquad, createTeam, toggleCaptain, toggleKeeper } from "../src/server/services/teams";
import { randomUUID } from "node:crypto";
import { sketch } from "../src/domain/draw-sketch";
import { createTournament, getTournamentDetail, publishDraw } from "../src/server/services/tournaments";
import { updatePlayer } from "../src/server/services/players";

async function main() {
  const [{ n: existing }] = await db.select({ n: count() }).from(teams);
  const [{ n: existingPlayers }] = await db.select({ n: count() }).from(players);
  if (existing + existingPlayers > 0) {
    console.error("Database isn't empty. Seeding skipped (use Settings → Delete all data first).");
    await pool.end();
    process.exit(1);
  }

  const FIRST = ["Amaya", "Binuri", "Chathu", "Dilini", "Eshani", "Farah", "Gayani", "Hiruni", "Imasha", "Janani", "Kavindi", "Lakshi"];
  const FIRST_B = ["Aravinda", "Buddhika", "Charith", "Dineth", "Eranga", "Faiz", "Gimhan", "Harsha", "Isuru", "Janith", "Kamil", "Lahiru"];
  const LAST = ["Perera", "Silva", "Fernando", "Jayasuriya", "Bandara", "Wickrama", "Gunawardena", "Rajapaksa", "De Mel", "Karunaratne", "Mendis", "Dias"];

  const TEAMS: { name: string; category: "female" | "male"; first: string[] }[] = [
    { name: "Royal Lionesses", category: "female", first: FIRST },
    { name: "Sea Eagles Girls", category: "female", first: FIRST },
    { name: "Thunder Girls", category: "female", first: FIRST },
    { name: "Hill Country Girls", category: "female", first: FIRST },
    { name: "Royal Lions", category: "male", first: FIRST_B },
    { name: "Sea Eagles", category: "male", first: FIRST_B },
  ];

  let n = 0;
  for (const t of TEAMS) {
    const team = await createTeam({ name: t.name, category: t.category, ageGroup: "u15" });
    const names = Array.from({ length: 8 }, (_, i) => `${t.first[(i + n) % 12]} ${LAST[(i * 3 + n) % 12]}`);
    const created = await createPlayersInSquad(team.id, names);
    for (const [i, p] of created.entries()) {
      const birthYear = 2012 + (i % 3); // all under 15 on 2026-12-01
      await updatePlayer(p.id, {
        dateOfBirth: `${birthYear}-${String((i % 12) + 1).padStart(2, "0")}-15`,
        role: i === 0 ? "keeper" : i < 4 ? "batter" : i < 6 ? "allrounder" : "bowler",
      });
    }
    await toggleCaptain(team.id, created[1].id);
    await toggleKeeper(team.id, created[0].id);
    n += 1;
  }

  const all = await db.select().from(teams);
  const girls = all.filter((t) => t.category === "female").map((t) => t.id);
  const boys = all.filter((t) => t.category === "male").map((t) => t.id);
  const t = await createTournament({
    name: "Inter-school Cup 2026",
    venue: "P. Sara Oval",
    startDate: "2026-12-01",
    rules: defaultMatchRules(6, 8),
    divisions: [
      { category: "female", ageGroup: "u15", teamIds: girls },
      { category: "male", ageGroup: "u15", teamIds: boys },
    ],
  });
  // Draws are built by hand in the app; the demo ships one of each shape.
  const [girlsDiv, boysDiv] = (await getTournamentDetail(t.id))!.divisions;
  const g = sketch(girls, randomUUID);
  const half = Math.ceil(girls.length / 2);
  const a = g.group("A", girls.slice(0, half));
  const b = g.group("B", girls.slice(half));
  const sf1 = g.match("semifinal", { group: a, position: 1 }, { group: b, position: 2 });
  const sf2 = g.match("semifinal", { group: b, position: 1 }, { group: a, position: 2 });
  g.match("final", { winner: sf1 }, { winner: sf2 });
  await publishDraw(girlsDiv.id, g.canvas);
  const l = sketch(boys, randomUUID);
  l.group("League", boys);
  await publishDraw(boysDiv.id, l.canvas);
  console.log(`Seeded ${TEAMS.length} teams and tournament "${t.name}".`);
  await pool.end();
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
