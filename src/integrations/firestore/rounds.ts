import type { Firestore } from "firebase-admin/firestore";
import { ok, err, type Result } from "../../utils/result.js";
import { checkQuizNotEnded } from "./quiz.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

export interface Answer {
  answer: string;
  score: number;
  correct: boolean;
}

export interface TeamResponse {
  answers: Answer[];
  score: number;
}

export interface HistoryEntry {
  responses: Record<string, TeamResponse>;
  fetchedAt: string;
}

export interface RoundData {
  roundNumber: number;
  formId: string;
  responses: Record<string, TeamResponse>;
  fetchedAt: string;
  publishedAt: string | null;
  deliveredTo: string[];
  history: HistoryEntry[];
}


function roundsCollection(guildId: string, quizDate: string) {
  return `guilds/${guildId}/quizzes/${quizDate}/rounds`;
}

export async function storeRound(
  db: Firestore,
  guildId: string,
  quizDate: string,
  input: { roundNumber: number; formId: string; responses: RoundData["responses"] },
): Promise<Result<RoundData>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, roundNumber: input.roundNumber, error: guard.error }, "storeRound blocked by quiz guard");
    return guard;
  }

  const docRef = db.collection(roundsCollection(guildId, quizDate)).doc(String(input.roundNumber));

  const existing = await docRef.get();
  const history: RoundData["history"] = [];

  if (existing.exists) {
    const prev = existing.data() as Omit<RoundData, "roundNumber">;
    if (prev.history) {
      history.push(...prev.history);
    }
    history.unshift({
      responses: prev.responses,
      fetchedAt: prev.fetchedAt,
    });
  }

  const record: Omit<RoundData, "roundNumber"> = {
    formId: input.formId,
    responses: input.responses,
    fetchedAt: new Date().toISOString(),
    publishedAt: null,
    deliveredTo: [],
    history,
  };

  await docRef.set(record);
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/rounds/${input.roundNumber}`, teamCount: Object.keys(input.responses).length }, "Stored round");
  return ok({ ...record, roundNumber: input.roundNumber });
}

export async function getRound(
  db: Firestore,
  guildId: string,
  quizDate: string,
  roundNumber: number,
): Promise<Result<RoundData>> {
  const snapshot = await db
    .collection(roundsCollection(guildId, quizDate))
    .doc(String(roundNumber))
    .get();

  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate, roundNumber }, "getRound: round not found");
    return err(`Round ${roundNumber} not found`);
  }

  const data = snapshot.data() as Omit<RoundData, "roundNumber">;
  logger.info(
    { ...tags, guildId, quizDate, roundNumber, formId: data.formId, teamNames: Object.keys(data.responses), teamCount: Object.keys(data.responses).length, publishedAt: data.publishedAt, fetchedAt: data.fetchedAt, historyCount: data.history?.length ?? 0, dataKeys: Object.keys(data) },
    "Fetched round",
  );
  return ok({ ...data, roundNumber });
}

export async function listRounds(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<RoundData[]>> {
  const snapshot = await db.collection(roundsCollection(guildId, quizDate)).get();

  const rounds = snapshot.docs.map((doc) => ({
    ...(doc.data() as Omit<RoundData, "roundNumber">),
    roundNumber: Number(doc.id),
  }));

  logger.info({ ...tags, guildId, quizDate, roundCount: rounds.length }, "Listed rounds");
  return ok(rounds);
}

export async function publishRound(
  db: Firestore,
  guildId: string,
  quizDate: string,
  roundNumber: number,
  deliveredTo: string[],
): Promise<Result<void>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, roundNumber, error: guard.error }, "publishRound blocked by quiz guard");
    return guard;
  }

  const docRef = db.collection(roundsCollection(guildId, quizDate)).doc(String(roundNumber));

  const snapshot = await docRef.get();
  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate, roundNumber }, "publishRound failed: round not found");
    return err(`Round ${roundNumber} not found`);
  }

  const existing = snapshot.data() as Omit<RoundData, "roundNumber">;
  const merged = [...new Set([...(existing.deliveredTo ?? []), ...deliveredTo])];

  await docRef.update({ publishedAt: new Date().toISOString(), deliveredTo: merged });
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}/rounds/${roundNumber}`, deliveredCount: merged.length }, "Published round");
  return ok(undefined);
}
