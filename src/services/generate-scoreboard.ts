import type { Firestore } from "firebase-admin/firestore";
import { ok, err, type Result } from "../utils/result.js";
import { listRounds } from "../integrations/firestore/rounds.js";
import { getAliases } from "../integrations/firestore/aliases.js";
import { addScoreboard, getScoreboard } from "../integrations/firestore/scoreboard.js";
import { getQuiz } from "../integrations/firestore/quiz.js";
import { getQuizDate } from "../utils/quiz-date.js";
import type { ScoreboardEntry } from "../integrations/firestore/scoreboard.js";
import { logger } from "../utils/logger.js";

const tags = { service: "generate-scoreboard" };

interface GenerateScoreboardInput {
  db: Firestore;
  guildId: string;
  quizDate: string;
}

export interface ScoreboardResult {
  scoreboard: Record<string, ScoreboardEntry>;
  roundNumbers: number[];
  savedToFirestore: boolean;
}

export async function generateScoreboard(
  input: GenerateScoreboardInput,
): Promise<Result<ScoreboardResult>> {
  const { db, guildId, quizDate } = input;

  logger.info({ ...tags, guildId, quizDate }, "Generating scoreboard");

  const quizResult = await getQuiz(db, guildId, quizDate);
  if (!quizResult.ok) {
    logger.warn({ ...tags, guildId, quizDate }, "Failed to load quiz");
    return quizResult;
  }

  if (quizDate !== getQuizDate()) {
    logger.info({ ...tags, quizDate }, "Quiz date is historic, loading saved scoreboard");
    return getHistoricScoreboard(db, guildId, quizDate);
  }

  const roundsResult = await listRounds(db, guildId, quizDate);
  if (!roundsResult.ok) {
    logger.warn({ ...tags, guildId, quizDate }, "Failed to list rounds");
    return roundsResult;
  }

  const rounds = roundsResult.data.sort((a, b) => a.roundNumber - b.roundNumber);
  if (rounds.length === 0) {
    logger.warn({ ...tags, guildId, quizDate }, "No rounds fetched yet");
    return err("No rounds fetched yet - use /fetch-responses first");
  }

  const aliasResult = await getAliases(db, guildId, quizDate);
  const aliases = aliasResult.ok ? aliasResult.data : {};

  const allTeams = new Set<string>();
  for (const round of rounds) {
    for (const formName of Object.keys(round.responses)) {
      const resolved = aliases[formName] ?? formName;
      allTeams.add(resolved);
    }
  }

  const scoreboard: Record<string, ScoreboardEntry> = {};
  const roundNumbers = rounds.map((r) => r.roundNumber);

  for (const teamName of allTeams) {
    const roundScores: number[] = [];

    for (const round of rounds) {
      let score = 0;
      for (const [formName, response] of Object.entries(round.responses)) {
        const resolved = aliases[formName] ?? formName;
        if (resolved === teamName) {
          score = response.score;
          break;
        }
      }
      roundScores.push(score);
    }

    scoreboard[teamName] = {
      rounds: roundScores,
      total: roundScores.reduce((sum, s) => sum + s, 0),
    };
  }

  logger.info({ ...tags, teamCount: allTeams.size, roundCount: rounds.length }, "Generated scoreboard");

  let savedToFirestore = false;
  if (quizResult.data.status !== "ended") {
    const saveResult = await addScoreboard(db, guildId, quizDate, scoreboard);
    if (!saveResult.ok) {
      logger.error({ ...tags, quizDate }, "Failed to save scoreboard to Firestore");
    } else {
      logger.info({ ...tags, quizDate }, "Scoreboard saved to Firestore");
    }
    savedToFirestore = saveResult.ok;
  } else {
    logger.info({ ...tags, quizDate }, "Quiz is ended - skipping Firestore save");
  }

  return ok({ scoreboard, roundNumbers, savedToFirestore });
}

async function getHistoricScoreboard(
  db: Firestore,
  guildId: string,
  quizDate: string,
): Promise<Result<ScoreboardResult>> {
  const result = await getScoreboard(db, guildId, quizDate);
  if (!result.ok) {
    logger.warn({ ...tags, guildId, quizDate }, "Failed to load historic scoreboard");
    return result;
  }

  if (!result.data) {
    logger.warn({ ...tags, quizDate }, "No saved scoreboard found for historic date");
    return err(`No scoreboard saved for ${quizDate}`);
  }

  const scoreboard = result.data;
  const firstEntry = Object.values(scoreboard)[0];
  const roundNumbers = firstEntry ? firstEntry.rounds.map((_, i) => i + 1) : [];

  logger.info({ ...tags, quizDate, teamCount: Object.keys(scoreboard).length, roundCount: roundNumbers.length }, "Loaded historic scoreboard");

  return ok({ scoreboard, roundNumbers, savedToFirestore: false });
}
