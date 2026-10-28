export type Status =
  "READY" | "IN_PROGRESS" | "REFLECTING" | "DONE" | "PAUSED" | "EXPIRED";
export type Reflection = "EASY" | "NORMAL" | "HARD";
export interface Task {
  id: string;
  planId: string;
  childId: string;
  title: string;
  icon: string;
  status: Status;
  minimumDurationMs: number;
  accumulatedActiveMs: number;
  activeSegmentStartedAt: number | null;
  completedAt: number | null;
  reflection: Reflection | null;
  revision: number;
  required?: boolean;
  blockId?: string;
  sourceItemId?: string;
  templateId?: string;
  slotIndex?: number;
  chunk?: string;
  rest?: boolean;
  pauseUntil?: number | null;
}
export type Command =
  | { type: "START" }
  | { type: "PAUSE" }
  | { type: "RESUME" }
  | { type: "BAILOUT" }
  | { type: "FINISH" }
  | { type: "BACK" }
  | { type: "COMPLETE" }
  | { type: "SET_REFLECTION"; reflection: Reflection }
  | { type: "REFLECT"; reflection: Reflection };
export const MINIMUM_DURATION_MS = 15 * 60 * 1000;
export function elapsed(task: Task, now: number): number {
  if (task.status === "PAUSED")
    return (
      task.accumulatedActiveMs + Math.max(0, now - (task.pauseUntil ?? now))
    );
  return (
    task.accumulatedActiveMs +
    (task.activeSegmentStartedAt === null
      ? 0
      : Math.max(0, now - task.activeSegmentStartedAt))
  );
}
export function transition(task: Task, command: Command, now: number): Task {
  if (task.activeSegmentStartedAt !== null && now < task.activeSegmentStartedAt)
    throw new Error("기기 시간이 바뀌었어요. 시간을 확인해 주세요.");
  const next = { ...task, revision: task.revision + 1 };
  if (command.type === "SET_REFLECTION" && task.status === "DONE")
    return { ...next, reflection: command.reflection };
  if (
    command.type === "COMPLETE" &&
    ["IN_PROGRESS", "REFLECTING"].includes(task.status)
  ) {
    const duration = elapsed(task, now);
    if (duration < task.minimumDurationMs)
      throw new Error("활동 시간이 조금 더 필요해요.");
    return {
      ...next,
      status: "DONE",
      accumulatedActiveMs: duration,
      activeSegmentStartedAt: null,
      completedAt: now,
    };
  }

  if (command.type === "PAUSE" && task.status === "IN_PROGRESS")
    return {
      ...next,
      status: "PAUSED",
      accumulatedActiveMs: elapsed(task, now),
      activeSegmentStartedAt: null,
      pauseUntil: now + 600000,
    };
  if (command.type === "RESUME" && task.status === "PAUSED")
    return {
      ...next,
      status: "IN_PROGRESS",
      activeSegmentStartedAt: Math.min(now, task.pauseUntil ?? now),
      pauseUntil: null,
    };
  if (
    command.type === "BAILOUT" &&
    ["IN_PROGRESS", "PAUSED"].includes(task.status)
  )
    return {
      ...next,
      status: "READY",
      accumulatedActiveMs: 0,
      activeSegmentStartedAt: null,
      pauseUntil: null,
    };

  if (command.type === "START" && task.status === "READY")
    return { ...next, status: "IN_PROGRESS", activeSegmentStartedAt: now };
  if (command.type === "FINISH" && task.status === "IN_PROGRESS") {
    const duration = elapsed(task, now);
    if (duration < task.minimumDurationMs)
      throw new Error("활동 시간이 조금 더 필요해요.");
    return {
      ...next,
      status: "REFLECTING",
      accumulatedActiveMs: duration,
      activeSegmentStartedAt: null,
    };
  }
  if (command.type === "BACK" && task.status === "REFLECTING")
    return { ...next, status: "IN_PROGRESS", activeSegmentStartedAt: now };
  if (command.type === "REFLECT" && task.status === "REFLECTING")
    return {
      ...next,
      status: "DONE",
      reflection: command.reflection,
      completedAt: now,
    };
  throw new Error("이미 처리된 활동이에요. 현재 상태를 확인해 주세요.");
}
