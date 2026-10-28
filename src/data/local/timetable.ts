import { db, record, initialize, advanceDay, type RoutineDB } from "./db";
import {
  EMPTY_WEEK,
  validateWeek,
  versionFor,
  type Week,
} from "../../domain/timetable";
import { operatingDate, isWeekend, weekday } from "../../domain/plan";
import type { Task } from "../../domain/task";
export async function saveDraft(days: Week, database = db) {
  // Drafts may be incomplete; publishing validates them.
  await database.transaction("rw", database.timetableDrafts, async () => {
    const previous = await database.timetableDrafts.get("local");
    await database.timetableDrafts.put({
      id: "local",
      days,
      revision: (previous?.revision ?? 0) + 1,
    });
  });
}
export async function publishTimetable(
  days: Week,
  effectiveFrom: string,
  database = db,
  now = Date.now(),
) {
  validateWeek(days);
  const today = operatingDate(now);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom) ||
    Number.isNaN(Date.parse(effectiveFrom + "T12:00:00Z")) ||
    effectiveFrom < today ||
    new Date(effectiveFrom + "T12:00:00Z").toISOString().slice(0, 10) !==
      effectiveFrom
  )
    throw new Error("오늘 이후의 적용 날짜를 골라 주세요.");
  return database.transaction(
    "rw",
    [
      database.timetableVersions,
      database.timetableDrafts,
      database.plans,
      database.events,
      database.outbox,
      database.meta,
    ],
    async () => {
      const todayPlan = await database.plans
        .where("date")
        .equals(today)
        .first();
      if (effectiveFrom === today && todayPlan)
        throw new Error(
          "오늘의 계획이 이미 있어요. 다음 운영일부터 적용해 주세요.",
        );
      const versions = await database.timetableVersions.toArray();
      const value = {
        id: crypto.randomUUID(),
        childId: "demo-child",
        revision: Math.max(0, ...versions.map((v) => v.revision)) + 1,
        days: structuredClone(days),
        effectiveFrom,
        publishedAt: now,
      };
      await database.timetableVersions.add(value);
      await database.timetableDrafts.put({
        id: "local",
        days,
        revision: value.revision,
      });
      await record(database, value.id, "TIMETABLE_PUBLISHED", value, now);
      return value;
    },
  );
}
export async function ensureDailyTimetable(
  database: RoutineDB = db,
  now = Date.now(),
) {
  await initialize(database);
  await advanceDay(database, now);
  const date = operatingDate(now);
  if (isWeekend(date)) return;
  return database.transaction(
    "rw",
    [
      database.timetableVersions,
      database.plans,
      database.tasks,
      database.events,
      database.outbox,
      database.meta,
    ],
    async () => {
      const existing = await database.plans.where("date").equals(date).first();
      if (existing) return existing;
      const version = versionFor(
        await database.timetableVersions.toArray(),
        date,
      );
      if (!version) return;
      const blocks = [...(version.days[String(weekday(date))] ?? [])].sort(
        (a, b) => a.start - b.start,
      );
      const plan = {
        id: crypto.randomUUID(),
        childId: "demo-child",
        date,
        mode: "TIMETABLE" as const,
        sourceVersionId: version.id,
        blocks: blocks.map(({ id, label, start, end }) => ({
          id,
          label,
          start,
          end,
        })),
        restDay: false,
        success: false,
        bailoutUsed: false,
      };
      await database.plans.add(plan);
      await record(database, plan.id, "PLAN_CREATED", plan, now);
      let order = 0;
      for (const block of blocks)
        for (const item of block.items) {
          const task: Task = {
            id: crypto.randomUUID(),
            planId: plan.id,
            childId: plan.childId,
            blockId: block.id,
            sourceItemId: item.id,
            slotIndex: order++,
            title: item.title.trim(),
            icon: "",
            required: item.required,
            chunk: block.label,
            minimumDurationMs: item.minutes * 60000,
            status: "READY",
            accumulatedActiveMs: 0,
            activeSegmentStartedAt: null,
            completedAt: null,
            reflection: null,
            revision: 0,
          };
          await database.tasks.add(task);
          await record(database, task.id, "TASK_CREATED", task, now);
        }
      return plan;
    },
  );
}
export async function loadDraft(database = db) {
  const draft = await database.timetableDrafts.get("local");
  return draft?.days ?? structuredClone(EMPTY_WEEK);
}
export async function saveDragonName(name: string, database = db) {
  if (!name.trim() || name.length > 20)
    throw new Error("용의 이름을 1~20자로 적어 주세요.");
  await database.transaction(
    "rw",
    [database.profiles, database.events, database.outbox, database.meta],
    async () => {
      const previous = await database.profiles.get("demo-child");
      await database.profiles.put({
        id: "demo-child",
        nickname: previous?.nickname ?? "우리 아이",
        dragonName: name.trim(),
      });
      await record(
        database,
        "demo-child",
        "DRAGON_NAMED",
        { name: name.trim() },
        Date.now(),
      );
    },
  );
}
