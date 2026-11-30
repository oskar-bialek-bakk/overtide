import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fakeEnv } from "../../test/helpers/fake-redmine";
import { type TestApp, startTestApp, syncEarnings } from "../../test/helpers/test-app";

let app: TestApp;
beforeAll(() => {
  const { vacationsProjectId: _unset, ...env } = fakeEnv;
  app = startTestApp(env);
});
afterAll(() => app.close());

describe("POST /api/redemptions/create, without REDMINE_VACATIONS_PROJECT_ID", () => {
  it("500: a valid redemption", async () => {
    await syncEarnings(app, [{ id: 3101, subject: "Earning", hours: 8 }]);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 4,
        allocations: [{ earningId: 3101, hours: 4 }],
      }),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "CONFIG_MISSING", message: "REDMINE_VACATIONS_PROJECT_ID not configured" },
    });
    expect(app.redmine.issuesNaming(3101)).toEqual([]);
  });
});
