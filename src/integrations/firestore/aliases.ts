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
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, alias, teamName, error: guard.error }, "setAlias blocked by quiz guard");
    return guard;
  }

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
    logger.info({ ...tags, guildId, quizDate, aliasCount: 0 }, "No aliases doc found");
    return ok({});
  }

  const data = snapshot.data() as Record<string, string>;
  logger.info({ ...tags, guildId, quizDate, aliasCount: Object.keys(data).length }, "Fetched aliases");
  return ok(data);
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
    logger.info({ ...tags, guildId, quizDate, alias, resolved: null }, "Alias lookup: no aliases doc");
    return ok(null);
  }

  const data = snapshot.data() as Record<string, string>;
  const resolved = data[alias] ?? null;
  logger.info({ ...tags, guildId, quizDate, alias, resolved }, "Alias lookup");
  return ok(resolved);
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
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, teamName, error: guard.error }, "deleteAliasesForTeam blocked by quiz guard");
    return guard;
  }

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
