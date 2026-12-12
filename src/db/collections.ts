import type { Collection, Db } from "mongodb";
import { getDb } from "./mongo";
import type { InviteDoc, LoginAttemptDoc, MatchDoc, PlayerDoc, SettingsDoc, TeamDoc, TournamentDoc, UserDoc } from "./types";

export interface Cols {
  users: Collection<UserDoc>;
  invites: Collection<InviteDoc>;
  loginAttempts: Collection<LoginAttemptDoc>;
  teams: Collection<TeamDoc>;
  players: Collection<PlayerDoc>;
  tournaments: Collection<TournamentDoc>;
  matches: Collection<MatchDoc>;
  settings: Collection<SettingsDoc>;
}

const memo = new WeakMap<Db, Cols>();

export function colsOf(db: Db): Cols {
  let c = memo.get(db);
  if (!c) {
    c = {
      users: db.collection<UserDoc>("users"),
      invites: db.collection<InviteDoc>("invites"),
      loginAttempts: db.collection<LoginAttemptDoc>("loginAttempts"),
      teams: db.collection<TeamDoc>("teams"),
      players: db.collection<PlayerDoc>("players"),
      tournaments: db.collection<TournamentDoc>("tournaments"),
      matches: db.collection<MatchDoc>("matches"),
      settings: db.collection<SettingsDoc>("settings"),
    };
    memo.set(db, c);
  }
  return c;
}

/** Typed collections of the current database. */
export async function cols(): Promise<Cols> {
  return colsOf(await getDb());
}
