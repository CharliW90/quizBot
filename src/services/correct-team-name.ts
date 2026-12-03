import type { Firestore } from "firebase-admin/firestore";
import { ok, err, type Result } from "../utils/result.js";
import { listRounds, storeRound } from "../integrations/firestore/rounds.js";
import { setAlias } from "../integrations/firestore/aliases.js";
import { logger } from "../utils/logger.js";

const tags = { service: "correct-team-name" };

interface CorrectTeamNameInput {
  db: Firestore;
  guildId: string;
  quizDate: string;
  incorrectName: string;
  correctName: string;
}

interface CorrectTeamNameResult {
  roundsCorrected: number;
}

export async function correctTeamName(
  input: CorrectTeamNameInput,
): Promise<Result<CorrectTeamNameResult>> {
  const { db, guildId, quizDate, incorrectName, correctName } = input;
  logger.info({ ...tags, incorrectName, correctName }, "Starting team name correction");

  const roundsResult = await listRounds(db, guildId, quizDate);
  if (!roundsResult.ok) {
    logger.warn({ ...tags, guildId, quizDate }, "Failed to list rounds for correction");
    return roundsResult;
  }

  const affectedRounds = roundsResult.data.filter((r) => incorrectName in r.responses);

  if (affectedRounds.length === 0) {
    logger.warn({ ...tags, incorrectName, roundCount: roundsResult.data.length }, "Incorrect name not found in any round");
    return err(`"${incorrectName}" not found in any round`);
  }

  for (const round of affectedRounds) {
    if (correctName in round.responses) {
      return err(`"${correctName}" already has responses in round ${round.roundNumber} - correction would overwrite existing data`);
    }

    const newResponses = { ...round.responses };
    newResponses[correctName] = newResponses[incorrectName];
    delete newResponses[incorrectName];

    const result = await storeRound(db, guildId, quizDate, {
      roundNumber: round.roundNumber,
      formId: round.formId,
      responses: newResponses,
    });

    if (!result.ok) {
      logger.error({ ...tags, roundNumber: round.roundNumber, incorrectName, correctName }, "Failed to store corrected round");
      return result;
    }
  }

  await setAlias(db, guildId, quizDate, incorrectName, correctName);

  logger.info({ ...tags, incorrectName, correctName, roundsCorrected: affectedRounds.length }, "Correction complete");

  return ok({ roundsCorrected: affectedRounds.length });
}
