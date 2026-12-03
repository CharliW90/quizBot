import type { Firestore } from "firebase-admin/firestore";
import { ok, err, type Result } from "../../utils/result.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

export interface Quiz {
  date: string;
  status: "active" | "ended";
  createdAt: string;
}


export async function checkQuizNotEnded(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<void>> {
  const snapshot = await db.collection(`guilds/${guildId}/quizzes`).doc(quizDate).get();

  if (!snapshot.exists) {
    return ok(undefined);
  }

  const data = snapshot.data() as Omit<Quiz, "date">;
  if (data.status === "ended") {
    logger.warn({ ...tags, guildId, quizDate, status: data.status }, "Quiz guard rejected: quiz has ended");
    return err(`Quiz for ${quizDate} has ended - no further updates allowed`);
  }

  return ok(undefined);
}

export async function createQuiz(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<Quiz>> {
  const docRef = db.collection(`guilds/${guildId}/quizzes`).doc(quizDate);
  const snapshot = await docRef.get();

  if (snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate }, "createQuiz failed: quiz already exists");
    return err(`Quiz for ${quizDate} already exists`);
  }

  const quiz: Quiz = {
    date: quizDate,
    status: "active",
    createdAt: new Date().toISOString(),
  };

  await docRef.set(quiz);
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}` }, "Created quiz");
  return ok(quiz);
}

export async function getQuiz(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<Quiz>> {
  const snapshot = await db.collection(`guilds/${guildId}/quizzes`).doc(quizDate).get();

  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate }, "getQuiz: quiz not found");
    return err(`Quiz for ${quizDate} not found`);
  }

  const data = snapshot.data() as Omit<Quiz, "date">;
  logger.info({ ...tags, guildId, quizDate, status: data.status }, "Fetched quiz");
  return ok({ ...data, date: quizDate });
}

export async function listQuizzes(db: Firestore, guildId: string): Promise<Result<Quiz[]>> {
  const snapshot = await db.collection(`guilds/${guildId}/quizzes`).get();

  const quizzes = snapshot.docs.map((doc) => ({
    ...(doc.data() as Omit<Quiz, "date">),
    date: doc.id,
  }));

  logger.info({ ...tags, guildId, quizCount: quizzes.length }, "Listed quizzes");
  return ok(quizzes);
}

export async function endQuiz(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<void>> {
  const docRef = db.collection(`guilds/${guildId}/quizzes`).doc(quizDate);
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate }, "endQuiz failed: quiz not found");
    return err(`Quiz for ${quizDate} not found`);
  }

  const data = snapshot.data() as Quiz;
  if (data.status === "ended") {
    logger.warn({ ...tags, guildId, quizDate }, "endQuiz failed: quiz already ended");
    return err(`Quiz for ${quizDate} is already ended`);
  }

  await docRef.update({ status: "ended" });
  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}` }, "Ended quiz");
  return ok(undefined);
}
