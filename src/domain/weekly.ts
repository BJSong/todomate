import { operatingDate, weekStart } from "./plan";

export const COLORS = [
  { name: "살구", value: "#F7BEA9" },
  { name: "하늘", value: "#B9D8F5" },
  { name: "라벤더", value: "#D7CBEA" },
  { name: "민트", value: "#BCE3D9" },
  { name: "노랑", value: "#FBE094" },
  { name: "분홍", value: "#F0C7D8" },
] as const;

export interface WeeklyActivity {
  id: string;
  name: string;
  minutes: number;
  count: number;
  color: string;
  subjectId?: string | null;
  archived: boolean;
  createdAt: number;
  order: number;
}
export interface WeeklySubject {
  id: string;
  name: string;
  color: string;
  archived: boolean;
}
export interface WeeklyGoal {
  activityId: string;
  week: string;
  count: number;
}
export type BlockState = "PLANNED" | "RUNNING" | "PAUSED" | "DONE" | "MISSED";
export interface WeeklyBlock {
  id: string;
  activityId: string | null;
  week: string;
  date: string;
  order: number;
  name: string;
  minutes: number;
  color: string;
  subjectId?: string | null;
  state: BlockState;
  activeMs: number;
  runningSince: number | null;
  startedAt: number | null;
  completedAt: number | null;
  revision: number;
  undoInvalidated?: boolean;
}
export type ActivityInput = Pick<
  WeeklyActivity,
  "name" | "minutes" | "count" | "color" | "subjectId"
>;
export type BlockInput = Pick<WeeklyBlock, "name" | "minutes" | "subjectId"> & {
  date: string;
  completed: boolean;
  actualMs?: number;
};

export function subjectColor(
  item: { subjectId?: string | null; color: string },
  subjects: WeeklySubject[],
) {
  return (
    subjects.find((subject) => subject.id === item.subjectId)?.color ??
    item.color
  );
}

export function subjectStatistics(
  blocks: WeeklyBlock[],
  subjects: WeeklySubject[],
) {
  const rows = new Map<
    string | null,
    {
      id: string | null;
      name: string;
      color: string;
      target: number;
      actualMs: number;
      completed: number;
    }
  >();
  for (const block of blocks) {
    const subject = subjects.find((item) => item.id === block.subjectId);
    const id = subject?.id ?? null;
    const row = rows.get(id) ?? {
      id,
      name: subject?.name ?? "미분류",
      color: subject?.color ?? "#dce2db",
      target: 0,
      actualMs: 0,
      completed: 0,
    };
    row.target += block.minutes;
    if (block.state === "DONE") {
      row.actualMs += block.activeMs;
      row.completed++;
    }
    rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, "ko"));
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function currentWeek(now: number) {
  return weekStart(operatingDate(now));
}
export function weekDays(week: string) {
  return Array.from({ length: 7 }, (_, index) => addDays(week, index));
}
export function dayEnd(date: string) {
  // Preserve the existing Seoul 06:00 operating-day boundary.
  return Date.parse(`${addDays(date, 1)}T06:00:00+09:00`);
}
export function activeTime(block: WeeklyBlock, now: number) {
  return (
    block.activeMs +
    (block.runningSince === null
      ? 0
      : Math.max(0, Math.min(now, dayEnd(block.date)) - block.runningSince))
  );
}
export function clock(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
export function blockHeight(minutes: number) {
  return Math.max(52, Math.round(40 + (minutes * 16) / 15));
}
export function supplyBlockHeight() {
  return 84;
}
export function remaining(
  activity: WeeklyActivity,
  blocks: WeeklyBlock[],
  week: string,
) {
  return (
    activity.count -
    blocks.filter((b) => b.activityId === activity.id && b.week === week).length
  );
}
export function progress(blocks: WeeklyBlock[], date: string) {
  const today = blocks.filter((b) => b.date === date);
  const total = today.reduce((sum, b) => sum + b.minutes, 0);
  const completed = today
    .filter((b) => b.state === "DONE")
    .reduce((sum, b) => sum + b.minutes, 0);
  return {
    total,
    completed,
    percent: total ? Math.round((completed / total) * 100) : 0,
  };
}
export function validateBlockDetails(
  value: Pick<WeeklyBlock, "name" | "minutes">,
) {
  if (!value.name.trim() || value.name.trim().length > 60)
    throw new Error("할 일 이름을 1~60자로 입력해 주세요.");
  if (
    !Number.isSafeInteger(value.minutes) ||
    value.minutes < 1 ||
    value.minutes > 1440
  )
    throw new Error("수행시간을 1~1440분 사이의 정수로 입력해 주세요.");
}
export function validateActivity(value: ActivityInput) {
  validateBlockDetails(value);
  if (
    !Number.isSafeInteger(value.count) ||
    value.count < 1 ||
    value.count > 999
  )
    throw new Error("주간 횟수를 1~999회 사이의 정수로 입력해 주세요.");
  if (!COLORS.some((color) => color.value === value.color))
    throw new Error("팔레트에서 색상을 골라 주세요.");
}
