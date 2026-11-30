import { z } from "zod";

const rawSchema = z.object({
  REDMINE_URL: z.string().url(),
  REDMINE_USERNAME: z.string().min(1).optional(),
  REDMINE_PASSWORD: z.string().min(1).optional(),
  REDMINE_API_KEY: z.string().min(1).optional(),
  REDMINE_TRACKER_REDEMPTION_ID: z.coerce.number().int().positive(),
  REDMINE_ACTIVITY_OVERTIME_ID: z.coerce.number().int().positive(),
  REDMINE_VACATIONS_PROJECT_ID: z.coerce.number().int().positive().optional(),
  REDMINE_REDEMPTION_ACTIVITY_ID: z.coerce.number().int().positive().optional(),
  USER_INITIALS: z.string().min(1).max(6).optional(),
  REDMINE_SYNC_FROM: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "REDMINE_SYNC_FROM must be YYYY-MM-DD")
    .optional(),
  PORT: z.coerce.number().int().positive().default(8787),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
});

export type Env = {
  redmineUrl: string;
  auth: { kind: "apiKey"; apiKey: string } | { kind: "basic"; username: string; password: string };
  redemptionTrackerId: number;
  overtimeActivityId: number;
  /** Project id for the "Urlopy" project; required to create redemptions. */
  vacationsProjectId?: number;
  /** Activity id used for time entries logged on redemption issues. */
  redemptionActivityId?: number;
  /** Override for the initials baked into redemption subjects. Auto-derived from Redmine user if omitted. */
  userInitials?: string;
  /** Floor date (YYYY-MM-DD) for time-entry sync; older entries are skipped. */
  syncFrom?: string;
  port: number;
  logLevel: string;
  /** Wait before each Redmine retry, per attempt. Production uses the client's default; tests shorten it. */
  redmineRetryBackoffMs?: readonly number[];
};

export function loadEnv(
  source: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env,
): Env {
  const parsed = rawSchema.parse(source);

  let auth: Env["auth"];
  if (parsed.REDMINE_API_KEY) {
    auth = { kind: "apiKey", apiKey: parsed.REDMINE_API_KEY };
  } else if (parsed.REDMINE_USERNAME && parsed.REDMINE_PASSWORD) {
    auth = { kind: "basic", username: parsed.REDMINE_USERNAME, password: parsed.REDMINE_PASSWORD };
  } else {
    throw new Error(
      "AUTH_NOT_CONFIGURED: set REDMINE_API_KEY or REDMINE_USERNAME+REDMINE_PASSWORD",
    );
  }

  return {
    redmineUrl: parsed.REDMINE_URL.replace(/\/$/, ""),
    auth,
    redemptionTrackerId: parsed.REDMINE_TRACKER_REDEMPTION_ID,
    overtimeActivityId: parsed.REDMINE_ACTIVITY_OVERTIME_ID,
    ...(parsed.REDMINE_VACATIONS_PROJECT_ID
      ? { vacationsProjectId: parsed.REDMINE_VACATIONS_PROJECT_ID }
      : {}),
    ...(parsed.REDMINE_REDEMPTION_ACTIVITY_ID
      ? { redemptionActivityId: parsed.REDMINE_REDEMPTION_ACTIVITY_ID }
      : {}),
    ...(parsed.USER_INITIALS ? { userInitials: parsed.USER_INITIALS } : {}),
    ...(parsed.REDMINE_SYNC_FROM ? { syncFrom: parsed.REDMINE_SYNC_FROM } : {}),
    port: parsed.PORT,
    logLevel: parsed.LOG_LEVEL,
  };
}
