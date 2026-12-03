import { initializeApp, getApps, applicationDefault } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { loadConfig } from "../../utils/config.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "firestore" };

let db: Firestore | null = null;

export function getDb(): Firestore {
  if (!db) {
    const config = loadConfig();

    if (getApps().length === 0) {
      initializeApp({
        credential: applicationDefault(),
        projectId: config.FIREBASE_PROJECT_ID,
      });
      logger.info({ ...tags, projectId: config.FIREBASE_PROJECT_ID }, "Initialized Firebase app");
    } else {
      logger.info({ ...tags }, "Firebase app already initialized");
    }

    db = getFirestore();
    logger.info({ ...tags }, "Firestore client ready");
  }

  return db;
}
