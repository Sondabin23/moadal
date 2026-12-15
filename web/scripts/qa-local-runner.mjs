import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import sharp from "sharp";
import { runBrowserQa } from "./qa-local-browser.mjs";

const root = join(import.meta.dirname, "..");
const requireTools = createRequire(join(root, "tmp", "qa-20261122-tools", "package.json"));
const { PGlite } = requireTools("@electric-sql/pglite");
const { PGLiteSocketServer } = requireTools("@electric-sql/pglite-socket");
const { chromium } = requireTools("playwright-core");
let origin;
const password = randomBytes(18).toString("hex");
const cronSecret = randomBytes(24).toString("hex");
const records = [];
const photosInStorage = new Map();
let failStorageDeletes = false;

async function check(id, fn) {
  try {
    const evidence = await fn();
    records.push({ id, result: "PASS", evidence });
    console.log(`PASS ${id}${evidence ? ` | ${evidence}` : ""}`);
  } catch (error) {
    const message = error.message;
    records.push({ id, result: "FAIL", evidence: message });
    console.log(`FAIL ${id} | ${message}`);
  }
}

async function api(path, { person, method = "GET", body, status = 200, requestOrigin = origin } = {}) {
  const headers = { Origin: requestOrigin };
  if (person?.cookie) headers.Cookie = person.cookie;
  if (body && !(body instanceof FormData)) headers["Content-Type"] = "application/json";
  const response = await fetch(requestOrigin + (path === "/api/health" || path === "/" ? path : "/api/v1" + path), {
    headers, method, body: body instanceof FormData ? body : body && JSON.stringify(body),
    signal: AbortSignal.timeout(90_000), redirect: "manual",
  });
  const type = response.headers.get("content-type") || "";
  const payload = type.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, status, `${method} ${path}: expected ${status}, received ${response.status}${Buffer.isBuffer(payload) ? "" : " " + JSON.stringify(payload)}`);
  return { payload, response };
}

const signup = (username, extra = {}, status = 201) => api("/auth/signup", {
  method: "POST", status, body: { username, password, confirmPassword: password, verificationMethod: "password", ...extra },
});

async function login(username, secret = password, status = 200) {
  const { payload, response } = await api("/auth/login", { method: "POST", status, body: { identifier: username, password: secret } });
  if (status !== 200) return { payload, response };
  return { ...payload.user, cookie: response.headers.get("set-cookie")?.split(";")[0], response };
}

