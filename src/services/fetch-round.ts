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
  if (!configResult.ok) {
    logger.warn({ ...tags, roundNumber, guildId }, "Failed to load form config");
    return configResult;
  }

  const formId = configResult.data[String(roundNumber)];
  if (!formId) {
    logger.error({ ...tags, roundNumber }, `No form ID configured for round ${roundNumber}`);
    return err(`No form configured for round ${roundNumber}. Run /setup first.`);
  }

  logger.info({ ...tags, roundNumber, formId }, `Fetching form ${formId}`);

  let form: forms_v1.Schema$Form;
  try {
    form = await formsClient.getForm(formId);
  } catch (error: unknown) {
    const code = (error as { code?: number }).code;
    const message = error instanceof Error ? error.message : String(error);
    logger.error({ ...tags, roundNumber, formId, errorCode: code, error }, "Failed to fetch form from Google Forms API");
    if (code === 403) {
      return err(`Permission denied for form ${formId}. Share the form with the service account.`);
    }
    return err(`Failed to fetch form ${formId}: ${message}`);
  }

  const validation = validateFormStructure(form);
  if (!validation.ok) {
    logger.warn({ ...tags, roundNumber, formId }, "Form structure validation failed");
    return validation;
  }

  const responsesResult = await formsClient.listResponses(formId, formsClient.isFormClosed(form));
  if (!responsesResult.ok) {
    logger.warn({ ...tags, roundNumber, formId }, "Failed to list form responses");
    return responsesResult;
  }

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

  logger.info({ ...tags, roundNumber, resolvedTeams: Object.keys(resolvedResponses) }, "Team names resolved");

  return storeRound(db, guildId, quizDate, {
    roundNumber,
    formId,
    responses: resolvedResponses,
  });
}
