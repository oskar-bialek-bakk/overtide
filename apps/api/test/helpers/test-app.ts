import { createApp } from "../../src/app";
import type { Env } from "../../src/config/env";
import { type FakeRedmine, fakeEnv, startFakeRedmine } from "./fake-redmine";

/** The whole API on an in-memory database, talking to a fake Redmine. */
export function startTestApp(env: Env = fakeEnv) {
  const redmine = startFakeRedmine();
  const { app } = createApp({ dbPath: ":memory:", env });
  return {
    redmine,
    request: (path: string, init?: RequestInit) => app.request(path, init),
    close: () => redmine.close(),
  };
}

export type TestApp = ReturnType<typeof startTestApp>;

/** Puts earnings in Redmine and mirrors them the way production does, through a sync. */
export async function syncEarnings(
  app: TestApp,
  earnings: Array<{ id: number; subject: string; hours: number }>,
): Promise<void> {
  for (const e of earnings) app.redmine.addEarning(e.id, e.subject, e.hours);
  const response = await app.request("/api/sync", { method: "POST" });
  if (response.status !== 200) {
    throw new Error(`sync failed: ${response.status} ${await response.text()}`);
  }
}

export type { FakeRedmine };
