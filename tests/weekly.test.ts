import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it } from "vitest";
import { RoutineDB } from "../src/data/local/db";
import {
  addOneOffBlock,
  commandBlock,
  editBlock,
  deleteActivity,
  moveBlock,
  placeBlock,
  saveActivity,
  saveSubject,
  setSubjectArchived,
  settleWeekly,
} from "../src/data/local/weekly";
import {
  activeTime,
  COLORS,
  currentWeek,
  dayEnd,
  progress,
  remaining,
  subjectColor,
  subjectStatistics,
} from "../src/domain/weekly";
const databases: RoutineDB[] = [];
const monday = Date.parse("2026-12-07T09:00:00+09:00");
function setup() {
  const db = new RoutineDB(crypto.randomUUID());
  databases.push(db);
  return db;
}
async function activity(db: RoutineDB, count = 3, minutes = 30) {
  return saveActivity(
    { name: "독서", minutes, count, color: COLORS[0].value },
    undefined,
    db,
    monday,
  );
}
afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.delete()));
});

it("allows concurrent placements above the weekly target and adjusts the count on return", async () => {
  const db = setup();
  const item = await activity(db, 1);
  const results = await Promise.allSettled([
    placeBlock(item.id, "2026-12-07", 0, db, monday),
    placeBlock(item.id, "2026-12-08", 0, db, monday),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  let blocks = await db.weeklyBlocks.toArray();
  expect(remaining(item, blocks, currentWeek(monday))).toBe(-1);
  await moveBlock(blocks[0].id, "2026-12-08", 0, db, monday);
  expect(
    remaining(item, await db.weeklyBlocks.toArray(), currentWeek(monday)),
  ).toBe(-1);
  await moveBlock(blocks[0].id, null, 0, db, monday);
  blocks = await db.weeklyBlocks.toArray();
  expect(remaining(item, blocks, currentWeek(monday))).toBe(0);
});
it("supports duplicate activities in a day and insertion order without changing weekly quota", async () => {
  const db = setup();
  const item = await activity(db);
  const a = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  const b = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  const c = await placeBlock(item.id, "2026-12-07", 1, db, monday);
  expect(
    (await db.weeklyBlocks.orderBy("id").toArray())
      .sort((a, b) => a.order - b.order)
      .map((b) => b.id),
  ).toEqual([b.id, c.id, a.id]);
  await moveBlock(a.id, "2026-12-07", 0, db, monday);
  expect(
    (await db.weeklyBlocks.toArray())
      .sort((a, b) => a.order - b.order)
      .map((b) => b.id),
  ).toEqual([a.id, b.id, c.id]);
});
it("switches only one running timer, excludes pauses, and restores running wall time after reopening", async () => {
  const db = setup();
  const item = await activity(db);
  const a = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  const b = await placeBlock(item.id, "2026-12-07", 1, db, monday);
  await commandBlock(a.id, "START", db, monday);
  await commandBlock(b.id, "START", db, monday + 10000);
  expect((await db.weeklyBlocks.get(a.id))?.activeMs).toBe(10000);
  db.close();
  await db.open();
  expect(activeTime((await db.weeklyBlocks.get(b.id))!, monday + 40000)).toBe(
    30000,
  );
  await commandBlock(a.id, "START", db, monday + 40000);
  expect(activeTime((await db.weeklyBlocks.get(a.id))!, monday + 45000)).toBe(
    15000,
  );
  expect(await db.weeklyBlocks.where("state").equals("RUNNING").count()).toBe(
    1,
  );
});
it("accepts early completion, preserves overtime, and counts target minutes only", async () => {
  const db = setup();
  const item = await activity(db, 2);
  const a = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  const b = await placeBlock(item.id, "2026-12-07", 1, db, monday);
  await commandBlock(a.id, "START", db, monday);
  await commandBlock(a.id, "COMPLETE", db, monday + 20 * 60000);
  expect(progress(await db.weeklyBlocks.toArray(), "2026-12-07")).toEqual({
    total: 60,
    completed: 30,
    percent: 50,
  });
  await commandBlock(b.id, "START", db, monday + 20 * 60000);
  await commandBlock(b.id, "COMPLETE", db, monday + 60 * 60000);
  expect((await db.weeklyBlocks.get(b.id))?.activeMs).toBe(40 * 60000);
  expect(progress(await db.weeklyBlocks.toArray(), "2026-12-07").percent).toBe(
    100,
  );
});
it("completion is idempotent and undo restores paused time and removes progress", async () => {
  const db = setup();
  const item = await activity(db);
  const block = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  await commandBlock(block.id, "START", db, monday);
  await Promise.all([
    commandBlock(block.id, "COMPLETE", db, monday + 1000),
    commandBlock(block.id, "COMPLETE", db, monday + 1000),
  ]);
  expect(
    await db.events.filter((e) => e.type === "WEEKLY_COMPLETE").count(),
  ).toBe(1);
  await commandBlock(block.id, "UNDO", db, monday + 2000);
  const restored = (await db.weeklyBlocks.get(block.id))!;
  expect(restored.state).toBe("PAUSED");
  expect(restored.activeMs).toBe(1000);
  expect(progress([restored], "2026-12-07").percent).toBe(0);
  await commandBlock(block.id, "START", db, monday + 4000);
  expect(
    activeTime((await db.weeklyBlocks.get(block.id))!, monday + 5000),
  ).toBe(2000);
});
it("applies new defaults to new placements and permits further over-allocation", async () => {
  const db = setup();
  const item = await activity(db);
  const a = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  const b = await placeBlock(item.id, "2026-12-08", 0, db, monday);
  await commandBlock(a.id, "START", db, monday);
  const updated = await saveActivity(
    { name: "새 독서", minutes: 40, count: 1, color: COLORS[1].value },
    item.id,
    db,
    monday + 1000,
  );
  expect((await db.weeklyBlocks.get(a.id))?.minutes).toBe(30);
  expect((await db.weeklyBlocks.get(b.id))?.minutes).toBe(30);
  expect(
    remaining(updated, await db.weeklyBlocks.toArray(), currentWeek(monday)),
  ).toBe(-1);
  const extra = await placeBlock(item.id, "2026-12-08", 0, db, monday);
  expect(extra).toMatchObject({ name: "새 독서", minutes: 40 });
  await expect(moveBlock(a.id, null, 0, db, monday)).rejects.toThrow(
    "돌려놓을",
  );
});
it("hides archived activities and retains all placed records", async () => {
  const db = setup();
  const item = await activity(db);
  const started = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  await placeBlock(item.id, "2026-12-08", 0, db, monday);
  await commandBlock(started.id, "START", db, monday);
  await deleteActivity(item.id, db, monday + 1000);
  expect(await db.weeklyBlocks.count()).toBe(2);
  expect((await db.weeklyActivities.get(item.id))?.archived).toBe(true);
  await commandBlock(started.id, "COMPLETE", db, monday + 2000);
  expect((await db.weeklyBlocks.get(started.id))?.state).toBe("DONE");
});
it("closes unfinished days at Seoul06:00, resets weekly availability without deleting history", async () => {
  const db = setup();
  const item = await activity(db);
  const block = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  await commandBlock(block.id, "START", db, dayEnd(block.date) - 5000);
  await settleWeekly(db, dayEnd(block.date) + 10000);
  expect((await db.weeklyBlocks.get(block.id))?.activeMs).toBe(5000);
  expect((await db.weeklyBlocks.get(block.id))?.state).toBe("MISSED");
  const nextMonday = Date.parse("2026-12-14T09:00:00+09:00");
  expect(
    remaining(item, await db.weeklyBlocks.toArray(), currentWeek(nextMonday)),
  ).toBe(3);
  expect(await db.weeklyBlocks.count()).toBe(1);
  await expect(commandBlock(block.id, "START", db, nextMonday)).rejects.toThrow(
    "오늘",
  );
});
it("rolls back placement and quota if the event journal cannot be saved", async () => {
  const db = setup();
  const item = await activity(db);
  db.outbox.hook("creating", () => {
    throw new Error("disk full");
  });
  await expect(
    placeBlock(item.id, "2026-12-07", 0, db, monday),
  ).rejects.toThrow("disk full");
  expect(await db.weeklyBlocks.count()).toBe(0);
});
it("upgrades v3 without modifying legacy plans, tasks, outbox or profile", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(3).stores({
    profiles: "id",
    plans: "id,childId,date",
    tasks: "id,planId,status",
    events: "id,taskId,seq",
    outbox: "eventId,state,deviceSeq",
    meta: "key",
    templates: "id,role",
    rules: "id",
    timetableDrafts: "id",
    timetableVersions: "id,childId,effectiveFrom,revision",
  });
  await old.table("profiles").put({ id: "demo-child", dragonName: "보존" });
  await old
    .table("plans")
    .put({ id: "legacy", date: "2026-10-27", mode: "TIMETABLE" });
  await old
    .table("outbox")
    .put({ eventId: "legacy-event", state: "PENDING", deviceSeq: 1 });
  old.close();
  const db = new RoutineDB(name);
  databases.push(db);
  expect((await db.profiles.get("demo-child"))?.dragonName).toBe("보존");
  expect((await db.plans.get("legacy"))?.mode).toBe("TIMETABLE");
  expect(await db.outbox.count()).toBe(1);
  expect(await db.weeklyBlocks.count()).toBe(0);
});

it("reset clears execution only and restores movement without changing the reserved count", async () => {
  const db = setup();
  const item = await activity(db);
  const block = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  await commandBlock(block.id, "START", db, monday);
  await commandBlock(block.id, "RESET", db, monday + 90000);
  expect(await db.weeklyBlocks.get(block.id)).toMatchObject({
    state: "PLANNED",
    activeMs: 0,
    runningSince: null,
    startedAt: null,
    completedAt: null,
    date: "2026-12-07",
  });
  expect(
    remaining(item, await db.weeklyBlocks.toArray(), currentWeek(monday)),
  ).toBe(2);
  await moveBlock(block.id, "2026-12-08", 0, db, monday + 91000);
  expect((await db.weeklyBlocks.get(block.id))?.date).toBe("2026-12-08");
});
it("resetting a paused block leaves the other running block intact and rejects completed records", async () => {
  const db = setup();
  const item = await activity(db);
  const a = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  const b = await placeBlock(item.id, "2026-12-07", 1, db, monday);
  await commandBlock(a.id, "START", db, monday);
  await commandBlock(b.id, "START", db, monday + 10000);
  await commandBlock(a.id, "RESET", db, monday + 20000);
  expect((await db.weeklyBlocks.get(b.id))?.state).toBe("RUNNING");
  await commandBlock(b.id, "COMPLETE", db, monday + 30000);
  await expect(commandBlock(b.id, "RESET", db, monday + 31000)).rejects.toThrow(
    "진행 중",
  );
  expect((await db.weeklyBlocks.get(b.id))?.activeMs).toBe(20000);
});
it("reset rolls back when its event cannot be saved", async () => {
  const db = setup();
  const item = await activity(db);
  const block = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  await commandBlock(block.id, "START", db, monday);
  db.outbox.hook("creating", () => {
    throw new Error("disk full");
  });
  await expect(
    commandBlock(block.id, "RESET", db, monday + 10000),
  ).rejects.toThrow("disk full");
  expect((await db.weeklyBlocks.get(block.id))?.state).toBe("RUNNING");
});

it("keeps pre-existing v4 records and does not fabricate subjects or historic weekly goals", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(4).stores({
    weeklyActivities: "id,archived,createdAt",
    weeklyBlocks: "id,activityId,week,date,state",
  });
  const existing = {
    id: "existing",
    activityId: "reading",
    week: "2026-11-30",
    date: "2026-12-06",
    order: 0,
    name: "기존 독서",
    minutes: 30,
    color: COLORS[1].value,
    state: "DONE",
    activeMs: 600000,
    startedAt: 1000,
    completedAt: 601000,
    runningSince: null,
    revision: 3,
  };
  await old.table("weeklyActivities").add({
    id: "reading",
    name: "독서",
    minutes: 30,
    count: 2,
    color: COLORS[1].value,
    archived: false,
  });
  await old.table("weeklyBlocks").add(existing);
  old.close();
  const db = new RoutineDB(name);
  databases.push(db);
  expect(await db.weeklyBlocks.get(existing.id)).toEqual(existing);
  expect(await db.weeklyGoals.count()).toBe(0);
  expect(subjectStatistics(await db.weeklyBlocks.toArray(), [])).toEqual([
    {
      id: null,
      name: "미분류",
      color: "#dce2db",
      target: 30,
      actualMs: 600000,
      completed: 1,
    },
  ]);
});

