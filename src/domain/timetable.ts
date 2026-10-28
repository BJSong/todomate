import { operatingDate, previousDate } from "./plan";
export interface TimetableItem {
  id: string;
  title: string;
  minutes: 15 | 25 | 40;
  required: boolean;
  templateId?: string;
}
export interface TimetableBlock {
  id: string;
  label: string;
  start: number;
  end: number;
  items: TimetableItem[];
}
export type Week = Record<string, TimetableBlock[]>;
export interface TimetableDraft {
  id: string;
  days: Week;
  revision: number;
}
export interface TimetableVersion {
  id: string;
  childId: string;
  revision: number;
  days: Week;
  effectiveFrom: string;
  publishedAt: number;
}
export const EMPTY_WEEK: Week = { "1": [], "2": [], "3": [], "4": [], "5": [] };
export function tomorrow(date: string) {
  return new Date(Date.parse(`${date}T12:00:00Z`) + 86400000)
    .toISOString()
    .slice(0, 10);
}
export function formatMinute(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}
export function parseMinute(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}
export function validateWeek(days: Week) {
  const ids = new Set<string>();
  for (const day of ["1", "2", "3", "4", "5"]) {
    const blocks = days[day];
    if (!Array.isArray(blocks)) throw new Error("요일 구성을 확인해 주세요.");
    let end = 360;
    for (const block of [...blocks].sort((a, b) => a.start - b.start)) {
      if (!block.id || ids.has(block.id))
        throw new Error("시간 구간이 중복됐어요.");
      ids.add(block.id);
      if (
        !block.label.trim() ||
        block.label.length > 60 ||
        !Number.isInteger(block.start) ||
        !Number.isInteger(block.end) ||
        block.start < 360 ||
        block.end > 1440 ||
        block.start >= block.end
      )
        throw new Error("구간 이름과 시간(06:00~24:00)을 확인해 주세요.");
      if (block.start < end) throw new Error("같은 요일의 시간 구간이 겹쳐요.");
      end = block.end;
      if (!block.items.length)
        throw new Error("각 시간 구간에 할 일을 하나 이상 넣어 주세요.");
      for (const item of block.items) {
        if (!item.id || ids.has(item.id))
          throw new Error("할 일 항목이 중복됐어요.");
        ids.add(item.id);
        if (
          !item.title.trim() ||
          item.title.length > 100 ||
          ![15, 25, 40].includes(item.minutes) ||
          typeof item.required !== "boolean"
        )
          throw new Error("할 일 이름과 수행시간을 확인해 주세요.");
      }
    }
  }
}
export function versionFor(versions: TimetableVersion[], date: string) {
  return versions
    .filter((v) => v.effectiveFrom <= date)
    .sort(
      (a, b) =>
        b.effectiveFrom.localeCompare(a.effectiveFrom) ||
        b.revision - a.revision,
    )[0];
}
export function copyDay(days: Week, from: string, to: string): Week {
  if (from === to) throw new Error("다른 요일을 골라 주세요.");
  return {
    ...days,
    [to]: (days[from] ?? []).map((block) => ({
      ...block,
      id: crypto.randomUUID(),
      items: block.items.map((item) => ({ ...item, id: crypto.randomUUID() })),
    })),
  };
}
export function displayDay(date: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date(`${date}T12:00:00Z`));
}
export function currentMinute(now: number) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  return (
    Number(parts.find((p) => p.type === "hour")!.value) * 60 +
    Number(parts.find((p) => p.type === "minute")!.value)
  );
}
export function currentDate(now: number) {
  return operatingDate(now);
}
// Keep daily cutovers explicit; no scheduling service is needed.
export { previousDate };
