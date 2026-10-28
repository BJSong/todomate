import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import { RoutineDB, chooseActivity, dispatch } from "../src/data/local/db";
import { MINIMUM_DURATION_MS } from "../src/domain/task";
const databases: RoutineDB[] = [];
afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.delete()));
});
it("persists state and queues only one completion under concurrent taps", async () => {
  const db = new RoutineDB(crypto.randomUUID());
  databases.push(db);
  const task = await chooseActivity("책 읽기", "📖", db, 1000);
  await dispatch(task.id, { type: "START" }, db, 1000);
  await dispatch(task.id, { type: "FINISH" }, db, 1000 + MINIMUM_DURATION_MS);
  await Promise.all([
    dispatch(task.id, { type: "REFLECT", reflection: "EASY" }, db, 902000),
    dispatch(task.id, { type: "REFLECT", reflection: "EASY" }, db, 902000),
  ]);
  expect((await db.tasks.get(task.id))?.status).toBe("DONE");
  expect(await db.events.count()).toBe(5);
  expect(await db.outbox.count()).toBe(5);
  db.close();
  await db.open();
  expect((await db.tasks.get(task.id))?.reflection).toBe("EASY");
});
it("rolls back state when outbox cannot be saved", async () => {
  const db = new RoutineDB(crypto.randomUUID());
  databases.push(db);
  const task = await chooseActivity("책 읽기", "📖", db, 1000);
  db.outbox.hook("creating", () => {
    throw new Error("disk full");
  });
  await expect(dispatch(task.id, { type: "START" }, db, 1000)).rejects.toThrow(
    "disk full",
  );
  expect((await db.tasks.get(task.id))?.status).toBe("READY");
  expect(await db.events.count()).toBe(2);
});
