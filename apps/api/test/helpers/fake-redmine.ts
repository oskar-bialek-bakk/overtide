import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import type { Env } from "../../src/config/env";

/**
 * An in-memory Redmine for route tests: it serves the endpoints the app calls,
 * keeps every issue, time entry and relation the app creates, and can be told
 * to fail time entries for chosen earnings.
 */

type FakeIssue = {
  id: number;
  project: { id: number; name: string };
  tracker: { id: number; name: string };
  status: { id: number; name: string; is_closed: boolean };
  subject: string;
  description?: string;
  assigned_to?: { id: number };
  author?: { id: number };
  start_date?: string;
  due_date?: string;
  created_on: string;
  updated_on: string;
  relations: Array<{ id: number; issue_id: number; issue_to_id: number; relation_type: string }>;
};

type FakeTimeEntry = {
  id: number;
  user: { id: number };
  issue: { id: number };
  hours: number;
  activity: { id: number; name: string };
  spent_on: string;
  comments: string | null;
  created_on: string;
  updated_on: string;
};

export type ReceivedIssue = {
  project_id: number;
  tracker_id: number;
  subject: string;
  description?: string;
  assigned_to_id?: number;
  start_date: string;
  due_date: string;
};
export type ReceivedTimeEntry = {
  issue_id: number;
  hours: number;
  activity_id: number;
  spent_on: string;
  comments?: string;
};
export type ReceivedRelation = { fromId: number; issue_to_id: number; relation_type: string };

export const FAKE_URL = "https://redmine.fake";
const FAKE_API_KEY = "fake-key";
export const USER = { id: 1039, login: "oskar.bialek", firstname: "Oskar", lastname: "Białek" };
export const OVERTIME_ACTIVITY = { id: 7, name: "Nadgodziny" };
export const REDEMPTION_ACTIVITY = { id: 8, name: "W biurze" };
export const REDEMPTION_TRACKER_ID = 19;
export const VACATIONS_PROJECT = { id: 12, name: "urlopy" };

export const fakeEnv: Env = {
  redmineUrl: FAKE_URL,
  auth: { kind: "apiKey", apiKey: FAKE_API_KEY },
  redemptionTrackerId: REDEMPTION_TRACKER_ID,
  overtimeActivityId: OVERTIME_ACTIVITY.id,
  vacationsProjectId: VACATIONS_PROJECT.id,
  redemptionActivityId: REDEMPTION_ACTIVITY.id,
  port: 0,
  logLevel: "silent",
  redmineRetryBackoffMs: [0, 0, 0],
};

const STAMP = "2026-05-04T10:00:00Z";

