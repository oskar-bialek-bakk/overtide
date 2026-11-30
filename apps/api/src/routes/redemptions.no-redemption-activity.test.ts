import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fakeEnv } from "../../test/helpers/fake-redmine";
import { type TestApp, startTestApp, syncEarnings } from "../../test/helpers/test-app";

let app: TestApp;
beforeAll(() => {
  const { redemptionActivityId: _unset, ...env } = fakeEnv;
  app = startTestApp(env);
});
afterAll(() => app.close());

describe("POST /api/redemptions/create, without REDMINE_REDEMPTION_ACTIVITY_ID", () => {
  it("500: a valid redemption", async () => {
    await syncEarnings(app, [{ id: 3201, subject: "Earning", hours: 8 }]);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 4,
        allocations: [{ earningId: 3201, hours: 4 }],
      }),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "CONFIG_MISSING", message: "REDMINE_REDEMPTION_ACTIVITY_ID not configured" },
    });
    expect(app.redmine.issuesNaming(3201)).toEqual([]);
  });
});

describe("POST /api/redemptions/operations/:id/retry, without REDMINE_REDEMPTION_ACTIVITY_ID", () => {
  it("500: any operation", async () => {
    const response = await app.request("/api/redemptions/operations/1/retry", { method: "POST" });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "CONFIG_MISSING", message: "REDMINE_REDEMPTION_ACTIVITY_ID not configured" },
    });
  });
});
