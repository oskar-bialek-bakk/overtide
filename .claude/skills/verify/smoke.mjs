import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const TRACKER = 12;
const OVERTIME = 8;
const OFFICE = 9;
const PROJECT = 3;
const KEY = "klucz-testowy";
const FROM = "2026-01-01";
const USER = { id: 7, login: "test", firstname: "Osoba", lastname: "Testowa" };
const STAMP = "2026-04-15T10:00:00Z";
const LIMIT_MS = 60_000;
const TODAY = Date.parse("2026-04-22T10:00:00Z");
const DAY = /^\d{4}-\d\d-\d\d$/;
const NUMBER = /^\d+$/;

const issue = (id, subject, trackerId, extra = {}) => ({
  id,
  project: { id: PROJECT, name: "Projekt testowy" },
  tracker: { id: trackerId, name: trackerId === TRACKER ? "Odbiór nadgodzin" : "Dev" },
  status: { id: 1, name: "Nowy", is_closed: false },
  author: { id: USER.id },
  subject,
  created_on: STAMP,
  updated_on: STAMP,
  relations: [],
  ...extra,
});
const entry = (id, issueId, hours, activityId, spentOn, comments = "") => ({
  id,
  user: { id: USER.id },
  issue: { id: issueId },
  hours,
  activity: { id: activityId, name: activityId === OVERTIME ? "Nadgodziny" : "W biurze" },
  spent_on: spentOn,
  comments,
  created_on: STAMP,
  updated_on: STAMP,
});

const relation = { id: 501, issue_id: 1001, issue_to_id: 2001, relation_type: "relates" };
const issues = new Map(
  [
    issue(1001, "Nadgodziny A", 1, { relations: [relation] }),
    issue(1002, "Nadgodziny B", 1),
    issue(2001, "Odbiór nadgodzin OT 20.04", TRACKER, { relations: [relation] }),
  ].map((i) => [i.id, i]),
);
const entries = [
  entry(1, 1001, 8, OVERTIME, "2026-04-15"),
  entry(2, 1002, 4, OVERTIME, "2026-04-16"),
  entry(3, 2001, 5, OFFICE, "2026-04-20"),
];
const writes = [];
const rejected = [];
let nextId = 9000;

const matches = (q, contract) =>
  [...q.keys()].length === Object.keys(contract).length &&
  Object.entries(contract).every(([name, pattern]) => pattern.test(q.get(name) ?? ""));

const GET = {
  "/users/current.json": (q) => (matches(q, {}) ? { user: USER } : null),
  "/time_entries.json": (q) => {
    const contract = { user_id: new RegExp(`^${USER.id}$`), from: DAY, limit: /^100$/, offset: NUMBER };
    if (!matches(q, contract)) return null;
    const offset = Number(q.get("offset"));
    const limit = Number(q.get("limit"));
    const found = entries.filter((e) => e.spent_on >= q.get("from"));
    return {
      time_entries: found.slice(offset, offset + limit),
      total_count: found.length,
      offset,
      limit,
    };
  },
  "/issues.json": (q) => {
    const contract = { issue_id: /^\d+(,\d+){0,49}$/, status_id: /^\*$/, include: /^relations$/, limit: /^100$/ };
    if (!matches(q, contract)) return null;
    const ids = q.get("issue_id").split(",").map(Number);
    const found = ids.map((id) => issues.get(id)).filter(Boolean);
    return { issues: found, total_count: found.length };
  },
};

const POST = [
  [
    /^\/issues\.json$/,
    ({ issue: i }) => {
      const created = issue((nextId += 1), i.subject, i.tracker_id, {
        project: { id: i.project_id, name: "Projekt testowy" },
        assigned_to: { id: i.assigned_to_id },
        start_date: i.start_date,
        due_date: i.due_date,
      });
      issues.set(created.id, created);
      return { issue: created };
    },
  ],
  [
    /^\/time_entries\.json$/,
    ({ time_entry: t }) => {
      if (!issues.has(t.issue_id)) return null;
      const created = entry(
        (nextId += 1),
        t.issue_id,
        t.hours,
        t.activity_id,
        t.spent_on,
        t.comments,
      );
      entries.push(created);
      return { time_entry: created };
    },
  ],
  [
    /^\/issues\/(\d+)\/relations\.json$/,
    ({ relation: r }, [, from]) => {
      const source = issues.get(Number(from));
      const target = issues.get(r.issue_to_id);
      if (!source || !target) return null;
      const created = { id: (nextId += 1), issue_id: source.id, ...r };
      source.relations.push(created);
      target.relations.push(created);
      return { relation: created };
    },
  ],
];

const redmine = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  let answer = null;
  if (req.headers["x-redmine-api-key"] === KEY) {
    if (req.method === "GET") answer = GET[url.pathname]?.(url.searchParams) ?? null;
    if (req.method === "POST") {
      const body = JSON.parse(raw);
      writes.push({ path: url.pathname, body });
      const route = POST.find(([pattern]) => pattern.test(url.pathname));
      answer = url.search ? null : (route?.[1](body, route[0].exec(url.pathname)) ?? null);
    }
  }
  if (answer) return send(req.method === "GET" ? 200 : 201, answer);
  rejected.push(`${req.method} ${req.url}`);
  return send(422, { errors: ["żądanie spoza kontraktu atrapy"] });
});

