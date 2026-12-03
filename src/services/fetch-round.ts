import type { Firestore } from "firebase-admin/firestore";
import type { forms_v1 } from "googleapis";
import { err, type Result } from "../utils/result.js";
import { getFormIds } from "../integrations/firestore/guild-config.js";
import { storeRound } from "../integrations/firestore/rounds.js";
import type { RoundData } from "../integrations/firestore/rounds.js";
import { getAliases } from "../integrations/firestore/aliases.js";
import { parseFormResponses } from "../integrations/forms/parser.js";
import { validateFormStructure } from "../integrations/forms/validator.js";
import { logger } from "../utils/logger.js";

const tags = { service: "fetch-round" };

interface FormsClient {
  getForm: (formId: string) => Promise<forms_v1.Schema$Form>;
  isFormClosed: (form: forms_v1.Schema$Form) => boolean;
  listResponses: (formId: string, isFormClosed: boolean) => Promise<Result<forms_v1.Schema$FormResponse[]>>;
}

interface FetchRoundInput {
  db: Firestore;
  guildId: string;
  quizDate: string;
  roundNumber: number;
  formsClient: FormsClient;
}

export async function fetchRound(input: FetchRoundInput): Promise<Result<RoundData>> {
  const { db, guildId, quizDate, roundNumber, formsClient } = input;

  logger.info({ ...tags, roundNumber, guildId }, `Fetching round ${roundNumber}`);

  const configResult = await getFormIds(db, guildId);
  if (!configResult.ok) return configResult;

  const formId = configResult.data[String(roundNumber)];
  if (!formId) {
    logger.error({ ...tags, roundNumber }, `No form ID configured for round ${roundNumber}`);
    return err(`No form configured for round ${roundNumber}. Run /setup first.`);
  }

  logger.info({ ...tags, roundNumber, formId }, `Fetching form ${formId}`);

  const form = await formsClient.getForm(formId);
  const validation = validateFormStructure(form);
  if (!validation.ok) return validation;

  const responsesResult = await formsClient.listResponses(formId, formsClient.isFormClosed(form));
  if (!responsesResult.ok) return responsesResult;

  const parsed = parseFormResponses(form, responsesResult.data, roundNumber);
  logger.info({ ...tags, roundNumber, formId, teamCount: Object.keys(parsed.results).length }, "Parsed form responses");

  const aliasResult = await getAliases(db, guildId, quizDate);
  const aliases = aliasResult.ok ? aliasResult.data : {};

  const resolvedResponses: typeof parsed.results = {};
  for (const [formName, response] of Object.entries(parsed.results)) {
    const resolvedName = aliases[formName] ?? formName;
    resolvedResponses[resolvedName] = response;
    if (resolvedName !== formName) {
      logger.info({ ...tags, formName, resolvedName, roundNumber }, "Auto-corrected team name via alias");
    }
  }

  return storeRound(db, guildId, quizDate, {
    roundNumber,
    formId,
    responses: resolvedResponses,
  });
}
