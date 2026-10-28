import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it } from "vitest";
import { RoutineDB, dispatch } from "../src/data/local/db";
import {
  ensureDailyTimetable,
  publishTimetable,
  saveDraft,
} from "../src/data/local/timetable";
import {
  EMPTY_WEEK,
  copyDay,
  validateWeek,
  versionFor,
  type Week,
} from "../src/domain/timetable";
const monday = Date.parse("2026-10-26T07:00:00Z");
const tuesday = Date.parse("2026-10-27T07:00:00Z");
const dbs: RoutineDB[] = [];
const week = (): Week => ({
  ...structuredClone(EMPTY_WEEK),
  "1": [
    {
      id: "block1",
      label: "집에서 할 일",
      start: 960,
      end: 1020,
      items: [
        { id: "math", title: "수학 2장", minutes: 15, required: true },
        { id: "book", title: "책 읽기", minutes: 25, required: false },
      ],
    },
  ],
  "2": [
    {
      id: "block2",
      label: "저녁 준비",
      start: 1200,
      end: 1240,
      items: [
        { id: "tidy", title: "내 물건 정리", minutes: 15, required: true },
      ],
    },
  ],
});
function fresh() {
  const db = new RoutineDB(crypto.randomUUID());
  dbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});
it("validates overlaps, empty blocks and malformed durations", () => {
  const valid = week();
  expect(() => validateWeek(valid)).not.toThrow();
  const copied = copyDay(valid, "1", "3");
  expect(copied["3"][0].id).not.toBe(valid["1"][0].id);
  expect(copied["3"][0].items[0].id).not.toBe(valid["1"][0].items[0].id);
  expect(valid["3"]).toHaveLength(0);
  copied["1"].push({ ...copied["3"][0], start: 1000, end: 1060 });
  copied["3"] = [];
  expect(() => validateWeek(copied)).toThrow("겹쳐");
  const empty = week();
  empty["1"][0].items = [];
  expect(() => validateWeek(empty)).toThrow("하나 이상");
  const invalid = week();
  invalid["1"][0].start = 350;
  expect(() => validateWeek(invalid)).toThrow("시간");
});
it("saves incomplete drafts without changing the published timetable", async () => {
  const db = fresh();
  const incomplete = week();
  incomplete["1"][0].label = "";
  await saveDraft(incomplete, db);
  expect(await db.timetableDrafts.count()).toBe(1);
  expect(await db.timetableVersions.count()).toBe(0);
  await expect(
    publishTimetable(incomplete, "2026-10-26", db, monday),
  ).rejects.toThrow();
  expect(await db.events.count()).toBe(0);
});
it("automatically snapshots the right weekday once, preserves order and skips weekends", async () => {
  const db = fresh();
  await publishTimetable(week(), "2026-10-26", db, monday);
  await Promise.all([
    ensureDailyTimetable(db, monday),
    ensureDailyTimetable(db, monday),
  ]);
  expect(await db.plans.count()).toBe(1);
  let tasks = await db.tasks.toCollection().sortBy("slotIndex");
  expect(tasks.map((t) => t.title)).toEqual(["수학 2장", "책 읽기"]);
  await ensureDailyTimetable(db, tuesday);
  const plan = (await db.plans.where("date").equals("2026-10-27").first())!;
  tasks = await db.tasks.where("planId").equals(plan.id).toArray();
  expect(tasks.map((t) => t.title)).toEqual(["내 물건 정리"]);
  await ensureDailyTimetable(db, Date.parse("2026-10-31T07:00:00Z"));
  expect(await db.plans.count()).toBe(2);
});
it("blocks premature completion and saves DONE before optional reflection; duplicates are harmless", async () => {
  const db = fresh();
  await publishTimetable(week(), "2026-10-26", db, monday);
  await ensureDailyTimetable(db, monday);
  const task = (await db.tasks.toArray()).find((t) => t.title === "수학 2장")!;
  await dispatch(task.id, { type: "START" }, db, monday);
  await expect(
    dispatch(task.id, { type: "COMPLETE" }, db, monday + 899999),
  ).rejects.toThrow("시간");
  await Promise.all([
    dispatch(task.id, { type: "COMPLETE" }, db, monday + 900000),
    dispatch(task.id, { type: "COMPLETE" }, db, monday + 900000),
  ]);
  expect(await db.events.filter((e) => e.type === "COMPLETE").count()).toBe(1);
  expect(await db.tasks.get(task.id)).toMatchObject({
    status: "DONE",
    reflection: null,
    completedAt: monday + 900000,
  });
  expect((await db.plans.get(task.planId))?.success).toBe(true);
  db.close();
  await db.open();
  expect((await db.tasks.get(task.id))?.status).toBe("DONE");
  await dispatch(
    task.id,
    { type: "SET_REFLECTION", reflection: "HARD" },
    db,
    monday + 901000,
  );
  expect((await db.tasks.get(task.id))?.reflection).toBe("HARD");
});
it("new publications do not mutate daily snapshots and future revisions apply on their day", async () => {
  const db = fresh();
  await publishTimetable(week(), "2026-10-26", db, monday);
  await ensureDailyTimetable(db, monday);
  const changed = week();
  changed["1"][0].items[0].title = "새로운 이름";
  changed["2"][0].items[0].minutes = 40;
  await expect(
    publishTimetable(changed, "2026-10-26", db, monday),
  ).rejects.toThrow("이미");
  await publishTimetable(changed, "2026-10-27", db, monday);
  expect((await db.tasks.toArray()).some((t) => t.title === "수학 2장")).toBe(
    true,
  );
  await ensureDailyTimetable(db, tuesday);
  expect(
    (await db.tasks.toArray()).find((t) => t.title === "내 물건 정리")
      ?.minimumDurationMs,
  ).toBe(2400000);
  expect(
    versionFor(await db.timetableVersions.toArray(), "2026-10-26")?.revision,
  ).toBe(1);
});
it("creates an empty weekday as a neutral day with no success credit", async () => {
  const db = fresh();
  await publishTimetable(EMPTY_WEEK, "2026-10-26", db, monday);
  await ensureDailyTimetable(db, monday);
  expect(await db.tasks.count()).toBe(0);
  expect((await db.plans.toArray())[0]).toMatchObject({
    mode: "TIMETABLE",
    success: false,
    blocks: [],
  });
});
it("upgrades v2 records, outbox and reflection-pending tasks without auto-completing them", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(2).stores({
    profiles: "id",
    plans: "id,childId,date",
    tasks: "id,planId,status",
    events: "id,taskId,seq",
    outbox: "eventId,state,deviceSeq",
    meta: "key",
    templates: "id,role",
    rules: "id",
  });
  await old
    .table("plans")
    .put({ id: "p", childId: "demo-child", date: "2026-10-26" });
  await old.table("tasks").put({
    id: "t",
    planId: "p",
    childId: "demo-child",
    title: "이전 활동",
    status: "REFLECTING",
    minimumDurationMs: 900000,
    accumulatedActiveMs: 900000,
    activeSegmentStartedAt: null,
    completedAt: null,
    reflection: null,
    revision: 2,
  });
  await old
    .table("outbox")
    .put({ eventId: "e", state: "PENDING", deviceSeq: 1, attempts: 0 });
  old.close();
  const db = new RoutineDB(name);
  dbs.push(db);
  await db.open();
  expect((await db.plans.get("p"))?.mode).toBe("LEGACY_FREE");
  expect((await db.tasks.get("t"))?.status).toBe("REFLECTING");
  expect(await db.outbox.count()).toBe(1);
  await dispatch("t", { type: "COMPLETE" }, db, monday);
  expect((await db.tasks.get("t"))?.status).toBe("DONE");
});
it("keeps a dragon name when a weekend plan creates the local profile again", async () => {
  const db = fresh();
  const { saveDragonName } = await import("../src/data/local/timetable");
  const { createPlan } = await import("../src/data/local/db");
  await saveDragonName("아루", db);
  await createPlan(
    ["drawing", "rest"],
    false,
    db,
    Date.parse("2026-10-31T07:00:00Z"),
  );
  expect((await db.profiles.get("demo-child"))?.dragonName).toBe("아루");
});
