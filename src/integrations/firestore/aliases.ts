import type { Firestore } from "firebase-admin/firestore";
import { ok, type Result } from "../../utils/result.js";
import { checkQuizNotEnded } from "./quiz.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

function aliasesDocPath(guildId: string, quizDate: string) {
  return `guilds/${guildId}/quizzes/${quizDate}/maps/teamsAliases`;
}

export async function setAlias(
  db: Firestore,
  guildId: string,
  quizDate: string,
  alias: string,
  teamName: string,
): Promise<Result<void>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) return guard;

  const docRef = db.doc(aliasesDocPath(guildId, quizDate));

  const snapshot = await docRef.get();
  if (!snapshot.exists) {
    await docRef.set({ [alias]: teamName });
  } else {
    await docRef.update({ [alias]: teamName });
  }

  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/maps/teamsAliases`, alias, teamName }, "Set alias");

  return ok(undefined);
}

export async function getAliases(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<Record<string, string>>> {
  const docRef = db.doc(aliasesDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    return ok({});
  }

  return ok(snapshot.data() as Record<string, string>);
}

export async function lookupAlias(
  db: Firestore,
  guildId: string,
  quizDate: string,
  alias: string,
): Promise<Result<string | null>> {
  const docRef = db.doc(aliasesDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    return ok(null);
  }

  const data = snapshot.data() as Record<string, string>;
  return ok(data[alias] ?? null);
}

export async function deleteAllAliases(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<void>> {
  const docRef = db.doc(aliasesDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (snapshot.exists) {
    await docRef.delete();
    logger.info({ ...tags, path: aliasesDocPath(guildId, quizDate) }, "Deleted all aliases");
  }

  return ok(undefined);
}

export async function deleteAliasesForTeam(
  db: Firestore,
  guildId: string,
  quizDate: string,
  teamName: string,
): Promise<Result<string[]>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) return guard;

  const docRef = db.doc(aliasesDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    return ok([]);
  }

  const data = snapshot.data() as Record<string, string>;
  const deletedAliases: string[] = [];
  const updated: Record<string, string> = {};

  for (const [alias, team] of Object.entries(data)) {
    if (team === teamName) {
      deletedAliases.push(alias);
    } else {
      updated[alias] = team;
    }
  }

  await docRef.set(updated);
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/maps/teamsAliases`, teamName, deletedCount: deletedAliases.length }, "Deleted aliases for team");
  return ok(deletedAliases);
}
