import Dexie, { type Table } from "dexie";
import {
  MINIMUM_DURATION_MS,
  transition,
  type Task,
  type Command,
} from "../../domain/task";
import {
  planningDeck,
  DEFAULT_RULES,
  DEFAULT_TEMPLATES,
  operatingDate,
  slotsFor,
  isWeekend,
  validateSelection,
  type Plan,
  type Rules,
  type Template,
} from "../../domain/plan";
import type { TimetableDraft, TimetableVersion } from "../../domain/timetable";
import type {
  WeeklyActivity,
  WeeklyBlock,
  WeeklyGoal,
  WeeklySubject,
} from "../../domain/weekly";
interface Profile {
  id: string;
  nickname: string;
  dragonName?: string;
}
interface Event {
  id: string;
  taskId: string;
  seq: number;
  type: string;
  payload: unknown;
  occurredAt: number;
}
interface Outbox {
  eventId: string;
  state: "PENDING";
  deviceSeq: number;
  attempts: number;
}
interface Meta {
  key: string;
  value: number;
}
export class RoutineDB extends Dexie {
  weeklyActivities!: Table<WeeklyActivity, string>;
  weeklyBlocks!: Table<WeeklyBlock, string>;
  weeklySubjects!: Table<WeeklySubject, string>;
  weeklyGoals!: Table<WeeklyGoal, [string, string]>;
  timetableDrafts!: Table<TimetableDraft, string>;
  timetableVersions!: Table<TimetableVersion, string>;
  templates!: Table<Template, string>;
  rules!: Table<Rules, string>;
  profiles!: Table<Profile, string>;
  plans!: Table<Plan, string>;
  tasks!: Table<Task, string>;
  events!: Table<Event, string>;
  outbox!: Table<Outbox, string>;
  meta!: Table<Meta, string>;
  constructor(name = "KidsRoutineSandbox-v1") {
    super(name);
    this.version(1).stores({
      profiles: "id",
      plans: "id,childId,date",
      tasks: "id,planId,status",
      events: "id,taskId,seq",
      outbox: "eventId,state,deviceSeq",
      meta: "key",
    });
    this.version(2)
      .stores({ templates: "id,role", rules: "id" })
      .upgrade(async (tx) => {
        await tx.table("templates").bulkPut(DEFAULT_TEMPLATES);
        await tx.table("rules").put(DEFAULT_RULES);
        for (const plan of await tx.table("plans").toArray()) {
          const tasks = await tx
            .table("tasks")
            .where("planId")
            .equals(plan.id)
            .toArray();
          await tx.table("plans").update(plan.id, {
            legacy: true,
            success:
              tasks.length > 0 && tasks.every((t) => t.status === "DONE"),
          });
        }
      });
    this.version(3)
      .stores({
        timetableDrafts: "id",
        timetableVersions: "id,childId,effectiveFrom,revision",
      })
      .upgrade(async (tx) => {
        await tx.table("plans").toCollection().modify({ mode: "LEGACY_FREE" });
      });
    this.version(4).stores({
      weeklyActivities: "id,archived,createdAt",
      weeklyBlocks: "id,activityId,week,date,state",
    });
    this.version(5).stores({
      weeklySubjects: "id",
      weeklyGoals: "[week+activityId],week,activityId",
    });
  }
}
export const db = new RoutineDB();
export async function record(
  database: RoutineDB,
  taskId: string,
  type: string,
  payload: unknown,
  now: number,
) {
  const seq = ((await database.meta.get("sequence"))?.value ?? 0) + 1;
  const id = crypto.randomUUID();
  await database.meta.put({ key: "sequence", value: seq });
  await database.events.add({
    id,
    taskId,
    seq,
    type,
    payload,
    occurredAt: now,
  });
  await database.outbox.add({
    eventId: id,
    state: "PENDING",
    deviceSeq: seq,
    attempts: 0,
  });
}
export async function chooseActivity(
  title: string,
  icon: string,
  database = db,
  now = Date.now(),
) {
  return database.transaction(
    "rw",
    [
      database.profiles,
      database.plans,
      database.tasks,
      database.events,
      database.outbox,
      database.meta,
    ],
    async () => {
      const existing = await database.tasks.toArray();
      if (existing.length) throw new Error("이미 고른 활동이 있어요.");
      const childId = "demo-child";
      const planId = crypto.randomUUID();
      const id = crypto.randomUUID();
      await database.profiles.put({
        ...(await database.profiles.get(childId)),
        id: childId,
        nickname: "우리 아이",
      });
      await database.plans.add({
        id: planId,
        childId,
        date: new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Seoul",
        }).format(now),
      });
      const task: Task = {
        id,
        planId,
        childId,
        title,
        icon,
        status: "READY",
        minimumDurationMs: MINIMUM_DURATION_MS,
        accumulatedActiveMs: 0,
        activeSegmentStartedAt: null,
        completedAt: null,
        reflection: null,
        revision: 0,
      };
      await database.tasks.add(task);
      await record(database, id, "PLAN_CREATED", { planId, childId }, now);
      await record(database, id, "TASK_CREATED", task, now);
      return task;
    },
  );
}
export async function dispatch(
  id: string,
  command: Command,
  database = db,
  now = Date.now(),
) {
  await advanceDay(database, now);
  return database.transaction(
    "rw",
    [
      database.plans,
      database.tasks,
      database.events,
      database.outbox,
      database.meta,
    ],
    async () => {
      const task = await database.tasks.get(id);
      if (!task) throw new Error("활동을 찾지 못했어요.");
      const plan = await database.plans.get(task.planId);
      if (plan?.closed || plan?.restDay)
        throw new Error("종료된 계획이에요. 오늘의 계획을 확인해 주세요.");
      if (
        (command.type === "REFLECT" && task.status === "DONE") ||
        (command.type === "FINISH" && task.status === "REFLECTING") ||
        (command.type === "START" && task.status === "IN_PROGRESS") ||
        (command.type === "COMPLETE" && task.status === "DONE")
      )
        return task;
      if (command.type === "START") {
        const active = await database.tasks
          .where("planId")
          .equals(task.planId)
          .toArray();
        if (
          active.some(
            (t) =>
              t.id !== id &&
              ["IN_PROGRESS", "PAUSED", "REFLECTING"].includes(t.status),
          )
        )
          throw new Error(
            "하고 있는 활동을 먼저 마치거나 잠시 돌려놓아 주세요.",
          );
      }
      if (command.type === "BAILOUT") {
        if (plan?.bailoutUsed || plan?.rules?.allowBailout === false)
          throw new Error("다른 일 먼저 하기는 하루 한 번 사용할 수 있어요.");
        if (plan) await database.plans.update(plan.id, { bailoutUsed: true });
      }
      const next = transition(task, command, now);
      await database.tasks.put(next);
      await record(database, id, command.type, command, now);
      const tasks = await database.tasks
        .where("planId")
        .equals(task.planId)
        .toArray();
      const activities = tasks.filter(
        (t) => !t.rest && (plan?.mode !== "TIMETABLE" || t.required !== false),
      );
      if (plan)
        await database.plans.update(plan.id, {
          success:
            activities.length > 0 &&
            activities.every((t) => t.status === "DONE"),
        });
      return next;
    },
  );
}