let failures = 0;
const check = (name, actual, expected) => {
  const ok = isDeepStrictEqual(actual, expected);
  if (!ok) failures += 1;
  const detail = ok ? "" : `\n  jest:       ${JSON.stringify(actual)}`;
  const wanted = ok ? "" : `\n  oczekiwane: ${JSON.stringify(expected)}`;
  console.log(`${ok ? "OK  " : "BŁĄD"} ${name}${detail}${wanted}`);
};

const deadline = setTimeout(() => {
  console.error(`BŁĄD scenariusz trwa dłużej niż ${LIMIT_MS / 1000} s`);
  process.exit(1);
}, LIMIT_MS);

await new Promise((done) => redmine.listen(0, "127.0.0.1", done));
for (const name of Object.keys(process.env)) if (name.startsWith("REDMINE_")) delete process.env[name];
Object.assign(process.env, {
  REDMINE_URL: `http://127.0.0.1:${redmine.address().port}`,
  REDMINE_API_KEY: KEY,
  REDMINE_TRACKER_REDEMPTION_ID: String(TRACKER),
  REDMINE_ACTIVITY_OVERTIME_ID: String(OVERTIME),
  REDMINE_VACATIONS_PROJECT_ID: String(PROJECT),
  REDMINE_REDEMPTION_ACTIVITY_ID: String(OFFICE),
  REDMINE_SYNC_FROM: FROM,
  USER_INITIALS: "OT",
  LOG_LEVEL: "error",
});
const RealDate = Date;
const shift = TODAY - RealDate.now();
globalThis.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() + shift]));
  }
  static now() {
    return RealDate.now() + shift;
  }
};
process.chdir(fileURLToPath(new URL("../../../apps/api", import.meta.url)));
const { createApp } = await import("../../../apps/api/src/app.ts");
const { app, env } = createApp({ dbPath: ":memory:" });

const call = async (path, body) => {
  const init =
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        };
  const res = await app.request(`/api${path}`, init);
  return { status: res.status, body: await res.json() };
};
const sync = async () => {
  const { status, body } = await call("/sync", {});
  const r = body.data ?? {};
  return { status, issues: r.issuesUpserted, entries: r.timeEntriesUpserted, relations: r.relationsUpserted };
};
const totals = async () => (await call("/balance")).body.data;
const redemption = (hours) => ({
  startDate: "2026-05-04",
  endDate: "2026-05-05",
  totalHours: hours,
  allocations: [{ earningId: 1002, hours }],
  daySchedule: [
    { date: "2026-05-04", hours: hours / 2 },
    { date: "2026-05-05", hours: hours / 2 },
  ],
});
const comment = "Odbiór 1h z #1002 (Nadgodziny B)";
const timeEntry = (day) => ({
  path: "/time_entries.json",
  body: {
    time_entry: {
      issue_id: 9001,
      hours: 1,
      activity_id: OFFICE,
      spent_on: day,
      comments: comment,
    },
  },
});
const EXPECTED_WRITES = [
  {
    path: "/issues.json",
    body: {
      issue: {
        project_id: PROJECT,
        tracker_id: TRACKER,
        subject: "Odbiór nadgodzin OT 04-05.05",
        description: "Odbiór 2h z #1002 (Nadgodziny B)",
        assigned_to_id: USER.id,
        start_date: "2026-05-04",
        due_date: "2026-05-05",
      },
    },
  },
  timeEntry("2026-05-04"),
  timeEntry("2026-05-05"),
  {
    path: "/issues/1002/relations.json",
    body: { relation: { issue_to_id: 9001, relation_type: "relates" } },
  },
];

try {
  if (new URL(env.redmineUrl).port !== String(redmine.address().port)) {
    throw new Error("API nie używa atrapy Redmine, przerywam przed pierwszym żądaniem");
  }
  const first = await sync();
  check("synchronizacja: zgłoszenia, wpisy, relacje", first, { status: 200, issues: 3, entries: 3, relations: 2 });
  const before = { earned: 12, redeemed: 5, available: 7, unlinkedHours: 0 };
  check("saldo po synchronizacji", await totals(), before);
  check("synchronizacja nic nie zapisuje w Redmine", writes, []);
  const tooMuch = await call("/redemptions/create", redemption(6));
  check(
    "odbiór ponad pozostałe godziny odrzucony z właściwym kodem",
    [tooMuch.status, tooMuch.body.error?.code],
    [400, "INSUFFICIENT_REMAINING"],
  );
  check("odrzucony odbiór nic nie zapisuje", writes, []);
  const created = await call("/redemptions/create", redemption(2));
  check("odbiór 2 h utworzony", [created.status, created.body.data?.warning ?? null], [201, null]);
  check("pełna treść zapisów w Redmine", writes, EXPECTED_WRITES);
  const after = { earned: 12, redeemed: 7, available: 5, unlinkedHours: 0 };
  check("saldo po odbiorze", await totals(), after);
  const second = await sync();
  check("ponowna synchronizacja przetwarza te same dane", second, { status: 200, issues: 4, entries: 5, relations: 4 });
  check("saldo bez zmian po ponownej synchronizacji", await totals(), after);
  check("ponowna synchronizacja nic nie zapisuje", writes, EXPECTED_WRITES);
  check("żadne żądanie nie wyszło poza kontrakt atrapy", rejected, []);
} catch (err) {
  failures += 1;
  console.error(`BŁĄD ${err.stack}`);
} finally {
  clearTimeout(deadline);
  redmine.close();
}
console.log(failures ? `NIE PRZESZŁO: ${failures}` : "PRZESZŁO");
process.exit(failures ? 1 : 0);
