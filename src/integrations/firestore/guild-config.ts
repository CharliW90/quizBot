import type { Firestore } from "firebase-admin/firestore";
import { ok, err, type Result } from "../../utils/result.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

export type FormIds = Record<string, string>;

export interface SetFormIdResult {
  overwritten: boolean;
  previousFormId: string | null;
}

function configDoc(db: Firestore, guildId: string) {
  return db.collection(`guilds/${guildId}/config`).doc("forms");
}

function settingsDoc(db: Firestore, guildId: string) {
  return db.collection(`guilds/${guildId}/config`).doc("settings");
}

function extractFormId(input: string): Result<string> {
  if (input.startsWith("https://")) {
    const match = input.match(/\/forms\/d\/([a-zA-Z0-9_-]+)/);
    if (!match) {
      logger.warn({ ...tags, input }, "Failed to extract form ID from URL");
      return err("Could not extract a form ID from that URL");
    }
    return ok(match[1]);
  }
  return ok(input);
}

export async function getFormIds(db: Firestore, guildId: string): Promise<Result<FormIds>> {
  const snapshot = await configDoc(db, guildId).get();
  if (!snapshot.exists) {
    logger.info({ ...tags, guildId, formIdCount: 0 }, "No form config doc found");
    return ok({});
  }
  const data = snapshot.data() as FormIds;
  logger.info({ ...tags, guildId, formIds: data, formIdCount: Object.keys(data).length }, "Fetched form IDs");
  return ok(data);
}

export async function setFormId(
  db: Firestore,
  guildId: string,
  roundNumber: number,
  rawFormId: string,
): Promise<Result<SetFormIdResult>> {
  if (roundNumber < 1) {
    return err("Round number must be 1 or greater");
  }

  const extracted = extractFormId(rawFormId);
  if (!extracted.ok) return extracted;
  const formId = extracted.data;

  const snapshot = await configDoc(db, guildId).get();
  const existing: FormIds = snapshot.exists ? (snapshot.data() as FormIds) : {};

  const existingKeys = Object.keys(existing).map(Number);
  const maxRound = existingKeys.length > 0 ? Math.max(...existingKeys) : 0;

  const isOverwrite = String(roundNumber) in existing;
  if (!isOverwrite && roundNumber > maxRound + 1) {
    return err(`Cannot skip rounds - next available round is ${maxRound + 1}`);
  }

  const previousFormId = isOverwrite ? existing[String(roundNumber)] : null;

  await configDoc(db, guildId).set({ [String(roundNumber)]: formId }, { merge: true });
  logger.info({ ...tags, path: `guilds/${guildId}/config/forms`, roundNumber, formId }, "Set form ID");

  return ok({ overwritten: isOverwrite, previousFormId });
}

export async function getAdminChannel(db: Firestore, guildId: string): Promise<Result<string | null>> {
  const snapshot = await settingsDoc(db, guildId).get();
  if (!snapshot.exists) {
    logger.info({ ...tags, guildId, found: false }, "No settings doc for admin channel");
    return ok(null);
  }
  const data = snapshot.data() as Record<string, unknown>;
  const channelId = data.adminChannelId;
  const result = typeof channelId === "string" ? channelId : null;
  logger.info({ ...tags, guildId, channelId: result, dataKeys: Object.keys(data) }, "Fetched admin channel");
  return ok(result);
}

export async function setAdminChannel(db: Firestore, guildId: string, channelId: string): Promise<Result<void>> {
  await settingsDoc(db, guildId).set({ adminChannelId: channelId }, { merge: true });
  logger.info({ ...tags, path: `guilds/${guildId}/config/settings`, channelId }, "Set admin channel");
  return ok(undefined);
}
