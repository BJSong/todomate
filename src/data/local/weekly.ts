import { db, record, type RoutineDB } from "./db";
import { operatingDate } from "../../domain/plan";
import {
  activeTime,
  currentWeek,
  dayEnd,
  validateActivity,
  weekDays,
  type ActivityInput,
  type WeeklyBlock,
} from "../../domain/weekly";

function tables(database: RoutineDB) {
  return [
    database.weeklyActivities,
    database.weeklyBlocks,
    database.events,
    database.outbox,
    database.meta,
  ];
}
async function expire(database: RoutineDB, now: number) {
  const today = operatingDate(now);
  const previous = await database.weeklyBlocks
    .where("state")
    .anyOf("PLANNED", "RUNNING", "PAUSED")
    .filter((b) => b.date < today)
    .toArray();
  for (const block of previous) {
    if (block.state === "DONE" || block.state === "MISSED") continue;
    await database.weeklyBlocks.update(block.id, {
      state: "MISSED",
      activeMs: activeTime(block, Math.min(now, dayEnd(block.date))),
      runningSince: null,
      revision: block.revision + 1,
    });
    await record(database, block.id, "WEEKLY_DAY_CLOSED", {}, now);
  }
}
export async function settleWeekly(database = db, now = Date.now()) {
  return database.transaction("rw", tables(database), () =>
    expire(database, now),
  );
}
export async function saveActivity(
  input: ActivityInput,
  id?: string,
  database = db,
  now = Date.now(),
) {
  validateActivity(input);
  return database.transaction("rw", tables(database), async () => {
    await expire(database, now);
    const previous = id ? await database.weeklyActivities.get(id) : undefined;
    if (id && (!previous || previous.archived))
      throw new Error("삭제된 할 일이에요. 목록을 다시 확인해 주세요.");
    const value = {
      ...input,
      name: input.name.trim(),
      id: id ?? crypto.randomUUID(),
      archived: false,
      createdAt: previous?.createdAt ?? now,
      order:
        previous?.order ??
        Math.max(
          -1,
          ...(await database.weeklyActivities.toArray()).map(
            (a) => a.order ?? 0,
          ),
        ) + 1,
    };
    await database.weeklyActivities.put(value);
    if (previous) {
      const blocks = await database.weeklyBlocks
        .where("activityId")
        .equals(value.id)
        .toArray();
      for (const block of blocks.filter((b) => b.state === "PLANNED")) {
        await database.weeklyBlocks.update(block.id, {
          name: value.name,
          minutes: value.minutes,
          color: value.color,
          revision: block.revision + 1,
        });
      }
    }
    await record(database, value.id, "WEEKLY_ACTIVITY_SAVED", value, now);
    return value;
  });
}
export async function deleteActivity(
  id: string,
  database = db,
  now = Date.now(),
) {
  return database.transaction("rw", tables(database), async () => {
    await expire(database, now);
    const value = await database.weeklyActivities.get(id);
    if (!value || value.archived) return;
    await database.weeklyActivities.update(id, { archived: true });
    const blocks = await database.weeklyBlocks
      .where("activityId")
      .equals(id)
      .toArray();
    await database.weeklyBlocks.bulkDelete(
      blocks.filter((b) => b.state === "PLANNED").map((b) => b.id),
    );
    await record(database, id, "WEEKLY_ACTIVITY_DELETED", {}, now);
  });
}
/** Reserve a weekly occurrence atomically, including concurrent tabs. */
export async function placeBlock(
  activityId: string,
  date: string,
  index = Infinity,
  database = db,
  now = Date.now(),
) {
  return database.transaction("rw", tables(database), async () => {
    await expire(database, now);
    assertDate(date, now);
    const activity = await database.weeklyActivities.get(activityId);
    if (!activity || activity.archived)
      throw new Error("고를 수 없는 할 일이에요.");
    const blocks = await database.weeklyBlocks
      .where("week")
      .equals(currentWeek(now))
      .toArray();
    if (
      blocks.filter((b) => b.activityId === activityId).length >= activity.count
    )
      throw new Error("이번 주 횟수를 모두 배치했어요.");
    const block: WeeklyBlock = {
      id: crypto.randomUUID(),
      activityId,
      week: currentWeek(now),
      date,
      order: 0,
      name: activity.name,
      minutes: activity.minutes,
      color: activity.color,
      state: "PLANNED",
      activeMs: 0,
      runningSince: null,
      startedAt: null,
      completedAt: null,
      revision: 0,
    };
    await database.weeklyBlocks.add(block);
    await reorder(database, block, date, index);
    await record(database, block.id, "WEEKLY_BLOCK_PLACED", block, now);
    return block;
  });
}
function assertDate(date: string, now: number) {
  if (!weekDays(currentWeek(now)).includes(date) || date < operatingDate(now))
    throw new Error("이번 주의 오늘 이후 요일에 놓아 주세요.");
}
async function reorder(
  database: RoutineDB,
  block: WeeklyBlock,
  date: string,
  index: number,
) {
  const list = (
    await database.weeklyBlocks.where("date").equals(date).toArray()
  )
    .filter((b) => b.id !== block.id)
    .sort((a, b) => a.order - b.order);
  const position = Math.max(0, Math.min(list.length, index));
  list.splice(position, 0, { ...block, date });
  for (const [order, item] of list.entries())
    await database.weeklyBlocks.update(item.id, { date, order });
}
export async function moveBlock(
  id: string,
  date: string | null,
  index = Infinity,
  database = db,
  now = Date.now(),
) {
  return database.transaction("rw", tables(database), async () => {
    await expire(database, now);
    const block = await database.weeklyBlocks.get(id);
    if (!block || block.state !== "PLANNED")
      throw new Error("시작한 할 일은 옮길 수 없어요.");
    if (block.week !== currentWeek(now))
      throw new Error("지난주 기록은 옮길 수 없어요.");
    if (date) {
      assertDate(date, now);
      await reorder(database, block, date, index);
    } else await database.weeklyBlocks.delete(id);
    await record(
      database,
      id,
      "WEEKLY_BLOCK_MOVED",
      { date, index: Number.isFinite(index) ? index : null },
      now,
    );
  });
}
export async function commandBlock(
  id: string,
  command: "START" | "PAUSE" | "COMPLETE" | "UNDO" | "RESET",
  database = db,
  now = Date.now(),
) {
  return database.transaction("rw", tables(database), async () => {
    await expire(database, now);
    const block = await database.weeklyBlocks.get(id);
    if (!block || block.date !== operatingDate(now) || block.state === "MISSED")
      throw new Error("오늘의 할 일만 수행할 수 있어요.");
    if (command === "START" && block.state === "RUNNING") return;
    if (command === "COMPLETE" && block.state === "DONE") return;
    if (command === "START") {
      if (block.state === "DONE") throw new Error("완료한 할 일이에요.");
      const running = await database.weeklyBlocks
        .where("state")
        .equals("RUNNING")
        .toArray();
      for (const other of running) {
        if (other.runningSince !== null && now < other.runningSince)
          throw new Error("기기 시간을 확인해 주세요.");
        await database.weeklyBlocks.update(other.id, {
          activeMs: activeTime(other, now),
          runningSince: null,
          state: "PAUSED",
          revision: other.revision + 1,
        });
        await record(database, other.id, "WEEKLY_PAUSE", {}, now);
      }
      await database.weeklyBlocks.update(id, {
        state: "RUNNING",
        startedAt: block.startedAt ?? now,
        runningSince: now,
        revision: block.revision + 1,
      });
    } else if (command === "RESET") {
      if (!["RUNNING", "PAUSED"].includes(block.state))
        throw new Error(
          "진행 중이거나 일시정지한 할 일만 시작 취소할 수 있어요.",
        );
      await database.weeklyBlocks.update(id, {
        state: "PLANNED",
        activeMs: 0,
        runningSince: null,
        startedAt: null,
        completedAt: null,
        revision: block.revision + 1,
      });
    } else if (command === "UNDO") {
      if (
        block.state !== "DONE" ||
        block.completedAt === null ||
        now < block.completedAt ||
        now - block.completedAt > 15000
      )
        throw new Error("완료 직후 15초 동안 되돌릴 수 있어요.");
      await database.weeklyBlocks.update(id, {
        state: "PAUSED",
        completedAt: null,
        revision: block.revision + 1,
      });
    } else {
      if (
        block.startedAt === null ||
        !["RUNNING", "PAUSED"].includes(block.state)
      )
        throw new Error("먼저 할 일을 시작해 주세요.");
      if (block.runningSince !== null && now < block.runningSince)
        throw new Error("기기 시간을 확인해 주세요.");
      await database.weeklyBlocks.update(id, {
        state: command === "PAUSE" ? "PAUSED" : "DONE",
        activeMs: activeTime(block, now),
        runningSince: null,
        completedAt: command === "COMPLETE" ? now : null,
        revision: block.revision + 1,
      });
    }
    await record(database, id, `WEEKLY_${command}`, {}, now);
  });
}