it("moves a completed block across weeks and recomputes both weeks without reviving a fast undo", async () => {
  const db = setup();
  const item = await activity(db, 1);
  const first = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  await placeBlock(item.id, "2026-12-06", 0, db, monday);
  await commandBlock(first.id, "START", db, monday);
  await commandBlock(first.id, "COMPLETE", db, monday + 45000);
  await moveBlock(first.id, "2026-12-06", Infinity, db, monday + 46000);
  expect(await db.weeklyBlocks.get(first.id)).toMatchObject({
    week: "2026-11-30",
    date: "2026-12-06",
    state: "DONE",
    activeMs: 45000,
    order: 1,
  });
  expect(await db.weeklyBlocks.where("week").equals("2026-12-07").count()).toBe(
    0,
  );
  const previous = await db.weeklyBlocks
    .where("week")
    .equals("2026-11-30")
    .toArray();
  expect(subjectStatistics(previous, [])[0]).toMatchObject({
    target: 60,
    actualMs: 45000,
    completed: 1,
  });
  await moveBlock(first.id, "2026-12-07", 0, db, monday + 47000);
  await expect(
    commandBlock(first.id, "UNDO", db, monday + 48000),
  ).rejects.toThrow("되돌릴");
});

it("pauses only on saving a running correction and excludes an unfinished edited record from actual time", async () => {
  const db = setup();
  const item = await activity(db);
  const block = await placeBlock(item.id, "2026-12-07", 0, db, monday);
  await commandBlock(block.id, "START", db, monday);
  const running = (await db.weeklyBlocks.get(block.id))!;
  await editBlock(
    block.id,
    { name: "정정", date: "2026-12-06", minutes: 25, completed: false },
    running.revision,
    db,
    monday + 65000,
  );
  await settleWeekly(db, monday + 66000);
  const corrected = (await db.weeklyBlocks.get(block.id))!;
  expect(corrected).toMatchObject({
    state: "MISSED",
    activeMs: 65000,
    runningSince: null,
  });
  expect(subjectStatistics([corrected], [])[0]).toMatchObject({
    target: 25,
    actualMs: 0,
    completed: 0,
  });
  await editBlock(
    block.id,
    { ...corrected, completed: true, actualMs: 62000 },
    corrected.revision,
    db,
    monday + 67000,
  );
  expect(
    subjectStatistics(await db.weeklyBlocks.toArray(), [])[0],
  ).toMatchObject({ target: 25, actualMs: 62000, completed: 1 });
  expect(await db.weeklyActivities.get(item.id)).toMatchObject({
    name: "독서",
    minutes: 30,
  });
});

