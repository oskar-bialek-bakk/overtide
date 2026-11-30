import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { FAKE_URL, REDEMPTION_ACTIVITY } from "../../test/helpers/fake-redmine";
import { type TestApp, startTestApp, syncEarnings } from "../../test/helpers/test-app";

let app: TestApp;
beforeAll(() => {
  app = startTestApp();
});
afterAll(() => app.close());

type CreatedRedemption = { issueId: number } & Record<string, unknown>;

type IssueView = {
  data: {
    issue: { id: number; role: string };
    timeEntries: Array<{ hours: number; spentOn: string; comments: string | null }>;
    relations: Array<{ issueFromId: number; allocatedHours: number | null }>;
  };
};

async function readIssue(id: number): Promise<IssueView["data"]> {
  const response = await app.request(`/api/issues/${id}`);
  return ((await response.json()) as IssueView).data;
}

describe("POST /api/redemptions/create", () => {
  it("201: two earnings on one day", async () => {
    await syncEarnings(app, [
      { id: 1101, subject: "R&D - support migracji", hours: 8 },
      { id: 1102, subject: "Inny earning", hours: 8 },
    ]);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 8,
        allocations: [
          { earningId: 1101, hours: 4 },
          { earningId: 1102, hours: 4 },
        ],
      }),
    });

    expect(response.status).toBe(201);
    const { data } = (await response.json()) as { data: CreatedRedemption };
    expect(data).toEqual({
      issueId: expect.any(Number),
      url: `${FAKE_URL}/issues/${data.issueId}`,
      subject: "Odbiór nadgodzin OB 04.05",
    });
    expect(app.redmine.issueSent(data.issueId)).toEqual({
      project_id: 12,
      tracker_id: 19,
      subject: "Odbiór nadgodzin OB 04.05",
      description: "Odbiór 4h z #1101 (R&D - support migracji)\nOdbiór 4h z #1102 (Inny earning)",
      assigned_to_id: 1039,
      start_date: "2026-05-04",
      due_date: "2026-05-04",
    });
    expect(app.redmine.timeEntriesSentTo(data.issueId)).toEqual([
      {
        issue_id: data.issueId,
        hours: 4,
        activity_id: REDEMPTION_ACTIVITY.id,
        spent_on: "2026-05-04",
        comments: "Odbiór 4h z #1101 (R&D - support migracji)",
      },
      {
        issue_id: data.issueId,
        hours: 4,
        activity_id: REDEMPTION_ACTIVITY.id,
        spent_on: "2026-05-04",
        comments: "Odbiór 4h z #1102 (Inny earning)",
      },
    ]);
    expect(app.redmine.relationsSentTo(data.issueId)).toEqual([
      { fromId: 1101, issue_to_id: data.issueId, relation_type: "relates" },
      { fromId: 1102, issue_to_id: data.issueId, relation_type: "relates" },
    ]);
    const mirrored = await readIssue(data.issueId);
    expect(mirrored.issue.role).toBe("redemption");
    expect(mirrored.timeEntries.map((te) => te.hours)).toEqual([4, 4]);
    expect(mirrored.relations.map((r) => [r.issueFromId, r.allocatedHours])).toEqual([
      [1101, 4],
      [1102, 4],
    ]);
  });

  it("201: a description written by the client", async () => {
    await syncEarnings(app, [{ id: 1201, subject: "Earning", hours: 8 }]);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 4,
        allocations: [{ earningId: 1201, hours: 4 }],
        description: "Custom description, not the auto-built one.",
      }),
    });

    expect(response.status).toBe(201);
    const { data } = (await response.json()) as { data: CreatedRedemption };
    expect(app.redmine.issueSent(data.issueId)?.description).toBe(
      "Custom description, not the auto-built one.",
    );
  });

  it("201: a schedule over three days", async () => {
    await syncEarnings(app, [
      { id: 1301, subject: "Duży", hours: 24 },
      { id: 1302, subject: "Mały", hours: 24 },
    ]);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-06",
        totalHours: 24,
        allocations: [
          { earningId: 1301, hours: 16 },
          { earningId: 1302, hours: 8 },
        ],
        daySchedule: [
          { date: "2026-05-04", hours: 8 },
          { date: "2026-05-05", hours: 8 },
          { date: "2026-05-06", hours: 8 },
        ],
      }),
    });

    expect(response.status).toBe(201);
    const { data } = (await response.json()) as { data: CreatedRedemption };
    expect(
      app.redmine.timeEntriesSentTo(data.issueId).map((te) => [te.spent_on, te.hours, te.comments]),
    ).toEqual([
      ["2026-05-04", 5.33, "Odbiór 5.33h z #1301 (Duży)"],
      ["2026-05-04", 2.67, "Odbiór 2.67h z #1302 (Mały)"],
      ["2026-05-05", 5.33, "Odbiór 5.33h z #1301 (Duży)"],
      ["2026-05-05", 2.67, "Odbiór 2.67h z #1302 (Mały)"],
      ["2026-05-06", 5.33, "Odbiór 5.33h z #1301 (Duży)"],
      ["2026-05-06", 2.67, "Odbiór 2.67h z #1302 (Mały)"],
    ]);
  });

  it("201: a time entry Redmine refuses", async () => {
    await syncEarnings(app, [{ id: 1401, subject: "Earning", hours: 8 }]);
    app.redmine.failTimeEntriesFor(1401);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 4,
        allocations: [{ earningId: 1401, hours: 4 }],
      }),
    });

    expect(response.status).toBe(201);
    const { data } = (await response.json()) as { data: CreatedRedemption };
    expect(data).toEqual({
      issueId: expect.any(Number),
      url: `${FAKE_URL}/issues/${data.issueId}`,
      subject: "Odbiór nadgodzin OB 04.05",
      warning: "time entry for earning 1401 on 2026-05-04 failed: failed after 3 attempts",
      retryableOperationId: expect.any(Number),
    });
    expect(app.redmine.relationsSentTo(data.issueId)).toEqual([
      { fromId: 1401, issue_to_id: data.issueId, relation_type: "relates" },
    ]);
    const mirrored = await readIssue(data.issueId);
    expect(mirrored.timeEntries).toEqual([]);
    expect(mirrored.relations.map((r) => r.issueFromId)).toEqual([1401]);
  });

  it("400: more hours than the earning has left", async () => {
    await syncEarnings(app, [{ id: 1501, subject: "Earning", hours: 8 }]);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 10,
        allocations: [{ earningId: 1501, hours: 10 }],
      }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        code: "INSUFFICIENT_REMAINING",
        message: "earning 1501 has 8h remaining, 10h requested",
      },
    });
    expect(app.redmine.issuesNaming(1501)).toEqual([]);
  });

  it("404: an earning that was never synced", async () => {
    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 4,
        allocations: [{ earningId: 1601, hours: 4 }],
      }),
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "EARNING_NOT_MIRRORED", message: "unknown earning(s): 1601" },
    });
  });

  it("500: Redmine down when the issue is created", async () => {
    await syncEarnings(app, [{ id: 1701, subject: "Earning", hours: 8 }]);
    app.redmine.failIssuesFor(1701);

    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 4,
        allocations: [{ earningId: 1701, hours: 4 }],
      }),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "REDMINE_HTTP_503", message: "failed after 3 attempts" },
    });
  });
});

