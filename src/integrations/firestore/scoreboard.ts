import type { Firestore } from "firebase-admin/firestore";
import { ok, err, type Result } from "../../utils/result.js";
import { checkQuizNotEnded } from "./quiz.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

export interface ScoreboardEntry {
  rounds: number[];
  total: number;
}

export interface Scoreboard {
  current: Record<string, ScoreboardEntry>;
  history: Record<string, ScoreboardEntry>[];
}

function quizDocPath(guildId: string, quizDate: string) {
  return `guilds/${guildId}/quizzes/${quizDate}`;
}

export async function addScoreboard(
  db: Firestore,
  guildId: string,
  quizDate: string,
  scoreboard: Record<string, ScoreboardEntry>,
): Promise<Result<void>> {
  const guard = await checkQuizNotEnded(db, guildId, quizDate);
  if (!guard.ok) {
    logger.warn({ ...tags, guildId, quizDate, error: guard.error }, "addScoreboard blocked by quiz guard");
    return guard;
  }

  const docRef = db.doc(quizDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate }, "addScoreboard failed: quiz not found");
    return err(`Quiz for ${quizDate} not found`);
  }

  const data = snapshot.data() as Record<string, unknown>;
  const existing = data.scoreboard as Scoreboard | undefined;

  if (existing?.current) {
    const history = existing.history ?? [];
    history.unshift(existing.current);
    await docRef.update({ scoreboard: { current: scoreboard, history } });
  } else {
    await docRef.update({ scoreboard: { current: scoreboard, history: [] } });
  }

  logger.info({ ...tags, path: `guilds/${guildId}/quizzes/${quizDate}`, teamCount: Object.keys(scoreboard).length }, "Updated scoreboard");

  return ok(undefined);
}

export async function getScoreboard(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<Record<string, ScoreboardEntry> | null>> {
  const docRef = db.doc(quizDocPath(guildId, quizDate));
  const snapshot = await docRef.get();

  if (!snapshot.exists) {
    logger.warn({ ...tags, guildId, quizDate }, "getScoreboard: quiz not found");
    return err(`Quiz for ${quizDate} not found`);
  }

  const data = snapshot.data() as Record<string, unknown>;
  const scoreboard = data.scoreboard as Scoreboard | undefined;

  if (!scoreboard?.current) {
    logger.info({ ...tags, guildId, quizDate, hasScoreboard: false }, "No scoreboard data on quiz doc");
    return ok(null);
  }

  logger.info({ ...tags, guildId, quizDate, teamCount: Object.keys(scoreboard.current).length }, "Fetched scoreboard");
  return ok(scoreboard.current);
}
