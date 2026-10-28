import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, expect, it } from "vitest";
import {
  RoutineDB,
  createPlan,
  dispatch,
  initialize,
  advanceDay,
  saveTemplate,
  markRestDay,
} from "../src/data/local/db";
const dbs: RoutineDB[] = [];
const monday = Date.parse("2026-10-26T07:00:00Z");
function fresh() {
  const db = new RoutineDB(crypto.randomUUID());
  dbs.push(db);
  return db;
}
afterEach(async () => {
  for (const db of dbs.splice(0)) await db.delete();
});
it("snapshots cards, prevents simultaneous activities and persists daily bailout budget", async () => {
  const db = fresh();
  const plan = await createPlan(
    ["reading", "drawing", "rest"],
    false,
    db,
    monday,
  );
  const tasks = await db.tasks
    .where("planId")
    .equals(plan.id)
    .sortBy("slotIndex");
  await saveTemplate(
    {
      ...(await db.templates.get("reading"))!,
      title: "수정한 이름",
      minutes: 40,
    },
    db,
  );
  expect((await db.tasks.get(tasks[0].id))?.title).toBe("책 읽기");
  await dispatch(tasks[0].id, { type: "START" }, db, monday);
  await expect(
    dispatch(tasks[1].id, { type: "START" }, db, monday),
  ).rejects.toThrow();
  await dispatch(tasks[0].id, { type: "BAILOUT" }, db, monday + 1000);
  await dispatch(tasks[1].id, { type: "START" }, db, monday + 2000);
  await expect(
    dispatch(tasks[1].id, { type: "BAILOUT" }, db, monday + 3000),
  ).rejects.toThrow();
  expect((await db.plans.get(plan.id))?.bailoutUsed).toBe(true);
  await expect(
    createPlan(["reading", "drawing", "rest"], false, db, monday),
  ).rejects.toThrow();
});
it("expires old tasks at next operating day and keeps completed history", async () => {
  const db = fresh();
  const plan = await createPlan(
    ["reading", "drawing", "rest"],
    false,
    db,
    monday,
  );
  const tasks = await db.tasks
    .where("planId")
    .equals(plan.id)
    .sortBy("slotIndex");
  await dispatch(tasks[0].id, { type: "START" }, db, monday);
  await dispatch(tasks[0].id, { type: "FINISH" }, db, monday + 900000);
  await dispatch(
    tasks[0].id,
    { type: "REFLECT", reflection: "HARD" },
    db,
    monday + 901000,
  );
  await advanceDay(db, Date.parse("2026-10-26T21:00:00Z"));
  expect((await db.tasks.get(tasks[0].id))?.status).toBe("DONE");
  expect((await db.tasks.get(tasks[1].id))?.status).toBe("EXPIRED");
  expect((await db.plans.get(plan.id))?.closed).toBe(true);
  await createPlan(
    ["reading", "tidy", "rest"],
    false,
    db,
    Date.parse("2026-10-26T21:00:00Z"),
  );
  expect(await db.plans.count()).toBe(2);
});
it("counts success only after all non-rest activities and can mark a rest day without deleting completions", async () => {
  const db = fresh();
  const plan = await createPlan(
    ["reading", "drawing", "rest"],
    false,
    db,
    monday,
  );
  const tasks = await db.tasks
    .where("planId")
    .equals(plan.id)
    .sortBy("slotIndex");
  for (const t of tasks.slice(0, 2)) {
    await dispatch(t.id, { type: "START" }, db, monday);
    await dispatch(t.id, { type: "FINISH" }, db, monday + 900000);
    await dispatch(
      t.id,
      { type: "REFLECT", reflection: "NORMAL" },
      db,
      monday + 900001,
    );
  }
  expect((await db.plans.get(plan.id))?.success).toBe(true);
  await markRestDay(plan.id, db, monday + 900002);
  expect((await db.plans.get(plan.id))?.success).toBe(false);
  expect((await db.tasks.get(tasks[0].id))?.status).toBe("DONE");
});
it("migrates the v1 database without losing tasks or pending events", async () => {
  const name = crypto.randomUUID();
  const old = new Dexie(name);
  old.version(1).stores({
    profiles: "id",
    plans: "id,childId,date",
    tasks: "id,planId,status",
    events: "id,taskId,seq",
    outbox: "eventId,state,deviceSeq",
    meta: "key",
  });
  await old
    .table("plans")
    .put({ id: "old", childId: "demo-child", date: "2026-10-25" });
  await old
    .table("tasks")
    .put({ id: "t", planId: "old", status: "DONE", title: "기존 활동" });
  await old
    .table("outbox")
    .put({ eventId: "e", state: "PENDING", deviceSeq: 1, attempts: 0 });
  old.close();
  const db = new RoutineDB(name);
  dbs.push(db);
  await initialize(db);
  expect((await db.plans.get("old"))?.legacy).toBe(true);
  expect((await db.tasks.get("t"))?.title).toBe("기존 활동");
  expect((await db.plans.get("old"))?.success).toBe(true);
  expect(await db.outbox.count()).toBe(1);
});
it("restores an expired pause and leaves the current plan rules unchanged", async () => {
  const db = fresh();
  const plan = await createPlan(
    ["reading", "drawing", "rest"],
    false,
    db,
    monday,
  );
  const task = (
    await db.tasks.where("planId").equals(plan.id).sortBy("slotIndex")
  )[0];
  await dispatch(task.id, { type: "START" }, db, monday);
  await dispatch(task.id, { type: "PAUSE" }, db, monday + 60000);
  db.close();
  await db.open();
  await advanceDay(db, monday + 780000);
  const restored = await db.tasks.get(task.id);
  expect(restored?.status).toBe("IN_PROGRESS");
  expect(restored?.activeSegmentStartedAt).toBe(monday + 660000);
  const { saveRules } = await import("../src/data/local/db");
  await saveRules(
    { ...plan.rules!, requireAnchor: false, weekendSlots: 1 },
    db,
  );
  expect((await db.plans.get(plan.id))?.rules?.requireAnchor).toBe(true);
});
