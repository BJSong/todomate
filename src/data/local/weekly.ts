import { db, record, type RoutineDB } from "./db";
import { operatingDate, weekStart } from "../../domain/plan";
import {
  activeTime,
  currentWeek,
  dayEnd,
  validateActivity,
  validateBlockDetails,
  COLORS,
  type ActivityInput,
  type BlockInput,
  type WeeklySubject,
  type WeeklyBlock,
} from "../../domain/weekly";

function tables(database: RoutineDB) {
  return [
    database.weeklyActivities,
    database.weeklyBlocks,
    database.weeklySubjects,
    database.weeklyGoals,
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
  return database.transaction("rw", tables(database), async () => {
    await expire(database, now);
    const week = currentWeek(now);
    const known = new Set(
      (await database.weeklyGoals.where("week").equals(week).toArray()).map(
        (goal) => goal.activityId,
      ),
    );
    for (const activity of await database.weeklyActivities.toArray()) {
      if (!activity.archived && !known.has(activity.id)) {
        await database.weeklyGoals.put({
          week,
          activityId: activity.id,
          count: activity.count,
        });
      }
    }
  });
}

async function checkSubject(
  database: RoutineDB,
  id?: string | null,
  previous?: string | null,
) {
  if (!id) return;
  const subject = await database.weeklySubjects.get(id);
  if (!subject || (subject.archived && id !== previous)) {
    throw new Error("선택할 수 있는 과목을 골라 주세요.");
  }
}

export async function saveSubject(
  input: Pick<WeeklySubject, "name" | "color">,
  id?: string,
  database = db,
  now = Date.now(),
) {
  const name = input.name.trim();
  if (!name || name.length > 40)
    throw new Error("과목 이름을 1~40자로 입력해 주세요.");
  if (!COLORS.some((color) => color.value === input.color))
    throw new Error("팔레트에서 색상을 골라 주세요.");
  return database.transaction("rw", tables(database), async () => {
    const previous = id ? await database.weeklySubjects.get(id) : undefined;
    if (id && !previous) throw new Error("과목을 찾을 수 없어요.");
    const subject = {
      id: id ?? crypto.randomUUID(),
      name,
      color: input.color,
      archived: previous?.archived ?? false,
    };
    await database.weeklySubjects.put(subject);
    await record(database, subject.id, "WEEKLY_SUBJECT_SAVED", subject, now);
    return subject;
  });
}

export async function setSubjectArchived(
  id: string,
  archived: boolean,
  database = db,
  now = Date.now(),
) {
  return database.transaction("rw", tables(database), async () => {
    if (!(await database.weeklySubjects.update(id, { archived })))
      throw new Error("과목을 찾을 수 없어요.");
    await record(database, id, "WEEKLY_SUBJECT_ARCHIVED", { archived }, now);
  });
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
    await checkSubject(database, input.subjectId, previous?.subjectId);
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
    const week = currentWeek(now);
    await database.weeklyGoals.put({
      week,
      activityId: value.id,
      count: value.count,
    });
    if (previous && previous.count !== value.count) {
      await database.weeklyGoals
        .where("activityId")
        .equals(value.id)
        .filter((goal) => goal.week > week)
        .modify({ count: value.count });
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
    await record(database, id, "WEEKLY_ACTIVITY_DELETED", {}, now);
  });
}
function assertDate(date: string) {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  ) {
    throw new Error("올바른 날짜를 선택해 주세요.");
  }
}

function validateRecord(input: BlockInput) {
  assertDate(input.date);
  validateBlockDetails(input);
  if (
    input.actualMs !== undefined &&
    (!Number.isSafeInteger(input.actualMs) || input.actualMs < 0)
  ) {
    throw new Error("실제 수행시간을 확인해 주세요.");
  }
}

async function rememberGoal(
  database: RoutineDB,
  activityId: string | null,
  week: string,
  now: number,
) {
  if (!activityId || week < currentWeek(now)) return;
  const activity = await database.weeklyActivities.get(activityId);
  if (activity)
    await database.weeklyGoals.put({ week, activityId, count: activity.count });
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
    .filter((item) => item.id !== block.id)
    .sort((a, b) => a.order - b.order);
  const position = Math.max(0, Math.min(list.length, index));
  list.splice(position, 0, block);
  for (const [order, item] of list.entries()) {
    if (item.id !== block.id && item.order !== order)
      await database.weeklyBlocks.update(item.id, { order });
  }
  return { ...block, date, week: weekStart(date), order: position };
}