it("recolors past records through their subject, keeps archived bindings and preserves earlier goals", async () => {
  const db = setup();
  const subject = await saveSubject(
    { name: "읽기", color: COLORS[0].value },
    undefined,
    db,
    monday,
  );
  const item = await saveActivity(
    {
      name: "읽기",
      minutes: 15,
      count: 2,
      color: COLORS[0].value,
      subjectId: subject.id,
    },
    undefined,
    db,
    monday,
  );
  const past = await addOneOffBlock(
    {
      name: "어제 독서",
      date: "2026-12-06",
      minutes: 15,
      completed: true,
      actualMs: 90000,
      subjectId: subject.id,
    },
    db,
    monday,
  );
  const updated = await saveSubject(
    { name: "국어", color: COLORS[1].value },
    subject.id,
    db,
    monday,
  );
  await setSubjectArchived(subject.id, true, db, monday);
  const saved = (await db.weeklyBlocks.get(past.id))!;
  expect(subjectColor(saved, [updated])).toBe(COLORS[1].value);
  expect(saved).toMatchObject({
    activeMs: 90000,
    state: "DONE",
    activityId: null,
  });
  await expect(
    placeBlock(item.id, "2026-12-08", 0, db, monday),
  ).resolves.toMatchObject({ subjectId: subject.id });
  await expect(
    addOneOffBlock(
      {
        name: "새 기록",
        date: "2026-12-06",
        minutes: 15,
        completed: false,
        subjectId: subject.id,
      },
      db,
      monday,
    ),
  ).rejects.toThrow("과목");
  await setSubjectArchived(subject.id, false, db, monday);
  const followingWeek = monday + 7 * 86400000;
  await saveActivity({ ...item, count: 1 }, item.id, db, followingWeek);
  expect((await db.weeklyGoals.get(["2026-12-07", item.id]))?.count).toBe(2);
  expect((await db.weeklyGoals.get(["2026-12-14", item.id]))?.count).toBe(1);
  expect(await db.weeklyGoals.get(["2026-11-30", item.id])).toBeUndefined();
});