async function handleStorage(request, reply) {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  const method = request.method;
  const bucketPath = "/storage/v1/object/qa-photos";
  const key = decodeURIComponent(pathname.replace(/^\/storage\/v1\/object\/(?:authenticated\/)?qa-photos\//, ""));
  const json = (status, payload) => {
    reply.writeHead(status, { "Content-Type": "application/json" });
    reply.end(JSON.stringify(payload));
  };
  if (pathname === "/storage/v1/bucket/qa-photos" && method === "GET") {
    return json(200, { id: "qa-photos", name: "qa-photos", public: false });
  }
  if (method === "POST" && pathname.startsWith(bucketPath + "/")) {
    const body = Buffer.concat(await Array.fromAsync(request));
    const type = request.headers["content-type"];
    if (type?.startsWith("multipart/form-data")) {
      const form = await new Response(body, { headers: { "Content-Type": type } }).formData();
      const file = [...form.values()].find(value => value instanceof File);
      photosInStorage.set(key, { type: file.type, body: Buffer.from(await file.arrayBuffer()) });
    } else photosInStorage.set(key, { type, body });
    return json(200, { Key: "qa-photos/" + key });
  }
  if (method === "DELETE" && pathname === bucketPath) {
    if (failStorageDeletes) return json(503, { statusCode: "503", message: "Fixture outage" });
    const { prefixes } = JSON.parse(Buffer.concat(await Array.fromAsync(request)).toString());
    for (const prefix of prefixes) photosInStorage.delete(prefix);
    return json(200, []);
  }
  if (method === "GET" && photosInStorage.has(key)) {
    const stored = photosInStorage.get(key);
    reply.writeHead(200, { "Content-Type": stored.type || "application/octet-stream" });
    return reply.end(stored.body);
  }
  json(404, { statusCode: "404", message: "Fixture object not found" });
}

const db = await PGlite.create();
// In development, separate Next route bundles can hold separate idle pools.
const socket = new PGLiteSocketServer({ db, host: "127.0.0.1", port: 0, maxConnections: 96 });
const storage = createServer((request, reply) => {
  void handleStorage(request, reply).catch(error => {
    console.error("Storage fixture:", error.message);
    reply.writeHead(500).end();
  });
});
let next;

try {
  await db.exec("CREATE ROLE anon; CREATE ROLE authenticated;");
  for (const file of ["0000_left_leader.sql", "0001_private_access.sql", "0003_app_role.sql",
    "0004_login_lockout_visibility.sql", "0005_calendar_photo_cover.sql", "0006_photo_event_link.sql",
    "0007_event_recurrence.sql", "0008_storage_deletions.sql", "0009_event_rsvps.sql",
    "0010_recovery_default_team_reactions.sql", "0011_event_comments_checklist_expenses.sql"]) {
    await db.exec(await readFile(join(root, "drizzle-postgres", file), "utf8"));
  }
  await socket.start();
  await new Promise((resolve, reject) => {
    storage.once("error", reject);
    storage.listen(0, "127.0.0.1", resolve);
  });
  const address = socket.getServerConn();
  const dbPort = Number(String(address).split(":").at(-1));
  assert.ok(dbPort > 0, `Invalid QA DB address: ${address}`);
  const portReservation = createServer();
  await new Promise((resolve, reject) => {
    portReservation.once("error", reject);
    portReservation.listen(0, "127.0.0.1", resolve);
  });
  const appPort = portReservation.address().port;
  await new Promise(resolve => portReservation.close(resolve));
  origin = `http://localhost:${appPort}`;
  const externalSettings = [
    "DATABASE_URL",
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_STORAGE_BUCKET",
    "RESEND_API_KEY",
    "MOADAL_EMAIL_FROM",
    "MOADAL_ENABLE_SOCIAL_LOGIN",
    "MOADAL_ENABLE_MOBILE_AUTH",
    "SOLAPI_API_KEY",
    "SOLAPI_API_SECRET",
    "MOADAL_SMS_FROM",
    "MOADAL_SMS_PEPPER",
    "PORTONE_STORE_ID",
    "PORTONE_CHANNEL_KEY",
    "PORTONE_API_SECRET",
    "MOADAL_VAPID_SUBJECT",
    "MOADAL_VAPID_PUBLIC_KEY",
    "MOADAL_VAPID_PRIVATE_KEY",
    "MOADAL_PUSH_DELIVERY_ENABLED",
    "CRON_SECRET",
  ];
  const blankServiceSettings = Object.fromEntries(externalSettings.map(name => [name, ""]));
  const env = {
    ...blankServiceSettings,
    PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, USERPROFILE: process.env.USERPROFILE,
    TEMP: process.env.TEMP, TMP: process.env.TMP,
    MOADAL_LOCAL_QA: "1", MOADAL_QA_DB_PORT: String(dbPort), NEXT_TELEMETRY_DISABLED: "1",
    NODE_OPTIONS: "--require ./scripts/qa-local-preload.cjs",
    DATABASE_URL: `postgresql://postgres@127.0.0.1:${dbPort}/postgres`,
    SUPABASE_URL: `http://127.0.0.1:${storage.address().port}`,
    SUPABASE_SECRET_KEY: "qa-local-placeholder", SUPABASE_STORAGE_BUCKET: "qa-photos",
    CRON_SECRET: cronSecret,
    TZ: "Asia/Seoul",
  };
  next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(appPort)], {
    cwd: root, env, stdio: ["ignore", "ignore", "inherit"], windowsHide: true,
  });
  let ready = false;
  for (let attempt = 0; attempt < 100 && next.exitCode === null; attempt++) {
    try {
      const health = await fetch(origin + "/api/health", { signal: AbortSignal.timeout(10_000) });
      ready = health.ok && (await health.json()).status === "ok";
    } catch { /* Next starts and compiles the health route on first request. */ }
    if (ready) break;
    await delay(350);
  }
  assert.ok(ready, "Next.js, PostgreSQL, and the local Storage fixture must be ready.");
  {
    let owner, member, outsider, admin, team, photo, event, joinRequest, signupAccount;
    let photoForm;
    const teamPath = () => `/teams/${team.id}`;
    const mutation = (path, person, method, body, status = 200) => api(path, { person, method, body, status });
    const profile = (person, status = 200) => api("/users/me", { person, status });
    const now = new Date();
    const month = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" })
      .formatToParts(now).filter(x => x.type === "year" || x.type === "month").map(x => x.value).join("-");
    const day = month + "-12";
    const date = (fromNow) => new Date(Date.now() + fromNow).toISOString();
    const eventBody = (title, extra = {}) => ({
      title, category: "trip", startAt: day, endAt: day, allDay: true, ...extra,
    });

    await check("BASE-01", async () => {
      const { payload, response } = await api("/");
      assert.match(payload.toString(), /모아달|MOADAL/);
      assert.equal(response.headers.get("x-frame-options"), "DENY");
      const csp = response.headers.get("content-security-policy") || "";
      assert.match(csp, /frame-ancestors 'none'/);
      assert.match(csp, /object-src 'none'/);
      assert.match(csp, /script-src 'self'[^;]*https:\/\/cdn\.portone\.io/);
      await api("/api/health");
      return "homepage, DB and Storage readiness";
    });
    await check("BASE-02", async () => {
      await api("/auth/login", { method: "POST", body: {}, status: 400, requestOrigin: origin.replace("localhost", "127.0.0.1") });
    });
    await check("AUTH-01", async () => {
      await signup("qamismatch", { confirmPassword: "wrong" }, 400);
      await signup("qaweak", { password: "password1", confirmPassword: "password1" }, 400);
      await signup("qaowner");
      await signup("qaowner", {}, 409);
      owner = await login("qaowner");
      assert.ok(owner.cookie && !owner.isAdmin);
      const { rows } = await db.query("select password_hash from moadal_private.users where id=$1", [owner.id]);
      assert.match(rows[0].password_hash, /argon2id.*m=19456,t=2,p=1/);
      assert.doesNotMatch(owner.response.headers.get("set-cookie"), /Max-Age|Expires/i);
    });
    await check("AUTH-02", async () => {
      await api("/auth/me", { status: 401 });
      await signup("qamember");
      await signup("qaoutsider");
      await signup("qaoperator");
      await db.query("update moadal_private.users set is_admin=true where username=$1", ["qaoperator"]);
      member = await login("qamember");
      outsider = await login("qaoutsider");
      admin = await login("qaoperator");
      assert.equal((await api("/auth/me", { person: owner })).payload.user.id, owner.id);
      const anotherSession = await login("qaowner");
      await mutation("/auth/logout", anotherSession, "POST");
      await api("/auth/me", { person: anotherSession, status: 401 });
      const expiring = await login("qaoutsider");
      await mutation("/auth/activity", expiring, "POST");
      await db.query("update moadal_private.sessions set expires_at=$1 where user_id=$2", [Date.now() - 10, expiring.id]);
      await api("/auth/me", { person: expiring, status: 401 });
      outsider = await login("qaoutsider");
    });
    await check("AUTH-03", async () => {
      const options = (await api("/auth/verification-options")).payload;
      const oauth = (await api("/auth/oauth/options")).payload;
      assert.deepEqual(options, { email: false, sms: false, pass: false });
      assert.deepEqual(oauth, { google: false, kakao: false });
    });
    await check("TEAM-01", async () => {
      await mutation("/teams", owner, "POST", { name: " " }, 400);
      team = (await mutation("/teams", owner, "POST", { name: "모아달 QA팀" }, 201)).payload.team;
      assert.ok(team.id && team.inviteCode);
      assert.ok((await api("/teams", { person: owner })).payload.teams.some(x => x.id === team.id));
      await api(teamPath() + "/home", { person: owner });
      await api(teamPath() + "/home", { person: outsider, status: 403 });
    });
    await check("TEAM-02", async () => {
      await api(`/teams/invite-preview?code=${team.inviteCode}`, { person: member });
      joinRequest = (await mutation("/teams/join", member, "POST", { code: team.inviteCode }, 202)).payload.request;
      await mutation("/teams/join", member, "POST", { code: team.inviteCode }, 409);
      await api(teamPath(), { person: member, status: 403 });
      assert.ok((await api("/teams/join-requests/mine", { person: member })).payload.requests.some(x => x.id === joinRequest.id));
      assert.ok((await api(teamPath() + "/join-requests", { person: owner })).payload.requests.some(x => x.id === joinRequest.id));
      const approval = teamPath() + `/join-requests/${joinRequest.id}/approve`;
      await mutation(approval, member, "POST", undefined, 403);
      await mutation(approval, owner, "POST");
      await mutation(approval, owner, "POST", undefined, 409);
      assert.ok((await api(teamPath() + "/members", { person: owner })).payload.members.length === 2);
    });
    await check("TEAM-03", async () => {
      const grant = teamPath() + `/members/${member.id}/invite-permission`;
      await mutation(grant, member, "PATCH", { canInvite: true }, 403);
      await mutation(grant, owner, "PATCH", { canInvite: true });
      assert.equal((await api(teamPath(), { person: member })).payload.team.inviteCode, team.inviteCode);
      const request = (await mutation("/teams/join", outsider, "POST", { code: team.inviteCode }, 202)).payload.request;
      await mutation(teamPath() + `/join-requests/${request.id}/reject`, owner, "POST");
      await api(teamPath(), { person: outsider, status: 403 });
      await mutation(grant, owner, "PATCH", { canInvite: false });
      assert.ok(!(await api(teamPath(), { person: member })).payload.team.inviteCode);
      const rotate = (await mutation(teamPath() + "/invite-code", owner, "POST")).payload.team;
      assert.notEqual(rotate.inviteCode, team.inviteCode);
      await api(`/teams/invite-preview?code=${team.inviteCode}`, { person: outsider, status: 404 });
      team = rotate;
    });
    await check("TEAM-04", async () => {
      const result = (await mutation(teamPath() + "/my-nickname", member, "PATCH", { nickname: "팀 닉네임" })).payload;
      assert.equal(result.team.teamNickname, "팀 닉네임");
      assert.notEqual((await profile(member)).payload.user.nickname, "팀 닉네임");
    });
    await check("CAL-01", async () => {
      const base = teamPath() + "/events";
      for (let index = 1; index <= 8; index++) {
        const { payload } = await mutation(base, index === 1 ? member : owner, "POST", eventBody(`QA 당일 ${index}`), 201);
        assert.equal(payload.event.color, "blue");
        if (index === 1) event = payload.event;
      }
      const { payload } = await mutation(base, owner, "POST", eventBody("QA 여러 날", { endAt: month + "-13" }), 201);
      assert.ok(payload.event.endAt.startsWith(month + "-13"));
      const results = (await api(base + `?month=${month}&category=trip&q=QA`, { person: member })).payload.events;
      assert.equal(results.length, 9);
      assert.equal(results.find(x => x.id === event.id).authorNickname, "팀 닉네임");
      await api(base + `?month=${month}`, { person: outsider, status: 403 });
    });
    await check("CAL-02", async () => {
      const base = teamPath() + "/events";
      await mutation(base, owner, "POST", eventBody("잘못된 날짜", { endAt: month + "-11" }), 400);
      await mutation(base, owner, "POST", eventBody("종일 알림", { startReminderMinutes: 10 }), 400);
      await mutation(base + "/" + event.id, owner, "PATCH", { title: "편집 권한 없음" }, 403);
      const edited = await mutation(base + "/" + event.id, member, "PATCH", { title: "QA 당일 변경" });
      assert.equal(edited.payload.event.title, "QA 당일 변경");
      const remove = (await mutation(base, owner, "POST", eventBody("삭제할 일정"), 201)).payload.event;
      await mutation(base + "/" + remove.id, owner, "DELETE");
      await api(base + "/" + remove.id, { person: owner, status: 404 });
    });
    await check("ALB-01", async () => {
      const png = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#598c76" } }).png().toBuffer();
      photoForm = () => {
        const form = new FormData();
        form.append("files", new Blob([png], { type: "image/png" }), "qa.png");
        form.append("calendarDate", day);
        return form;
      };
      const base = teamPath() + "/photos";
      photo = (await mutation(base, owner, "POST", photoForm(), 201)).payload.photos[0];
      assert.ok(photo.id);
      const image = await api(base + "/" + photo.id + "/image?variant=thumbnail", { person: member });
      assert.match(image.response.headers.get("content-type"), /^image\//);
      assert.ok((await sharp(image.payload).metadata()).width > 0);
      await api(base + "/" + photo.id + "/image", { person: outsider, status: 403 });
      assert.ok((await api(base, { person: member })).payload.photos.some(x => x.id === photo.id));
    });
    await check("ALB-02", async () => {
      const photoPath = teamPath() + "/photos/" + photo.id;
      const cover = await mutation(photoPath + "/calendar-cover", owner, "PUT", { day, offsetMinutes: -540 });
      assert.equal(cover.payload.photo.isCalendarCover, true);
      const comment = (await mutation(photoPath + "/comments", member, "POST", { content: "QA 댓글" }, 201)).payload.comment;
      await mutation("/comments/" + comment.id, owner, "PATCH", { content: "다른 사람 댓글" }, 403);
      await mutation("/comments/" + comment.id, member, "PATCH", { content: "QA 댓글 수정" });
      assert.equal((await api(photoPath + "/comments", { person: owner })).payload.comments[0].content, "QA 댓글 수정");
      await mutation("/comments/" + comment.id, member, "DELETE");
      const removable = (await mutation(teamPath() + "/photos", owner, "POST", photoForm(), 201)).payload.photos[0];
      const before = photosInStorage.size;
      await mutation(teamPath() + "/photos/" + removable.id, member, "DELETE", undefined, 403);
      await mutation(teamPath() + "/photos/" + removable.id, owner, "DELETE");
      assert.ok(photosInStorage.size < before);
      await api(teamPath() + "/photos/" + removable.id, { person: owner, status: 404 });
    });
    await check("ALB-03", async () => {
      const invalid = new FormData();
      invalid.append("files", new Blob(["not an image"], { type: "text/plain" }), "qa.txt");
      await mutation(teamPath() + "/photos", owner, "POST", invalid, 400);
    });
    await check("NOTI-01", async () => {
      const id = (await mutation(teamPath() + "/events", owner, "POST", {
        title: "QA 알림", category: "general", allDay: false, startAt: date(120000), endAt: date(180000),
        startReminderMinutes: 0, notifyAtEnd: true,
      }, 201)).payload.event.id;
      await db.query("update moadal_private.calendar_events set start_at=$1,end_at=$2,created_at=$3,updated_at=$3 where id=$4",
        [Date.now() - 5, Date.now() - 1, Date.now() - 10, id]);
      await db.query("update moadal_private.team_members set joined_at=$1 where team_id=$2", [Date.now() - 100, team.id]);
      const alerts = (person) => api("/notifications", { person }).then(x => x.payload.notifications.filter(n => n.eventId === id));
      const ownerAlerts = await alerts(owner);
      assert.deepEqual(ownerAlerts.map(x => x.kind).sort(), ["END", "START"]);
      assert.equal((await alerts(member)).length, 2);
      assert.equal((await alerts(outsider)).length, 0);
      assert.equal((await alerts(owner)).length, 2);
      await mutation(`/notifications/${ownerAlerts[0].id}/read`, owner, "PATCH");
      assert.ok((await alerts(owner)).find(x => x.id === ownerAlerts[0].id).readAt);
      assert.equal((await api("/notifications/push-config", { person: owner })).payload.available, false);
    });
    const runReminders = async (authorization, status = 200) => {
      const response = await fetch(origin + "/api/internal/reminders", {
        method: "POST", headers: authorization ? { Authorization: authorization } : {}, signal: AbortSignal.timeout(90_000),
      });
      assert.equal(response.status, status, `scheduled reminders: expected ${status}, received ${response.status}`);
      return response.json();
    };
    await check("PUSH-01", async () => {
      await runReminders(undefined, 401);
      await runReminders("Bearer wrong-secret-value-0000", 401);
      const result = await runReminders(`Bearer ${cronSecret}`);
      assert.equal(result.ok, true);
      assert.equal(result.pushEnabled, false);
      return "scheduled route rejects missing/wrong secret and runs with CRON_SECRET";
    });
    await check("ALB-EVT-01", async () => {
      const base = teamPath() + "/photos";
      const trip = (await mutation(teamPath() + "/events", owner, "POST", eventBody("QA 여행 사진"), 201)).payload.event;
      const linkedForm = photoForm();
      linkedForm.append("eventId", trip.id);
      const linked = (await mutation(base, member, "POST", linkedForm, 201)).payload.photos[0];
      assert.equal(linked.eventId, trip.id);
      assert.deepEqual((await api(base + `?eventId=${trip.id}`, { person: owner })).payload.photos.map(x => x.id), [linked.id]);
      await api(base + `?eventId=${trip.id}`, { person: outsider, status: 403 });
      await api(base + `?eventId=${trip.id}&day=${day}`, { person: owner, status: 400 });
      const unknown = photoForm();
      unknown.append("eventId", crypto.randomUUID());
      await mutation(base, owner, "POST", unknown, 404);
      await mutation(base + "/" + photo.id + "/event", member, "PUT", { eventId: trip.id }, 403);
      assert.equal((await mutation(base + "/" + photo.id + "/event", owner, "PUT", { eventId: trip.id })).payload.photo.eventId, trip.id);
      assert.equal((await api(base + `?eventId=${trip.id}`, { person: member })).payload.photos.length, 2);
      assert.equal((await mutation(base + "/" + photo.id + "/event", owner, "PUT", { eventId: null })).payload.photo.eventId, null);
      await mutation(teamPath() + "/events/" + trip.id, owner, "DELETE");
      assert.equal((await api(base + "/" + linked.id, { person: member })).payload.photo.eventId, null);
      return "upload into event, link/unlink by uploader only, event deletion keeps the photo";
    });
    await check("MEM-01", async () => {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
      const yearsBack = today.endsWith("-02-29") ? 4 : 1;
      const pastDay = `${Number(today.slice(0, 4)) - yearsBack}${today.slice(4)}`;
      const pastForm = photoForm();
      pastForm.set("calendarDate", pastDay);
      const pastPhoto = (await mutation(teamPath() + "/photos", owner, "POST", pastForm, 201)).payload.photos[0];
      const pastEvent = (await mutation(teamPath() + "/events", owner, "POST", eventBody("QA 작년 오늘", { startAt: pastDay, endAt: pastDay }), 201)).payload.event;
      const path = teamPath() + `/memories?date=${today}&offsetMinutes=-540`;
      const { memories } = (await api(path, { person: member })).payload;
      const group = memories.find(x => x.yearsAgo === yearsBack);
      assert.ok(group, "a memory group for the past year");
      assert.equal(group.date, pastDay);
      assert.ok(group.photos.some(x => x.id === pastPhoto.id));
      assert.ok(group.events.some(x => x.id === pastEvent.id));
      assert.ok(!memories.some(x => x.photos.some(item => item.id === photo.id)), "this year's photos are not memories");
      await api(path, { person: outsider, status: 403 });
      await api(teamPath() + "/memories?date=2026-13-01&offsetMinutes=-540", { person: member, status: 400 });
      await api(teamPath() + `/memories?date=${today}&offsetMinutes=9999`, { person: member, status: 400 });
      return `${yearsBack}년 전 오늘 photo and event returned`;
    });
    await check("REC-01", async () => {
      const base = teamPath() + "/events";
      const weekly = (await mutation(base, owner, "POST", eventBody("QA 매주 모임", {
        category: "meeting", startAt: `${month}-01`, endAt: `${month}-01`, recurrence: "weekly",
      }), 201)).payload.event;
      assert.equal(weekly.recurrence, "weekly");
      const occurrences = (await api(base + `?month=${month}`, { person: member })).payload.events.filter(x => x.id === weekly.id);
      assert.ok(occurrences.length >= 4, `expected weekly occurrences, received ${occurrences.length}`);
      assert.equal(new Set(occurrences.map(x => x.occurrenceKey)).size, occurrences.length);
      assert.deepEqual(occurrences.slice(0, 3).map(x => x.startAt.slice(0, 10)), [`${month}-01`, `${month}-08`, `${month}-15`]);
      assert.ok(occurrences.every(x => x.seriesStartAt.startsWith(`${month}-01`)));
      const [year, monthNumber] = month.split("-").map(Number);
      const following = monthNumber === 12 ? `${year + 1}-01` : `${year}-${String(monthNumber + 1).padStart(2, "0")}`;
      assert.ok((await api(base + `?month=${following}`, { person: member })).payload.events.some(x => x.id === weekly.id));
      await mutation(base, owner, "POST", eventBody("너무 긴 반복", { startAt: `${month}-01`, endAt: `${month}-09`, recurrence: "weekly" }), 400);
      await mutation(base, owner, "POST", eventBody("잘못된 반복", { recurrence: "daily" }), 400);
      await mutation(base + "/" + weekly.id, member, "PATCH", { recurrence: "none" }, 403);
      assert.equal((await mutation(base + "/" + weekly.id, owner, "PATCH", { recurrence: "none" })).payload.event.recurrence, "none");
      assert.equal((await api(base + `?month=${month}`, { person: member })).payload.events.filter(x => x.id === weekly.id).length, 1);
      await mutation(base + "/" + weekly.id, owner, "DELETE");
      return `${occurrences.length} weekly occurrences, validation and stop-repeat`;
    });
    await check("REC-02", async () => {
      const id = (await mutation(teamPath() + "/events", owner, "POST", {
        title: "QA 반복 알림", category: "general", allDay: false, startAt: date(120000), endAt: date(180000),
        startReminderMinutes: 0, recurrence: "weekly", timezoneOffsetMinutes: -540,
      }, 201)).payload.event.id;
      const now = Date.now(), week = 7 * 86_400_000;
      // Last week's occurrence is outside the lookback; this week's starts right now.
      await db.query("update moadal_private.calendar_events set start_at=$1,end_at=$2,created_at=$3,updated_at=$3 where id=$4",
        [now - week - 5, now - week + 60_000, now - 8 * 86_400_000, id]);
      await runReminders(`Bearer ${cronSecret}`);
      await runReminders(`Bearer ${cronSecret}`);
      const rows = (await db.query("select user_id, kind, due_at from moadal_private.notifications where event_id=$1", [id])).rows;
      assert.equal(rows.length, 2, `one START reminder per member, received ${rows.length}`);
      assert.ok(rows.every(row => row.kind === "START" && Math.abs(Number(row.due_at) - (now - 5)) < 1000));
      assert.ok((await api("/notifications", { person: member })).payload.notifications.some(x => x.eventId === id));
      await mutation(teamPath() + "/events/" + id, owner, "DELETE");
      return "scheduled run creates one reminder per member for the current occurrence, idempotently";
    });
    await check("ALB-PAGE-01", async () => {
      const base = teamPath() + "/photos";
      const ids = Array.from({ length: 65 }, (_, index) => `qa-page-${String(index).padStart(3, "0")}`);
      for (const [index, id] of ids.entries()) {
        await db.query(`insert into moadal_private.photos (id, team_id, user_id, file_path, thumbnail_path, file_size, file_type, is_calendar_cover, created_at)
          values ($1, $2, $3, $4, $5, 100, 'image/webp', false, $6)`, [id, team.id, owner.id, `qa/${id}.webp`, `qa/${id}-t.webp`, 1_000 + Math.floor(index / 2)]);
      }
      const first = (await api(base, { person: member })).payload;
      assert.equal(first.photos.length, 60);
      assert.ok(first.nextCursor, "first page has a cursor");
      const second = (await api(base + "?cursor=" + encodeURIComponent(first.nextCursor), { person: member })).payload;
      const all = [...first.photos, ...second.photos].map(x => x.id);
      assert.equal(new Set(all).size, all.length, "pages do not overlap");
      assert.equal(all.length, first.total);
      assert.equal(second.nextCursor, null);
      assert.ok(ids.every(id => all.includes(id)), "every seeded photo appears exactly once");
      await api(base + "?cursor=not-a-cursor", { person: member, status: 400 });
      await db.query("delete from moadal_private.photos where id like 'qa-page-%'");
      return `${first.photos.length}+${second.photos.length} photos across two pages, no duplicates`;
    });
    await check("STOR-01", async () => {
      const cleanup = async (authorization, status = 200) => {
        const response = await fetch(origin + "/api/internal/storage-cleanup", {
          method: "POST", headers: authorization ? { Authorization: authorization } : {}, signal: AbortSignal.timeout(90_000),
        });
        assert.equal(response.status, status, `storage cleanup: expected ${status}, received ${response.status}`);
        return response.json();
      };
      await cleanup(undefined, 401);
      const doomed = (await mutation(teamPath() + "/photos", owner, "POST", photoForm(), 201)).payload.photos[0];
      const { rows: [doomedRow] } = await db.query("select file_path, thumbnail_path from moadal_private.photos where id=$1", [doomed.id]);
      const objects = new Set([doomedRow.file_path, doomedRow.thumbnail_path]).size;
      const stored = photosInStorage.size;
      failStorageDeletes = true;
      try {
        await mutation(teamPath() + "/photos/" + doomed.id, owner, "DELETE");
      } finally { failStorageDeletes = false; }
      await api(teamPath() + "/photos/" + doomed.id, { person: owner, status: 404 });
      assert.equal(photosInStorage.size, stored, "outage keeps the objects");
      const queued = (await db.query("select path, attempts from moadal_private.storage_deletions")).rows;
      assert.equal(queued.length, objects, `${objects} queued objects, received ${queued.length}`);
      assert.ok(queued.every(row => row.attempts === 1));
      await db.query("update moadal_private.storage_deletions set next_attempt_at = 0");
      const result = await cleanup(`Bearer ${cronSecret}`);
      assert.equal(result.deleted, objects);
      assert.equal(result.pending, 0);
      assert.equal(photosInStorage.size, stored - objects, "scheduled cleanup removed the orphaned objects");
      return "failed Storage delete is queued and the scheduled cleanup removes it";
    });
    await check("OWN-MOD-01", async () => {
      const events = teamPath() + "/events";
      const memberEvent = (await mutation(events, member, "POST", eventBody("팀원 일정"), 201)).payload.event;
      const ownerEvent = (await mutation(events, owner, "POST", eventBody("방장 일정"), 201)).payload.event;
      await mutation(events + "/" + ownerEvent.id, member, "DELETE", undefined, 403);
      await mutation(events + "/" + memberEvent.id, owner, "PATCH", { title: "방장이 수정" }, 403);
      await mutation(events + "/" + memberEvent.id, owner, "DELETE");
      await api(events + "/" + memberEvent.id, { person: member, status: 404 });
      await mutation(events + "/" + ownerEvent.id, owner, "DELETE");
      const memberPhoto = (await mutation(teamPath() + "/photos", member, "POST", photoForm(), 201)).payload.photos[0];
      const comment = (await mutation(teamPath() + "/photos/" + photo.id + "/comments", member, "POST", { content: "팀원 댓글" }, 201)).payload.comment;
      const ownerComment = (await mutation(teamPath() + "/photos/" + photo.id + "/comments", owner, "POST", { content: "방장 댓글" }, 201)).payload.comment;
      await mutation("/comments/" + ownerComment.id, member, "DELETE", undefined, 403);
      await mutation("/comments/" + comment.id, owner, "PATCH", { content: "수정 시도" }, 403);
      await mutation("/comments/" + comment.id, owner, "DELETE");
      await mutation("/comments/" + ownerComment.id, owner, "DELETE");
      await mutation(teamPath() + "/photos/" + memberPhoto.id, owner, "DELETE");
      await api(teamPath() + "/photos/" + memberPhoto.id, { person: member, status: 404 });
      return "owner deletes members' events, comments and photos but cannot edit them";
    });
    await check("RSVP-01", async () => {
      const events = teamPath() + "/events";
      const meeting = (await mutation(events, owner, "POST", eventBody("QA 모임", { category: "meeting" }), 201)).payload.event;
      const path = events + "/" + meeting.id + "/rsvp";
      assert.equal((await api(path, { person: member })).payload.mine, null);
      await mutation(path, member, "PUT", { status: "yes" });
      const maybe = (await mutation(path, owner, "PUT", { status: "maybe" })).payload;
      assert.deepEqual(maybe.counts, { yes: 1, no: 0, maybe: 1 });
      assert.equal(maybe.mine, "maybe");
      assert.equal(maybe.memberCount, 2);
      assert.equal((await mutation(path, member, "PUT", { status: "no" })).payload.counts.no, 1);
      assert.equal((await mutation(path, member, "PUT", { status: null })).payload.mine, null);
      await mutation(path, member, "PUT", { status: "going" }, 400);
      await api(path, { person: outsider, status: 403 });
      await mutation(path, outsider, "PUT", { status: "yes" }, 403);
      const weekly = (await mutation(events, owner, "POST", eventBody("QA 매주 RSVP", {
        category: "meeting", startAt: `${month}-01`, endAt: `${month}-01`, recurrence: "weekly",
      }), 201)).payload.event;
      const occurrences = (await api(events + `?month=${month}`, { person: member })).payload.events.filter(x => x.id === weekly.id);
      const [firstAt, secondAt] = occurrences.slice(0, 2).map(x => Date.parse(x.startAt));
      const weeklyPath = events + "/" + weekly.id + "/rsvp";
      await mutation(weeklyPath, member, "PUT", { status: "yes", occurrenceAt: firstAt });
      assert.equal((await api(weeklyPath + `?occurrence=${secondAt}`, { person: member })).payload.mine, null, "answers are per occurrence");
      assert.equal((await api(weeklyPath + `?occurrence=${firstAt}`, { person: member })).payload.mine, "yes");
      await mutation(weeklyPath, member, "PUT", { status: "yes", occurrenceAt: firstAt + 1 }, 400);
      await mutation(events + "/" + weekly.id, owner, "DELETE");
      await mutation(events + "/" + meeting.id, owner, "DELETE");
      assert.equal((await db.query("select count(*)::int as n from moadal_private.event_rsvps")).rows[0].n, 0, "answers go with the event");
      return "yes/no/maybe counts, per-occurrence answers, members only";
    });
    await check("TEAM-OWN-01", async () => {
      await mutation(teamPath() + "/leave", owner, "POST", undefined, 403);
      await mutation(teamPath() + `/members/${owner.id}/owner`, member, "POST", undefined, 403);
      await mutation(teamPath() + `/members/${outsider.id}/owner`, owner, "POST", undefined, 404);
      const handed = (await mutation(teamPath() + `/members/${member.id}/owner`, owner, "POST")).payload;
      assert.equal(handed.team.role, "MEMBER");
      assert.equal(handed.team.ownerId, member.id);
      assert.equal(handed.members.find(x => x.userId === member.id).role, "OWNER");
      assert.equal(handed.members.filter(x => x.role === "OWNER").length, 1);
      await mutation(teamPath(), owner, "DELETE", undefined, 403);
      await mutation(teamPath() + `/members/${member.id}/owner`, owner, "POST", undefined, 403);
      const back = (await mutation(teamPath() + `/members/${owner.id}/owner`, member, "POST")).payload;
      assert.equal(back.team.ownerId, owner.id);
      assert.equal((await api("/teams", { person: owner })).payload.teams.find(x => x.id === team.id).role, "OWNER");
      // The handover left the other member able to invite; revoke it (rotates the code) for later checks.
      team = (await mutation(teamPath() + `/members/${member.id}/invite-permission`, owner, "PATCH", { canInvite: false })).payload.team;
      return "owner hands over and gets it back; only the owner can hand over";
    });
    await check("RCV-01", async () => {
      await signup("qarecover");
      let recover = await login("qarecover");
      assert.deepEqual((await api("/users/me/recovery-codes", { person: recover })).payload, { available: true, total: 0, remaining: 0 });
      await mutation("/users/me/recovery-codes", recover, "POST", { password: "wrong" }, 401);
      const codes = (await mutation("/users/me/recovery-codes", recover, "POST", { password })).payload.codes;
      assert.equal(codes.length, 10);
      assert.ok(codes.every(code => /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code)));
      const { rows } = await db.query("select code_hash from moadal_private.recovery_codes where user_id=$1", [recover.id]);
      assert.equal(rows.length, 10);
      assert.ok(rows.every(row => /^[a-f0-9]{64}$/.test(row.code_hash) && !codes.some(code => row.code_hash.includes(code))));
      const nextPassword = randomBytes(18).toString("hex");
      const wrong = await mutation("/auth/recover", undefined, "POST", { username: "qarecover", code: "AAAA-BBBB-CCCC", newPassword: nextPassword }, 401);
      const unknown = await mutation("/auth/recover", undefined, "POST", { username: "qanobody", code: codes[0], newPassword: nextPassword }, 401);
      assert.equal(wrong.payload.error, unknown.payload.error);
      await mutation("/auth/recover", undefined, "POST", { username: "qarecover", code: codes[1], newPassword: "password1" }, 400);
      await mutation("/auth/recover", undefined, "POST", { username: "QARECOVER", code: codes[1].replace(/-/g, "").toLowerCase(), newPassword: nextPassword });
      await profile(recover, 401);
      await login("qarecover", password, 401);
      recover = await login("qarecover", nextPassword);
      await mutation("/auth/recover", undefined, "POST", { username: "qarecover", code: codes[1], newPassword: password }, 401);
      assert.equal((await api("/users/me/recovery-codes", { person: recover })).payload.remaining, 9);
      const renewed = (await mutation("/users/me/recovery-codes", recover, "POST", { password: nextPassword })).payload.codes;
      await mutation("/auth/recover", undefined, "POST", { username: "qarecover", code: codes[2], newPassword: password }, 401);
      assert.equal((await api("/users/me/recovery-codes", { person: recover })).payload.remaining, 10);
      assert.notDeepEqual(renewed, codes);
      return "codes shown once, hashed, one-time, renewed codes revoke old ones, same error for unknown ID";
    });
    await check("RCV-02", async () => {
      const target = (await api("/admin/overview", { person: admin })).payload.users.find(x => x.username === "qarecover");
      await mutation(`/admin/users/${target.id}/temporary-password`, owner, "POST", undefined, 403);
      await mutation(`/admin/users/${admin.id}/temporary-password`, admin, "POST", undefined, 403);
      const temporary = (await mutation(`/admin/users/${target.id}/temporary-password`, admin, "POST")).payload.temporaryPassword;
      assert.ok(temporary.length >= 16);
      let recover = await login("qarecover", temporary);
      assert.equal(recover.passwordChangeRequired, true);
      const nextPassword = randomBytes(18).toString("hex");
      await mutation("/users/me/password", recover, "POST", { currentPassword: temporary, newPassword: nextPassword });
      recover = await login("qarecover", nextPassword);
      assert.equal(recover.passwordChangeRequired, false);
      assert.ok((await api("/admin/overview", { person: admin })).payload.recentActions.some(x => x.action === "임시 비밀번호 발급"));
      return "admin-only temporary password forces a password change";
    });
    await check("DEF-01", async () => {
      const second = (await mutation("/teams", owner, "POST", { name: "QA 두번째 팀" }, 201)).payload.team;
      const defaults = async () => (await api("/teams", { person: owner })).payload.teams.filter(x => x.isDefault).map(x => x.id);
      assert.deepEqual(await defaults(), []);
      await mutation("/users/me/default-team", owner, "PUT", { teamId: second.id });
      assert.deepEqual(await defaults(), [second.id]);
      await mutation("/users/me/default-team", owner, "PUT", { teamId: team.id });
      assert.deepEqual(await defaults(), [team.id]);
      await mutation("/users/me/default-team", outsider, "PUT", { teamId: team.id }, 403);
      await mutation("/users/me/default-team", owner, "PUT", { teamId: null });
      assert.deepEqual(await defaults(), []);
      await mutation("/users/me/default-team", owner, "PUT", { teamId: second.id });
      await mutation(`/teams/${second.id}`, owner, "DELETE");
      assert.deepEqual(await defaults(), []);
      return "one default per member, members only, cleared with the team";
    });
    await check("RXN-01", async () => {
      const base = teamPath() + "/photos";
      const own = (await mutation(base, owner, "POST", photoForm(), 201)).payload.photos[0];
      const reactions = base + "/" + own.id + "/reactions";
      await mutation(reactions, member, "PUT", { kind: "heart" });
      let summary = (await api(reactions, { person: owner })).payload;
      assert.equal(summary.counts.heart, 1);
      assert.equal(summary.mine, null);
      summary = (await mutation(reactions, member, "PUT", { kind: "laugh" })).payload;
      assert.equal(summary.counts.heart, 0);
      assert.equal(summary.counts.laugh, 1);
      assert.equal(summary.mine, "laugh");
      await mutation(reactions, member, "PUT", { kind: "angry" }, 400);
      await mutation(reactions, outsider, "PUT", { kind: "heart" }, 403);
      assert.equal((await mutation(reactions, member, "PUT", { kind: null })).payload.counts.laugh, 0);
      const commentAlerts = async () => (await api("/notifications", { person: owner })).payload.notifications.filter(x => x.kind === "COMMENT" && x.photoId === own.id);
      await mutation(base + "/" + own.id + "/comments", owner, "POST", { content: "내 사진 내 댓글" }, 201);
      assert.equal((await commentAlerts()).length, 0);
      await mutation(base + "/" + own.id + "/comments", member, "POST", { content: "멋진 사진이에요" }, 201);
      const alerts = await commentAlerts();
      assert.equal(alerts.length, 1);
      assert.match(alerts[0].body, /멋진 사진이에요/);
      assert.equal(alerts[0].eventId, null);
      const download = await api(base + "/" + own.id + "/image?download=1", { person: member });
      assert.match(download.response.headers.get("content-disposition") || "", /^attachment; filename="moadal-\d{4}-\d{2}-\d{2}-[a-zA-Z0-9]{1,8}\.png"$/);
      assert.equal(download.response.headers.get("content-disposition") === null, false);
      assert.equal((await api(base + "/" + own.id + "/image", { person: member })).response.headers.get("content-disposition"), null);
      return "reactions set/change/clear, comment notifies the uploader only, original download";
    });
    await check("USAGE-01", async () => {
      const usage = (await api(teamPath() + "/usage", { person: member })).payload;
      const { rows } = await db.query("select count(*)::int as n, coalesce(sum(file_size),0)::bigint as b from moadal_private.photos where team_id=$1", [team.id]);
      assert.equal(usage.photoCount, rows[0].n);
      assert.equal(usage.bytes, Number(rows[0].b));
      assert.equal(usage.members.reduce((sum, x) => sum + x.bytes, 0), usage.bytes);
      await api(teamPath() + "/usage", { person: outsider, status: 403 });
      const overview = (await api("/admin/overview", { person: admin })).payload;
      assert.ok(overview.stats.storageBytes >= usage.bytes);
      assert.equal(overview.teams.find(x => x.id === team.id).storageBytes, usage.bytes);
      return `${usage.photoCount} photos, ${usage.bytes} bytes`;
    });
    await check("YEAR-01", async () => {
      const year = Number(day.slice(0, 4));
      const monthNumber = Number(day.slice(5, 7));
      const book = (await api(teamPath() + "/yearbook?offsetMinutes=-540", { person: member })).payload;
      assert.ok(book.years.includes(year));
      assert.equal(book.year, book.years[0]);
      const current = (await api(teamPath() + `/yearbook?offsetMinutes=-540&year=${year}`, { person: member })).payload;
      assert.equal(current.months.length, 12);
      assert.ok(current.months[monthNumber - 1].photoCount >= 1);
      assert.ok(current.months[monthNumber - 1].cover?.thumbnailUrl);
      assert.equal(current.summary.photoCount, current.months.reduce((sum, x) => sum + x.photoCount, 0));
      const monthPhotos = (await api(teamPath() + `/yearbook?offsetMinutes=-540&year=${year}&month=${monthNumber}`, { person: member })).payload;
      assert.equal(monthPhotos.photos.length, current.months[monthNumber - 1].photoCount);
      assert.ok(current.highlights.every(x => ["meeting", "trip", "anniversary"].includes(x.category) && Date.parse(x.startAt) <= Date.now()));
      await api(teamPath() + "/yearbook?offsetMinutes=-540&year=1999", { person: member, status: 400 });
      await api(teamPath() + "/yearbook?offsetMinutes=-540&month=13&year=2026", { person: member, status: 400 });
      await api(teamPath() + "/yearbook?offsetMinutes=-540", { person: outsider, status: 403 });
      return `${year}: ${current.summary.photoCount} photos, ${current.summary.eventCount} past events`;
    });
    await check("EVT-CMT-01", async () => {
      const trip = (await mutation(teamPath() + "/events", owner, "POST", eventBody("QA 댓글 여행"), 201)).payload.event;
      try {
        const base = teamPath() + "/events/" + trip.id + "/comments";
        await mutation(base, outsider, "POST", { content: "외부인" }, 403);
        await mutation(base, member, "POST", { content: "  " }, 400);
        await mutation(base, member, "POST", { content: "가".repeat(501) }, 400);
        const first = (await mutation(base, member, "POST", { content: "몇 시에 만나요?" }, 201)).payload.comment;
        const alerts = async (person) => (await api("/notifications", { person })).payload.notifications.filter(x => x.kind === "EVENT_COMMENT" && x.eventId === trip.id);
        assert.equal((await alerts(owner)).length, 1);
        assert.match((await alerts(owner))[0].title, /QA 댓글 여행/);
        await mutation(base, owner, "POST", { content: "10시요" }, 201);
        assert.equal((await alerts(member)).length, 1, "an earlier commenter hears about the reply");
        assert.equal((await alerts(owner)).length, 1, "no notification for your own comment");
        const list = (await api(base, { person: member })).payload;
        assert.deepEqual(list.comments.map(x => x.content), ["몇 시에 만나요?", "10시요"]);
        assert.equal(list.totalCount, 2);
        await mutation(base + "/" + first.id, owner, "PATCH", { content: "남의 댓글" }, 403);
        assert.equal((await mutation(base + "/" + first.id, member, "PATCH", { content: "9시 어때요?" })).payload.comment.content, "9시 어때요?");
        await mutation(base + "/" + first.id, owner, "DELETE");
        assert.equal((await api(base, { person: member })).payload.totalCount, 1);
        await mutation(teamPath() + "/events/" + trip.id, owner, "DELETE");
        await api(base, { person: member, status: 404 });
        return "members comment, author and thread notified, author edits, owner moderates";
      } finally {
        await api(teamPath() + "/events/" + trip.id, { person: owner, method: "DELETE", status: 404 }).catch(() => {});
      }
    });
    await check("EVT-TODO-01", async () => {
      const trip = (await mutation(teamPath() + "/events", owner, "POST", eventBody("QA 준비물 여행"), 201)).payload.event;
      try {
        const base = teamPath() + "/events/" + trip.id + "/checklist";
        await mutation(base, outsider, "POST", { title: "외부인" }, 403);
        await mutation(base, member, "POST", { title: "" }, 400);
        await mutation(base, member, "POST", { title: "돗자리", assigneeId: outsider.id }, 400);
        let items = (await mutation(base, member, "POST", { title: "돗자리", assigneeId: member.id }, 201)).payload.items;
        items = (await mutation(base, owner, "POST", { title: "숙소 예약" }, 201)).payload.items;
        assert.deepEqual(items.map(x => x.title), ["돗자리", "숙소 예약"]);
        const [mat, stay] = items;
        assert.equal(mat.assigneeId, member.id);
        items = (await mutation(base + "/" + stay.id, member, "PATCH", { done: true, assigneeId: member.id })).payload.items;
        const ticked = items.find(x => x.id === stay.id);
        assert.equal(ticked.done, true);
        assert.ok(ticked.doneByNickname);
        await mutation(base + "/" + stay.id, member, "PATCH", { title: "남의 항목 이름" }, 403);
        await mutation(base + "/" + stay.id, member, "DELETE", undefined, 403);
        assert.equal((await mutation(base + "/" + stay.id, member, "PATCH", { done: false })).payload.items.find(x => x.id === stay.id).done, false);
        assert.equal((await mutation(base + "/" + mat.id, member, "DELETE")).payload.items.length, 1);
        assert.equal((await mutation(base + "/" + stay.id, owner, "DELETE")).payload.items.length, 0);
        return "add, assign, tick and untick by any member; rename and delete by creator, event author or owner";
      } finally {
        await mutation(teamPath() + "/events/" + trip.id, owner, "DELETE").catch(() => {});
      }
    });
    await check("EVT-COST-01", async () => {
      const trip = (await mutation(teamPath() + "/events", owner, "POST", eventBody("QA 정산 여행"), 201)).payload.event;
      try {
        const base = teamPath() + "/events/" + trip.id + "/expenses";
        const both = [owner.id, member.id];
        await mutation(base, outsider, "POST", { title: "외부인", amount: 1000, payerId: owner.id, participantIds: both }, 403);
        await mutation(base, owner, "POST", { title: "소수", amount: 10.5, payerId: owner.id, participantIds: both }, 400);
        await mutation(base, owner, "POST", { title: "0원", amount: 0, payerId: owner.id, participantIds: both }, 400);
        await mutation(base, owner, "POST", { title: "남", amount: 1000, payerId: outsider.id, participantIds: both }, 400);
        await mutation(base, owner, "POST", { title: "빈", amount: 1000, payerId: owner.id, participantIds: [] }, 400);
        await mutation(base, owner, "POST", { title: "숙소", amount: 30000, payerId: owner.id, participantIds: both }, 201);
        const board = (await mutation(base, member, "POST", { title: "저녁", amount: 10001, payerId: member.id, participantIds: [...both, member.id] }, 201)).payload;
        assert.equal(board.total, 40001);
        assert.equal(board.expenses.length, 2);
        assert.equal(board.expenses[1].participants.length, 2);
        const owedTotal = board.people.reduce((sum, x) => sum + x.owed, 0);
        assert.equal(owedTotal, 40001);
        assert.equal(board.people.reduce((sum, x) => sum + x.balance, 0), 0);
        // owner paid 30000 and owes 15000 + half of 10001; the member owes the rest.
        const ownerOwes = 15000 + (owner.id < member.id ? 5001 : 5000);
        assert.deepEqual(board.transfers.map(x => [x.fromUserId, x.toUserId, x.amount]), [[member.id, owner.id, 30000 - ownerOwes]]);
        const dinner = board.expenses.find(x => x.title === "저녁");
        const lodging = board.expenses.find(x => x.title === "숙소");
        assert.equal((await api(base, { person: owner })).payload.expenses.find(x => x.id === lodging.id).canDelete, true, "the owner may delete");
        const memberView = (await api(base, { person: member })).payload;
        assert.equal(memberView.expenses.find(x => x.id === lodging.id).canDelete, false);
        await mutation(base + "/" + lodging.id, member, "DELETE", undefined, 403);
        const after = (await mutation(base + "/" + dinner.id, member, "DELETE")).payload;
        assert.equal(after.total, 30000);
        assert.deepEqual(after.transfers.map(x => [x.fromUserId, x.amount]), [[member.id, 15000]]);
        return "whole-won split, remainder assigned, one transfer settles both, delete rights";
      } finally {
        await mutation(teamPath() + "/events/" + trip.id, owner, "DELETE").catch(() => {});
      }
    });
    await check("ALB-FILTER-01", async () => {
      const base = teamPath() + "/photos";
      const outing = (await mutation(teamPath() + "/events", owner, "POST", eventBody("QA 필터 나들이"), 201)).payload.event;
      const linkedForm = photoForm();
      linkedForm.append("eventId", outing.id);
      await mutation(base, member, "POST", linkedForm, 201);
      try {
        const year = day.slice(0, 7);
        const all = (await api(base, { person: member })).payload;
        const options = (await api(base + "/filters?offsetMinutes=-540", { person: member })).payload;
        assert.equal(options.uploaders.reduce((sum, x) => sum + x.count, 0), all.total);
        assert.equal(options.months.reduce((sum, x) => sum + x.count, 0), all.total);
        const mine = options.uploaders.find(x => x.userId === owner.id);
        const byOwner = (await api(base + `?uploader=${owner.id}`, { person: member })).payload;
        assert.equal(byOwner.total, mine.count);
        assert.ok(byOwner.photos.every(x => x.userId === owner.id));
        const inMonth = (await api(base + `?month=${year}&offsetMinutes=-540`, { person: member })).payload;
        assert.equal(inMonth.total, options.months.find(x => x.month === year).count);
        const none = (await api(base + `?month=2001-01&offsetMinutes=-540`, { person: member })).payload;
        assert.equal(none.total, 0);
        await api(base + `?month=${year}`, { person: member, status: 400 });
        await api(base + `?month=2026-13&offsetMinutes=-540`, { person: member, status: 400 });
        await api(base + "/filters?offsetMinutes=-540", { person: outsider, status: 403 });
        assert.ok(options.events.some(x => x.id === outing.id && x.count === 1));
        for (const item of options.events) {
          const linked = (await api(base + `?event=${item.id}`, { person: member })).payload;
          assert.equal(linked.total, item.count);
          assert.ok(linked.photos.every(x => x.eventId === item.id));
        }
        return `${options.uploaders.length} uploaders, ${options.months.length} months, ${options.events.length} events`;
      } finally {
        await mutation(teamPath() + "/events/" + outing.id, owner, "DELETE").catch(() => {});
      }
    });
    await check("ADMIN-01", async () => {
      await api("/admin/overview", { person: owner, status: 403 });
      await api("/admin/overview", { person: admin });
      await mutation(`/admin/users/${outsider.id}/status`, admin, "POST", { suspended: true });
      await profile(outsider, 401);
      await mutation(`/admin/users/${outsider.id}/status`, admin, "POST", { suspended: false });
      outsider = await login("qaoutsider");
    });
    await check("ADMIN-02", async () => {
      const announcement = (await mutation("/announcements", admin, "POST", { title: "QA 공지", content: "가".repeat(6000) }, 201)).payload.announcement;
      const feed = (await api("/announcements", { person: owner })).payload;
      assert.ok(feed.announcements.some(item => item.id === announcement.id && item.content.length === 6000));
      await mutation("/announcements", owner, "POST", { title: "QA 공지", content: "본문" }, 403);
      await mutation("/announcements/" + announcement.id, admin, "PATCH", { title: "QA 공지 수정" });
      await mutation("/announcements/" + announcement.id, admin, "DELETE");
    });
    await check("AUTH-04", async () => {
      for (let i = 0; i < 5; i++) await login("qaoutsider", "wrong", 401);
      const limited = await login("qaoutsider", "wrong", 429);
      assert.ok(Number(limited.response.headers.get("retry-after")) > 0);
      const { payload } = await api("/admin/login-lockouts", { person: admin });
      assert.ok(JSON.stringify(payload).includes("qaoutsider"));
    });
    if (owner && team) await runBrowserQa({ chromium, origin, password, owner, admin, outsider, team, day, month, mutation, check });
    await check("MY-01", async () => {
      assert.equal((await mutation("/users/me", member, "PATCH", { nickname: "프로필 QA" })).payload.user.nickname, "프로필 QA");
      const old = member;
      const nextPassword = randomBytes(18).toString("hex");
      await mutation("/users/me/password", member, "POST", { currentPassword: "wrong", newPassword: nextPassword }, 401);
      await mutation("/users/me/password", member, "POST", { currentPassword: password, newPassword: nextPassword });
      await profile(old, 401);
      await login("qamember", password, 401);
      member = await login("qamember", nextPassword);
      member.secret = nextPassword;
    });
    await check("MY-02", async () => {
      await mutation("/users/me", owner, "DELETE", { confirmation: "회원탈퇴", password }, 409);
      await mutation("/users/me", admin, "DELETE", { confirmation: "회원탈퇴", password }, 403);
      await mutation("/users/me", member, "DELETE", { confirmation: "잘못 입력", password: member.secret }, 400);
      const created = await mutation(teamPath() + "/photos", member, "POST", photoForm(), 201);
      const uploaded = created.payload.photos[0];
      await mutation("/users/me", member, "DELETE", { confirmation: "회원탈퇴", password: member.secret });
      await profile(member, 401);
      await api(teamPath() + "/events/" + event.id, { person: owner, status: 404 });
      await api(teamPath() + "/photos/" + uploaded.id, { person: owner, status: 404 });
    });
    await check("TEAM-05", async () => {
      await signup("qaleaver");
      signupAccount = await login("qaleaver");
      const newRequest = (await mutation("/teams/join", signupAccount, "POST", { code: team.inviteCode }, 202)).payload.request;
      await mutation(teamPath() + `/join-requests/${newRequest.id}/approve`, owner, "POST");
      await mutation(teamPath() + "/leave", signupAccount, "POST");
      await api(teamPath(), { person: signupAccount, status: 403 });
      await mutation(teamPath(), owner, "DELETE");
      assert.equal((await api("/teams", { person: owner })).payload.teams.length, 0);
    });
    console.log(`QA results: ${records.filter(test => test.result === "PASS").length}/${records.length} passed`);
    process.exitCode = records.some(test => test.result === "FAIL") ? 1 : 0;
  }
} finally {
  if (next?.pid) {
    if (process.platform === "win32") {
      const kill = spawn("taskkill.exe", ["/pid", String(next.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      await new Promise(resolve => { kill.once("exit", resolve); kill.once("error", resolve); });
    } else next.kill();
  }
  storage.close();
  await socket.stop();
  await db.close();
}