async function insertBlock(
  database: RoutineDB,
  input: BlockInput,
  activityId: string | null,
  color: string,
  index: number,
  now: number,
) {
  const actualMs = input.actualMs ?? 0;
  const startedAt = input.completed || actualMs > 0 ? now : null;
  const block: WeeklyBlock = {
    id: crypto.randomUUID(),
    activityId,
    date: input.date,
    week: weekStart(input.date),
    order: 0,
    name: input.name.trim(),
    minutes: input.minutes,
    subjectId: input.subjectId,
    color,
    state: input.completed
      ? "DONE"
      : incompleteState(input.date, startedAt, now),
    activeMs: actualMs,
    runningSince: null,
    startedAt,
    completedAt: input.completed ? now : null,
    revision: 0,
    undoInvalidated: true,
  };
  const placed = await reorder(database, block, block.date, index);
  await database.weeklyBlocks.add(placed);
  await rememberGoal(database, activityId, placed.week, now);
  await record(database, placed.id, "WEEKLY_BLOCK_PLACED", placed, now);
  return placed;
}

export async function placeBlock(
  activityId: string,
  date: string,
  index = Infinity,
  database = db,
  now = Date.now(),
) {
  assertDate(date);
  return database.transaction("rw", tables(database), async () => {
    const activity = await database.weeklyActivities.get(activityId);
    if (!activity || activity.archived)
      throw new Error("고를 수 없는 할 일이에요.");
    return insertBlock(
      database,
      { ...activity, date, completed: false },
      activityId,
      activity.color,
      index,
      now,
    );
  });
}

export async function addOneOffBlock(
  input: BlockInput,
  database = db,
  now = Date.now(),
) {
  validateRecord(input);
  return database.transaction("rw", tables(database), async () => {
    await checkSubject(database, input.subjectId);
    return insertBlock(database, input, null, COLORS[0].value, Infinity, now);
  });
}

function incompleteState(date: string, startedAt: number | null, now: number) {
  if (date < operatingDate(now)) return "MISSED";
  return startedAt === null ? "PLANNED" : "PAUSED";
}

export function canReturnBlock(block: WeeklyBlock) {
  return (
    block.activityId !== null &&
    block.startedAt === null &&
    (block.state === "PLANNED" || block.state === "MISSED")
  );
}

export async function deleteBlock(id: string, database = db, now = Date.now()) {
  return database.transaction("rw", tables(database), async () => {
    if (!(await database.weeklyBlocks.get(id))) return;
    await database.weeklyBlocks.delete(id);
    await record(database, id, "WEEKLY_BLOCK_DELETED", {}, now);
  });
}

export async function moveBlock(
  id: string,
  date: string | null,
  index = Infinity,
  database = db,
  now = Date.now(),
) {
  if (date !== null) assertDate(date);
  return database.transaction("rw", tables(database), async () => {
    const block = await database.weeklyBlocks.get(id);
    if (!block) throw new Error("할 일을 찾을 수 없어요.");
    if (date === null) {
      if (!canReturnBlock(block))
        throw new Error("시작 전의 보관함 할 일만 돌려놓을 수 있어요.");
      await database.weeklyBlocks.delete(id);
    } else {
      const next = await reorder(database, block, date, index);
      const moved = date !== block.date;
      await database.weeklyBlocks.put({
        ...next,
        state:
          !moved || block.state === "DONE"
            ? block.state
            : incompleteState(date, block.startedAt, now),
        activeMs: moved ? activeTime(block, now) : block.activeMs,
        runningSince: moved ? null : block.runningSince,
        revision: block.revision + 1,
        undoInvalidated: true,
      });
      await rememberGoal(database, block.activityId, next.week, now);
    }
    await record(
      database,
      id,
      "WEEKLY_BLOCK_MOVED",
      { date, index: Number.isFinite(index) ? index : null },
      now,
    );
  });
}

export async function editBlock(
  id: string,
  input: BlockInput,
  expectedRevision: number,
  database = db,
  now = Date.now(),
) {
  validateRecord(input);
  return database.transaction("rw", tables(database), async () => {
    const block = await database.weeklyBlocks.get(id);
    if (!block || block.revision !== expectedRevision)
      throw new Error("기록이 달라졌어요. 편집창을 다시 열어 주세요.");
    await checkSubject(database, input.subjectId, block.subjectId);
    const activeMs = input.actualMs ?? activeTime(block, now);
    const startedAt =
      block.startedAt ?? (activeMs > 0 || input.completed ? now : null);
    const next =
      input.date === block.date
        ? block
        : await reorder(database, block, input.date, Infinity);
    const updated: WeeklyBlock = {
      ...next,
      name: input.name.trim(),
      minutes: input.minutes,
      subjectId: input.subjectId,
      state: input.completed
        ? "DONE"
        : incompleteState(input.date, startedAt, now),
      activeMs,
      runningSince: null,
      startedAt,
      completedAt: input.completed ? (block.completedAt ?? now) : null,
      revision: block.revision + 1,
      undoInvalidated: true,
    };
    await database.weeklyBlocks.put(updated);
    await rememberGoal(database, block.activityId, updated.week, now);
    await record(database, id, "WEEKLY_BLOCK_EDITED", updated, now);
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
        block.undoInvalidated ||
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
        undoInvalidated: false,
        revision: block.revision + 1,
      });
    }
    await record(database, id, `WEEKLY_${command}`, {}, now);
  });
}