export function startFakeRedmine() {
  const issues = new Map<number, FakeIssue>();
  const timeEntries: FakeTimeEntry[] = [];
  const received = {
    issues: [] as ReceivedIssue[],
    timeEntries: [] as ReceivedTimeEntry[],
    relations: [] as ReceivedRelation[],
  };
  const failingTimeEntriesFor = new Set<number>();
  const failingIssuesFor = new Set<number>();
  const issueBodies = new Map<number, ReceivedIssue>();
  let nextIssueId = 900_000;
  let nextTimeEntryId = 800_000;
  let nextRelationId = 700_000;
  let requestCount = 0;

  const server = setupServer(
    // Real Redmine's API-key auth: a request without the key gets a 401; with it, the next handler answers.
    http.all(`${FAKE_URL}/*`, ({ request }) => {
      requestCount += 1;
      return request.headers.get("x-redmine-api-key") === FAKE_API_KEY
        ? undefined
        : HttpResponse.json({}, { status: 401 });
    }),
    http.get(`${FAKE_URL}/users/current.json`, () => HttpResponse.json({ user: USER })),
    http.get(`${FAKE_URL}/time_entries.json`, ({ request }) => {
      const url = new URL(request.url);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 100);
      // Like Redmine, `from` keeps entries spent on that day or later.
      const from = url.searchParams.get("from");
      const matching = from ? timeEntries.filter((te) => te.spent_on >= from) : timeEntries;
      const page = matching.slice(offset, offset + limit);
      return HttpResponse.json({
        time_entries: page,
        total_count: matching.length,
        offset,
        limit,
      });
    }),
    http.get(`${FAKE_URL}/issues.json`, ({ request }) => {
      const ids = (new URL(request.url).searchParams.get("issue_id") ?? "").split(",").map(Number);
      const found = ids.flatMap((id) => {
        const issue = issues.get(id);
        return issue ? [issue] : [];
      });
      return HttpResponse.json({ issues: found, total_count: found.length });
    }),
    http.post(`${FAKE_URL}/issues.json`, async ({ request }) => {
      const { issue: body } = (await request.json()) as { issue: ReceivedIssue };
      const earningIds = [...(body.description ?? "").matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
      if (earningIds.some((id) => failingIssuesFor.has(id))) {
        return HttpResponse.json({ errors: ["fake outage"] }, { status: 503 });
      }
      received.issues.push(body);
      const issue: FakeIssue = {
        id: nextIssueId++,
        project: { id: body.project_id, name: VACATIONS_PROJECT.name },
        tracker: { id: body.tracker_id, name: "Odbiór nadgodzin" },
        status: { id: 1, name: "Nowe", is_closed: false },
        subject: body.subject,
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.assigned_to_id !== undefined ? { assigned_to: { id: body.assigned_to_id } } : {}),
        author: { id: USER.id },
        start_date: body.start_date,
        due_date: body.due_date,
        created_on: STAMP,
        updated_on: STAMP,
        relations: [],
      };
      issues.set(issue.id, issue);
      issueBodies.set(issue.id, body);
      return HttpResponse.json({ issue }, { status: 201 });
    }),
    http.post(`${FAKE_URL}/time_entries.json`, async ({ request }) => {
      const { time_entry: body } = (await request.json()) as { time_entry: ReceivedTimeEntry };
      const earningId = Number(/#(\d+)/.exec(body.comments ?? "")?.[1]);
      if (failingTimeEntriesFor.has(earningId)) {
        return HttpResponse.json({ errors: ["fake outage"] }, { status: 503 });
      }
      received.timeEntries.push(body);
      const entry: FakeTimeEntry = {
        id: nextTimeEntryId++,
        user: { id: USER.id },
        issue: { id: body.issue_id },
        hours: body.hours,
        activity: REDEMPTION_ACTIVITY,
        spent_on: body.spent_on,
        comments: body.comments ?? null,
        created_on: STAMP,
        updated_on: STAMP,
      };
      timeEntries.push(entry);
      return HttpResponse.json({ time_entry: entry }, { status: 201 });
    }),
    http.post(`${FAKE_URL}/issues/:id/relations.json`, async ({ request, params }) => {
      const fromId = Number(params.id);
      const { relation: body } = (await request.json()) as {
        relation: { issue_to_id: number; relation_type: string };
      };
      received.relations.push({ fromId, ...body });
      const relation = {
        id: nextRelationId++,
        issue_id: fromId,
        issue_to_id: body.issue_to_id,
        relation_type: body.relation_type,
      };
      issues.get(fromId)?.relations.push(relation);
      issues.get(body.issue_to_id)?.relations.push(relation);
      return HttpResponse.json({ relation }, { status: 201 });
    }),
  );
  server.listen({ onUnhandledRequest: "error" });

  return {
    received,
    /** An earning: an issue with `hours` of overtime logged on it today, so an incremental sync sees it. */
    addEarning(id: number, subject: string, hours: number) {
      const now = new Date().toISOString();
      issues.set(id, {
        id,
        project: { id: 1, name: "P" },
        tracker: { id: 5, name: "Dev" },
        status: { id: 1, name: "Open", is_closed: false },
        subject,
        created_on: "2026-04-01T00:00:00Z",
        updated_on: "2026-04-01T00:00:00Z",
        relations: [],
      });
      timeEntries.push({
        id: nextTimeEntryId++,
        user: { id: USER.id },
        issue: { id },
        hours,
        activity: OVERTIME_ACTIVITY,
        spent_on: now.slice(0, 10),
        comments: null,
        created_on: now,
        updated_on: now,
      });
    },
    /** How many requests the app has sent to Redmine so far. */
    requestCount() {
      return requestCount;
    },
    failTimeEntriesFor(earningId: number) {
      failingTimeEntriesFor.add(earningId);
    },
    recoverTimeEntriesFor(earningId: number) {
      failingTimeEntriesFor.delete(earningId);
    },
    /** Answer 503 to a new issue whose description names this earning. */
    failIssuesFor(earningId: number) {
      failingIssuesFor.add(earningId);
    },
    issueSent(issueId: number) {
      return issueBodies.get(issueId);
    },
    issuesNaming(earningId: number) {
      return received.issues.filter((i) => (i.description ?? "").includes(`#${earningId}`));
    },
    timeEntriesSentTo(issueId: number) {
      return received.timeEntries.filter((te) => te.issue_id === issueId);
    },
    relationsSentTo(issueId: number) {
      return received.relations.filter((r) => r.issue_to_id === issueId);
    },
    close() {
      server.close();
    },
  };
}

export type FakeRedmine = ReturnType<typeof startFakeRedmine>;
