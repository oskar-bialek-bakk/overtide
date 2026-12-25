import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../apps/api");
const TRACKER = 12;
const OVERTIME = 8;
const OFFICE = 9;
const USER = { id: 7, login: "test", firstname: "Osoba", lastname: "Testowa" };
const STAMP = "2026-04-15T10:00:00Z";

const issue = (id, subject, trackerId, relations = []) => ({
  id,
  project: { id: 3, name: "Projekt testowy" },
  tracker: { id: trackerId, name: trackerId === TRACKER ? "Odbiór nadgodzin" : "Dev" },
  status: { id: 1, name: "Nowy", is_closed: false },
  author: { id: USER.id },
  subject,
  created_on: STAMP,
  updated_on: STAMP,
  relations,
});
const entry = (id, issueId, hours, activityId, spentOn) => ({
  id,
  user: { id: USER.id },
  issue: { id: issueId },
  hours,
  activity: { id: activityId, name: activityId === OVERTIME ? "Nadgodziny" : "W biurze" },
  spent_on: spentOn,
  comments: "",
  created_on: STAMP,
  updated_on: STAMP,
});

const relation = { id: 501, issue_id: 1001, issue_to_id: 2001, relation_type: "relates" };
const issues = new Map(
  [
    issue(1001, "Nadgodziny A", 1, [relation]),
    issue(1002, "Nadgodziny B", 1),
    issue(2001, "Odbiór nadgodzin OT 20.04", TRACKER, [relation]),
  ].map((i) => [i.id, i]),
);
const entries = [
  entry(1, 1001, 8, OVERTIME, "2026-04-15"),
  entry(2, 1002, 4, OVERTIME, "2026-04-16"),
  entry(3, 2001, 5, OFFICE, "2026-04-20"),
];
const writes = [];
let nextId = 9000;

const redmine = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (req.method === "GET") {
    if (url.pathname === "/users/current.json") return send(200, { user: USER });
    if (url.pathname === "/time_entries.json") {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 100);
      const page = entries.slice(offset, offset + limit);
      return send(200, { time_entries: page, total_count: entries.length, offset, limit });
    }
    if (url.pathname === "/issues.json") {
      const ids = (url.searchParams.get("issue_id") ?? "").split(",").map(Number);
      const found = ids.map((id) => issues.get(id)).filter(Boolean);
      return send(200, { issues: found, total_count: found.length });
    }
    return send(404, {});
  }
  const body = JSON.parse(raw || "{}");
  writes.push(`${req.method} ${url.pathname}`);
  nextId += 1;
  if (url.pathname === "/issues.json") {
    const created = issue(nextId, body.issue.subject, body.issue.tracker_id);
    issues.set(created.id, created);
    return send(201, { issue: created });
  }
  if (url.pathname === "/time_entries.json") {
    const t = body.time_entry;
    const created = entry(nextId, t.issue_id, t.hours, t.activity_id, t.spent_on);
    entries.push(created);
    return send(201, { time_entry: created });
  }
  const from = /^\/issues\/(\d+)\/relations\.json$/.exec(url.pathname);
  if (from) {
    const created = {
      id: nextId,
      issue_id: Number(from[1]),
      issue_to_id: body.relation.issue_to_id,
      relation_type: "relates",
    };
    issues.get(created.issue_id)?.relations.push(created);
    issues.get(created.issue_to_id)?.relations.push(created);
    return send(201, { relation: created });
  }
  return send(404, {});
});

const listen = (server) =>
  new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
const freePort = async () => {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((done) => probe.close(done));
  return port;
};

let failures = 0;
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  const wanted = ok ? "" : `, oczekiwane ${JSON.stringify(expected)}`;
  console.log(`${ok ? "OK  " : "BŁĄD"} ${name}: ${JSON.stringify(actual)}${wanted}`);
};

const redminePort = await listen(redmine);
const port = await freePort();
const base = `http://127.0.0.1:${port}/api`;
const api = spawn(process.execPath, ["src/index.ts"], {
  cwd: API_DIR,
  stdio: ["ignore", "ignore", "inherit"],
  env: {
    ...process.env,
    DB_PATH: ":memory:",
    PORT: String(port),
    REDMINE_URL: `http://127.0.0.1:${redminePort}`,
    REDMINE_API_KEY: "klucz-testowy",
    REDMINE_TRACKER_REDEMPTION_ID: String(TRACKER),
    REDMINE_ACTIVITY_OVERTIME_ID: String(OVERTIME),
    REDMINE_VACATIONS_PROJECT_ID: "3",
    REDMINE_REDEMPTION_ACTIVITY_ID: String(OFFICE),
    REDMINE_SYNC_FROM: "2026-01-01",
    USER_INITIALS: "OT",
    LOG_LEVEL: "error",
  },
});

const call = async (path, body) => {
  const init =
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        };
  const res = await fetch(`${base}${path}`, init);
  return { status: res.status, body: await res.json() };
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

try {
  let up = false;
  for (let i = 0; i < 50 && !up; i += 1) {
    up = await fetch(`${base}/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (!up) await new Promise((r) => setTimeout(r, 200));
  }
  if (!up) throw new Error("API nie wstało w 10 s");
  check("synchronizacja", (await call("/sync", {})).status, 200);
  const before = { earned: 12, redeemed: 5, available: 7, unlinkedHours: 0 };
  check("saldo po synchronizacji", await totals(), before);
  check("synchronizacja nic nie zapisuje w Redmine", writes, []);
  const tooMuch = await call("/redemptions/create", redemption(6));
  check("odbiór ponad pozostałe godziny odrzucony", tooMuch.status >= 400, true);
  check("odrzucony odbiór nic nie zapisuje", writes, []);
  const created = await call("/redemptions/create", redemption(2));
  check("odbiór 2 h utworzony", [created.status, created.body.data?.warning ?? null], [201, null]);
  check("zapisy w atrapie Redmine", writes, [
    "POST /issues.json",
    "POST /time_entries.json",
    "POST /time_entries.json",
    "POST /issues/1002/relations.json",
  ]);
  const after = { earned: 12, redeemed: 7, available: 5, unlinkedHours: 0 };
  check("saldo po odbiorze", await totals(), after);
  check("ponowna synchronizacja", (await call("/sync", {})).status, 200);
  check("saldo bez zmian po ponownej synchronizacji", await totals(), after);
} catch (err) {
  failures += 1;
  console.error(`BŁĄD ${err.message}`);
} finally {
  api.kill();
  redmine.close();
}
console.log(failures ? `NIE PRZESZŁO: ${failures}` : "PRZESZŁO");
process.exit(failures ? 1 : 0);