export async function initialize(database = db) {
  await database.transaction(
    "rw",
    [database.templates, database.rules],
    async () => {
      if (!(await database.rules.get("local"))) {
        await database.rules.put(DEFAULT_RULES);
        await database.templates.bulkPut(DEFAULT_TEMPLATES);
      }
    },
  );
}
export async function advanceDay(database = db, now = Date.now()) {
  const date = operatingDate(now);
  await database.transaction(
    "rw",
    [
      database.plans,
      database.tasks,
      database.events,
      database.outbox,
      database.meta,
    ],
    async () => {
      const plans = await database.plans.toArray();
      for (const plan of plans.filter((p) => p.date < date && !p.closed)) {
        const tasks = await database.tasks
          .where("planId")
          .equals(plan.id)
          .toArray();
        for (const task of tasks.filter(
          (t) => !["DONE", "EXPIRED"].includes(t.status),
        )) {
          await database.tasks.update(task.id, {
            status: "EXPIRED",
            activeSegmentStartedAt: null,
            pauseUntil: null,
            revision: task.revision + 1,
          });
          await record(database, task.id, "EXPIRED", {}, now);
        }
        await database.plans.update(plan.id, { closed: true });
      }
      const paused = await database.tasks
        .where("status")
        .equals("PAUSED")
        .toArray();
      for (const task of paused)
        if (task.pauseUntil && task.pauseUntil <= now) {
          await database.tasks.put(transition(task, { type: "RESUME" }, now));
          await record(database, task.id, "RESUME", {}, now);
        }
    },
  );
}
export async function createPlan(
  ids: string[],
  restDay = false,
  database = db,
  now = Date.now(),
) {
  await initialize(database);
  await advanceDay(database, now);
  return database.transaction(
    "rw",
    [
      database.rules,
      database.templates,
      database.profiles,
      database.plans,
      database.tasks,
      database.events,
      database.outbox,
      database.meta,
    ],
    async () => {
      const date = operatingDate(now);
      const history = await database.plans.toArray();
      if (history.some((p) => p.date === date && p.childId === "demo-child"))
        throw new Error("오늘의 계획은 이미 정해졌어요.");
      const rules = (await database.rules.get("local"))!;
      if (restDay && !rules.allowRest)
        throw new Error("오늘은 휴식일 선택이 꺼져 있어요.");
      const chosen = restDay
        ? []
        : validateSelection(
            ids,
            planningDeck(
              await database.templates.toArray(),
              date,
              rules,
              history,
            ),
            date,
            rules,
            history,
          );
      const plan: Plan = {
        id: crypto.randomUUID(),
        childId: "demo-child",
        date,
        weekend: isWeekend(date),
        mode: "WEEKEND_FREE",
        rules,
        templateIds: chosen.map((t) => t.id),
        restDay: restDay || (chosen.length > 0 && chosen.every((t) => t.rest)),
        bailoutUsed: false,
        success: false,
      };
      await database.profiles.put({
        ...(await database.profiles.get("demo-child")),
        id: "demo-child",
        nickname: "우리 아이",
      });
      await database.plans.add(plan);
      await record(database, plan.id, "PLAN_CREATED", plan, now);
      for (const [i, card] of chosen.entries()) {
        const task: Task = {
          id: crypto.randomUUID(),
          planId: plan.id,
          childId: plan.childId,
          title: card.title,
          icon: card.icon,
          templateId: card.id,
          slotIndex: i,
          chunk: slotsFor(date, rules)[i],
          rest: !!card.rest,
          status: "READY",
          minimumDurationMs: card.rest ? 0 : card.minutes * 60000,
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
export async function saveRules(value: Rules, database = db) {
  if (
    ![1, 2].includes(value.weekendSlots) ||
    ![0, 3].includes(value.consecutiveLimit)
  )
    throw new Error("운영 설정을 확인해 주세요.");
  await database.transaction(
    "rw",
    [database.rules, database.events, database.outbox, database.meta],
    async () => {
      const previous = await database.rules.get("local");
      const next = {
        ...value,
        id: "local",
        version: (previous?.version ?? 0) + 1,
      };
      await database.rules.put(next);
      await record(database, "local", "RULES_UPDATED", next, Date.now());
    },
  );
}
export async function saveTemplate(value: Template, database = db) {
  if (
    !value.title.trim() ||
    value.title.length > 100 ||
    ![15, 25, 40].includes(value.minutes) ||
    !["ANCHOR", "ROTATION", "FREE"].includes(value.role) ||
    !["EVERYDAY", "WEEKDAY_ONLY", "WEEKEND_ONLY"].includes(value.dayType) ||
    !["학습", "생활", "놀이"].includes(value.category)
  )
    throw new Error("제목과 활동 시간을 확인해 주세요.");
  await database.transaction(
    "rw",
    [database.templates, database.events, database.outbox, database.meta],
    async () => {
      await database.templates.put({ ...value, title: value.title.trim() });
      await record(database, value.id, "TEMPLATE_UPDATED", value, Date.now());
    },
  );
}
export async function markRestDay(id: string, database = db, now = Date.now()) {
  await advanceDay(database, now);
  await database.transaction(
    "rw",
    [
      database.plans,
      database.tasks,
      database.events,
      database.outbox,
      database.meta,
    ],
    async () => {
      const plan = await database.plans.get(id);
      if (!plan || plan.closed) throw new Error("종료된 계획이에요.");
      await database.plans.update(id, { restDay: true, success: false });
      for (const t of await database.tasks.where("planId").equals(id).toArray())
        if (t.status !== "DONE")
          await database.tasks.update(t.id, {
            status: "EXPIRED",
            activeSegmentStartedAt: null,
            pauseUntil: null,
          });
      await record(database, id, "REST_DAY", {}, now);
    },
  );
}
