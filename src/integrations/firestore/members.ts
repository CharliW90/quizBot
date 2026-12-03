import type { Firestore } from "firebase-admin/firestore";
import { ok, type Result } from "../../utils/result.js";
import { checkQuizNotEnded } from "./quiz.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

function membersDocPath(guildId: string, quizDate: string) {
  return `guilds/${guildId}/quizzes/${quizDate}/maps/teamsMembers`;
}

export async function setTeamMembers(
  db: Firestore,
  guildId: string,
  quizDate: string,
  teamName: string,
  memberIds: string[],
): Promise<Result<void>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, teamName, error: guard.error }, "setTeamMembers blocked by quiz guard");
    return guard;
  }

  const docRef = db.doc(membersDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  const updates: Record<string, string> = {};
  for (const id of memberIds) {
    updates[id] = teamName;
  }

  if (!snapshot.exists) {
    await docRef.set(updates);
  } else {
    await docRef.update(updates);
  }

  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/maps/teamsMembers`, teamName, memberCount: memberIds.length }, "Set team members");

  return ok(undefined);
}

export async function getTeamMembers(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<Record<string, string>>> {
  const docRef = db.doc(membersDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    logger.info({ ...tags, guildId, quizDate, memberCount: 0 }, "No members doc found");
    return ok({});
  }

  const data = snapshot.data() as Record<string, string>;
  logger.info({ ...tags, guildId, quizDate, memberCount: Object.keys(data).length }, "Fetched team members");
  return ok(data);
}

export async function checkMembersRegistered(
  db: Firestore,
  guildId: string,
  quizDate: string,
  memberIds: string[],
): Promise<Result<{ userId: string; teamName: string }[]>> {
  const docRef = db.doc(membersDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    logger.info({ ...tags, guildId, quizDate, checkedCount: memberIds.length, conflictCount: 0 }, "No members doc, no conflicts");
    return ok([]);
  }

  const data = snapshot.data() as Record<string, string>;
  const conflicts = memberIds
    .filter((id) => id in data)
    .map((id) => ({ userId: id, teamName: data[id] }));

  if (conflicts.length > 0) {
    logger.warn({ ...tags, guildId, quizDate, checkedCount: memberIds.length, conflictCount: conflicts.length, conflicts }, "Member registration conflicts found");
  } else {
    logger.info({ ...tags, guildId, quizDate, checkedCount: memberIds.length, conflictCount: 0 }, "No member registration conflicts");
  }
  return ok(conflicts);
}

export async function deleteAllMembers(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<void>> {
  const docRef = db.doc(membersDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (snapshot.exists) {
    await docRef.delete();
    logger.info({ ...tags, path: membersDocPath(guildId, quizDate) }, "Deleted all members");
  }

  return ok(undefined);
}

export async function deleteTeamMembers(
  db: Firestore,
  guildId: string,
  quizDate: string,
  memberIds: string[],
): Promise<Result<void>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, error: guard.error }, "deleteTeamMembers blocked by quiz guard");
    return guard;
  }

  const docRef = db.doc(membersDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    return ok(undefined);
  }

  const data = snapshot.data() as Record<string, string>;
  for (const id of memberIds) {
    delete data[id];
  }

  await docRef.set(data);
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/maps/teamsMembers`, deletedCount: memberIds.length }, "Deleted team members");
  return ok(undefined);
}
