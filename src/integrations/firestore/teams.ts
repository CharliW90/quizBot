import type { Firestore } from "firebase-admin/firestore";
import { ok, err, type Result } from "../../utils/result.js";
import { sanitizeForFirestore } from "../../utils/sanitize.js";
import { checkQuizNotEnded } from "./quiz.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

export interface Team {
  name: string;
  captain: string;
  members: string[];
  roleId: string;
  textChannelId: string;
  voiceChannelId: string;
  color: number;
  registeredAt?: string;
}


export async function createTeam(
  db: Firestore,
  guildId: string,
  quizDate: string,
  team: Omit<Team, "registeredAt">,
): Promise<Result<Team>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, teamName: team.name, error: guard.error }, "createTeam blocked by quiz guard");
    return guard;
  }

  const record: Team = { ...team, registeredAt: new Date().toISOString() };

  const docId = sanitizeForFirestore(team.name);
  await db.collection(`guilds/${guildId}/quizzes/${quizDate}/teams`).doc(docId).set(record);
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/teams/${docId}` }, "Created team");

  return ok(record);
}

export async function getTeam(
  db: Firestore,
  guildId: string,
  quizDate: string,
  teamName: string,
): Promise<Result<Team>> {
  const docId = sanitizeForFirestore(teamName);
  const snapshot = await db
    .collection(`guilds/${guildId}/quizzes/${quizDate}/teams`)
    .doc(docId)
    .get();

  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate, teamName }, "getTeam: team not found");
    return err(`Team "${teamName}" not found`);
  }

  const data = snapshot.data() as Team;
  logger.info({ ...tags, guildId, quizDate, teamName, memberCount: data.members.length }, "Fetched team");
  return ok(data);
}

export async function listTeams(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<Team[]>> {
  const snapshot = await db.collection(`guilds/${guildId}/quizzes/${quizDate}/teams`).get();

  const teams = snapshot.docs.map((doc) => doc.data() as Team);
  logger.info({ ...tags, guildId, quizDate, teamCount: teams.length }, "Listed teams");
  return ok(teams);
}

export async function deleteTeam(
  db: Firestore,
  guildId: string,
  quizDate: string,
  teamName: string,
): Promise<Result<void>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, teamName, error: guard.error }, "deleteTeam blocked by quiz guard");
    return guard;
  }

  const docId = sanitizeForFirestore(teamName);
  const docRef = db.collection(`guilds/${guildId}/quizzes/${quizDate}/teams`).doc(docId);

  const snapshot = await docRef.get();
  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate, teamName }, "deleteTeam failed: team not found");
    return err(`Team "${teamName}" not found`);
  }

  await docRef.delete();
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/teams/${docId}` }, "Deleted team");
  return ok(undefined);
}

export async function updateTeam(
  db: Firestore,
  guildId: string,
  quizDate: string,
  teamName: string,
  fields: Partial<Omit<Team, "name" | "registeredAt">>,
): Promise<Result<void>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, teamName, error: guard.error }, "updateTeam blocked by quiz guard");
    return guard;
  }

  const docId = sanitizeForFirestore(teamName);
  const docRef = db.collection(`guilds/${guildId}/quizzes/${quizDate}/teams`).doc(docId);

  const snapshot = await docRef.get();
  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate, teamName }, "updateTeam failed: team not found");
    return err(`Team "${teamName}" not found`);
  }

  await docRef.update(fields);
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/teams/${docId}`, fields: Object.keys(fields) }, "Updated team");
  return ok(undefined);
}
