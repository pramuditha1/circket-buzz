-- A player may belong to only one team. Existing databases may already hold a player in
-- several squads (the first version allowed it): keep the earliest membership, drop the rest,
-- so the unique index below can be created.
DELETE FROM "team_players" tp
USING (
  SELECT "team_id", "player_id",
         row_number() OVER (PARTITION BY "player_id" ORDER BY "created_at", "team_id") AS rn
  FROM "team_players"
) d
WHERE tp."team_id" = d."team_id" AND tp."player_id" = d."player_id" AND d.rn > 1;--> statement-breakpoint
-- A captain/keeper must still be in the squad.
UPDATE "teams" SET "captain_id" = NULL
WHERE "captain_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "team_players" tp WHERE tp."team_id" = "teams"."id" AND tp."player_id" = "teams"."captain_id");--> statement-breakpoint
UPDATE "teams" SET "keeper_id" = NULL
WHERE "keeper_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "team_players" tp WHERE tp."team_id" = "teams"."id" AND tp."player_id" = "teams"."keeper_id");--> statement-breakpoint
DROP INDEX "team_players_player_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "team_players_player_uq" ON "team_players" USING btree ("player_id");
