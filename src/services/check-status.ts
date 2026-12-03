import { logger } from "../utils/logger.js";

const tags = { service: "check-status" };

export interface StatusDeps {
  pingFirestore: () => Promise<void>;
  pingFormsApi: () => Promise<void>;
  botPermissions: string[];
  requiredPermissions: string[];
  uptimeMs: number;
  formIds?: Record<string, string>;
  checkFormAccess?: (formId: string) => Promise<void>;
}

interface HealthOk {
  healthy: true;
}

interface HealthFail {
  healthy: false;
  reason: string;
}

export interface PermissionsResult {
  healthy: boolean;
  granted: string[];
  missing: string[];
}

export interface FormCheckResult {
  round: string;
  formId: string;
  accessible: boolean;
  reason?: string;
}

export interface StatusResult {
  firestore: HealthOk | HealthFail;
  formsApi: HealthOk | HealthFail;
  permissions: PermissionsResult;
  configuredForms: FormCheckResult[];
  uptime: string;
}

function formatUptime(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0 || days > 0) parts.push(`${hours}h`);
  parts.push(`${minutes}m`);

  return parts.join(" ");
}

async function pingCheck(fn: () => Promise<void>): Promise<HealthOk | HealthFail> {
  try {
    await fn();
    return { healthy: true };
  } catch (e) {
    const reason = e instanceof Error ? e.message : "Unknown error";
    return { healthy: false, reason };
  }
}

export async function checkStatus(deps: StatusDeps): Promise<StatusResult> {
  logger.info({ ...tags }, "Running status check");

  const [firestore, formsApi] = await Promise.all([
    pingCheck(deps.pingFirestore),
    pingCheck(deps.pingFormsApi),
  ]);

  if (!firestore.healthy) {
    logger.error({ ...tags, reason: firestore.reason }, "Firestore health check failed");
  }
  if (!formsApi.healthy) {
    logger.error({ ...tags, reason: formsApi.reason }, "Forms API health check failed");
  }

  const missing = deps.requiredPermissions.filter((p) => !deps.botPermissions.includes(p));
  if (missing.length > 0) {
    logger.warn({ ...tags, missing }, "Bot is missing required permissions");
  }

  const configuredForms: FormCheckResult[] = [];
  if (deps.formIds && deps.checkFormAccess) {
    const entries = Object.entries(deps.formIds).sort(([a], [b]) => Number(a) - Number(b));
    const results = await Promise.all(
      entries.map(async ([round, formId]) => {
        const check = await pingCheck(() => deps.checkFormAccess!(formId));
        if (!check.healthy) {
          logger.warn({ ...tags, round, formId, reason: (check as HealthFail).reason }, "Form access check failed");
        }
        return {
          round,
          formId,
          accessible: check.healthy,
          ...(!check.healthy && { reason: (check as HealthFail).reason }),
        };
      }),
    );
    configuredForms.push(...results);
  }

  const healthy = firestore.healthy && formsApi.healthy && missing.length === 0;
  logger.info({ ...tags, healthy }, "Status check complete");

  return {
    firestore,
    formsApi,
    permissions: {
      healthy: missing.length === 0,
      granted: deps.botPermissions,
      missing,
    },
    configuredForms,
    uptime: formatUptime(deps.uptimeMs),
  };
}