describe("POST /api/redemptions/operations/:id/retry", () => {
  async function createPartialRedemption(earningId: number) {
    await syncEarnings(app, [{ id: earningId, subject: "Earning", hours: 8 }]);
    app.redmine.failTimeEntriesFor(earningId);
    const response = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 4,
        allocations: [{ earningId, hours: 4 }],
      }),
    });
    const { data } = (await response.json()) as {
      data: { issueId: number; retryableOperationId: number };
    };
    return data;
  }

  it("200: a time entry that failed now goes through", async () => {
    const { issueId, retryableOperationId } = await createPartialRedemption(2101);
    app.redmine.recoverTimeEntriesFor(2101);

    const response = await app.request(
      `/api/redemptions/operations/${retryableOperationId}/retry`,
      { method: "POST" },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        id: retryableOperationId,
        status: "success",
        retriedTimeEntries: 1,
        retriedRelations: 0,
      },
    });
    expect(app.redmine.timeEntriesSentTo(issueId)).toEqual([
      {
        issue_id: issueId,
        hours: 4,
        activity_id: REDEMPTION_ACTIVITY.id,
        spent_on: "2026-05-04",
        comments: "Odbiór 4h z #2101 (Earning)",
      },
    ]);
    expect((await readIssue(issueId)).timeEntries.map((te) => te.hours)).toEqual([4]);
  });

  it("200: one of two time entries had already gone through", async () => {
    await syncEarnings(app, [
      { id: 2401, subject: "Przeszedł", hours: 8 },
      { id: 2402, subject: "Odrzucony", hours: 8 },
    ]);
    app.redmine.failTimeEntriesFor(2402);
    const created = await app.request("/api/redemptions/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        startDate: "2026-05-04",
        endDate: "2026-05-04",
        totalHours: 8,
        allocations: [
          { earningId: 2401, hours: 4 },
          { earningId: 2402, hours: 4 },
        ],
      }),
    });
    const { data } = (await created.json()) as {
      data: { issueId: number; retryableOperationId: number };
    };
    app.redmine.recoverTimeEntriesFor(2402);

    const response = await app.request(
      `/api/redemptions/operations/${data.retryableOperationId}/retry`,
      { method: "POST" },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        id: data.retryableOperationId,
        status: "success",
        retriedTimeEntries: 1,
        retriedRelations: 0,
      },
    });
    expect(app.redmine.timeEntriesSentTo(data.issueId).map((te) => te.comments)).toEqual([
      "Odbiór 4h z #2401 (Przeszedł)",
      "Odbiór 4h z #2402 (Odrzucony)",
    ]);
  });

  it("200: Redmine still refusing the time entry", async () => {
    const { retryableOperationId } = await createPartialRedemption(2201);

    const response = await app.request(
      `/api/redemptions/operations/${retryableOperationId}/retry`,
      { method: "POST" },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        id: retryableOperationId,
        status: "partial",
        retriedTimeEntries: 0,
        retriedRelations: 0,
        warning: "time entry for earning 2201 on 2026-05-04 failed: failed after 3 attempts",
      },
    });
  });

  it("200: an operation already completed", async () => {
    const { issueId, retryableOperationId } = await createPartialRedemption(2301);
    app.redmine.recoverTimeEntriesFor(2301);
    await app.request(`/api/redemptions/operations/${retryableOperationId}/retry`, {
      method: "POST",
    });
    const requestsBefore = app.redmine.requestCount();

    const response = await app.request(
      `/api/redemptions/operations/${retryableOperationId}/retry`,
      { method: "POST" },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        id: retryableOperationId,
        status: "success",
        retriedTimeEntries: 0,
        retriedRelations: 0,
      },
    });
    expect(app.redmine.timeEntriesSentTo(issueId)).toHaveLength(1);
    // A completed operation answers from its saved state, without asking Redmine anything.
    expect(app.redmine.requestCount()).toBe(requestsBefore);
  });

  it("400: an id that is not a number", async () => {
    const response = await app.request("/api/redemptions/operations/abc/retry", {
      method: "POST",
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "BAD_ID", message: "id must be a number" },
    });
  });

  it("404: an operation that does not exist", async () => {
    const response = await app.request("/api/redemptions/operations/987654/retry", {
      method: "POST",
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "operation 987654 not found" },
    });
  });
});
