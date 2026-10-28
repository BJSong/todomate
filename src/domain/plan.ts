export type Role = "ANCHOR" | "ROTATION" | "FREE";
export type DayType = "EVERYDAY" | "WEEKDAY_ONLY" | "WEEKEND_ONLY";
export interface Template {
  id: string;
  title: string;
  icon: string;
  category: "학습" | "생활" | "놀이";
  role: Role;
  dayType: DayType;
  minutes: 15 | 25 | 40;
  active: boolean;
  rest?: boolean;
}
export interface Rules {
  id: string;
  version: number;
  preset: string;
  requireAnchor: boolean;
  consecutiveLimit: number;
  weekendSlots: 1 | 2;
  allowBailout: boolean;
  allowRest: boolean;
}
export interface Plan {
  id: string;
  childId: string;
  date: string;
  weekend?: boolean;
  templateIds?: string[];
  rules?: Rules;
  closed?: boolean;
  restDay?: boolean;
  bailoutUsed?: boolean;
  success?: boolean;
  legacy?: boolean;
  mode?: "TIMETABLE" | "WEEKEND_FREE" | "LEGACY_FREE";
  sourceVersionId?: string;
  blocks?: { id: string; label: string; start: number; end: number }[];
}
export const DEFAULT_RULES: Rules = {
  id: "local",
  version: 1,
  preset: "밸런스",
  requireAnchor: true,
  consecutiveLimit: 3,
  weekendSlots: 2,
  allowBailout: true,
  allowRest: true,
};
export const DEFAULT_TEMPLATES: Template[] = [
  {
    id: "reading",
    title: "책 읽기",
    icon: "📖",
    category: "학습",
    role: "ANCHOR",
    dayType: "EVERYDAY",
    minutes: 15,
    active: true,
  },
  {
    id: "math",
    title: "수학 문제 풀기",
    icon: "✏️",
    category: "학습",
    role: "ANCHOR",
    dayType: "WEEKDAY_ONLY",
    minutes: 15,
    active: true,
  },
  {
    id: "drawing",
    title: "그림 그리기",
    icon: "🎨",
    category: "놀이",
    role: "ROTATION",
    dayType: "EVERYDAY",
    minutes: 15,
    active: true,
  },
  {
    id: "tidy",
    title: "책상 정리",
    icon: "🪴",
    category: "생활",
    role: "ROTATION",
    dayType: "EVERYDAY",
    minutes: 15,
    active: true,
  },
  {
    id: "walk",
    title: "가족과 산책",
    icon: "🌿",
    category: "놀이",
    role: "FREE",
    dayType: "EVERYDAY",
    minutes: 15,
    active: true,
  },
  {
    id: "weekend",
    title: "블록 놀이",
    icon: "🧩",
    category: "놀이",
    role: "ROTATION",
    dayType: "WEEKEND_ONLY",
    minutes: 15,
    active: true,
  },
  {
    id: "rest",
    title: "잠깐 쉬기",
    icon: "☁️",
    category: "생활",
    role: "FREE",
    dayType: "EVERYDAY",
    minutes: 15,
    active: true,
    rest: true,
  },
];
export function operatingDate(now: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now - 6 * 3600000);
  const get = (key: string) => parts.find((p) => p.type === key)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function weekday(date: string) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}
export function isWeekend(date: string) {
  return [0, 6].includes(weekday(date));
}
export function previousDate(date: string) {
  return new Date(Date.parse(`${date}T12:00:00Z`) - 86400000)
    .toISOString()
    .slice(0, 10);
}
export function weekStart(date: string) {
  let value = date;
  while (weekday(value) !== 1) value = previousDate(value);
  return value;
}
export function slotsFor(date: string, rules: Rules) {
  return isWeekend(date)
    ? rules.weekendSlots === 1
      ? ["오늘의 루틴"]
      : ["오전 맑음 루틴", "저녁 마무리"]
    : ["방과 후", "저녁 전", "잠들기 전"];
}
export function eligible(template: Template, date: string) {
  return (
    template.active &&
    (template.dayType === "EVERYDAY" ||
      (isWeekend(date)
        ? template.dayType === "WEEKEND_ONLY"
        : template.dayType === "WEEKDAY_ONLY"))
  );
}
export function isLocked(
  template: Template,
  date: string,
  plans: Plan[],
  limit: number,
) {
  if (template.role !== "ROTATION" || isWeekend(date) || limit <= 0)
    return false;
  let day = previousDate(date);
  let count = 0;
  const start = weekStart(date);
  while (day >= start && count < limit) {
    const plan = plans.find((p) => p.date === day && !p.restDay);
    if (!plan?.templateIds?.includes(template.id)) break;
    count++;
    day = previousDate(day);
  }
  return count >= limit;
}
export function validateSelection(
  ids: string[],
  templates: Template[],
  date: string,
  rules: Rules,
  history: Plan[],
) {
  const available = templates.filter(
    (t) =>
      eligible(t, date) && !isLocked(t, date, history, rules.consecutiveLimit),
  );
  if (
    ids.length !== slotsFor(date, rules).length ||
    new Set(ids).size !== ids.length
  )
    throw new Error("각 정거장에 서로 다른 활동을 골라 주세요.");
  const chosen = ids.map((id) => available.find((t) => t.id === id));
  if (chosen.some((t) => !t))
    throw new Error("고를 수 없는 카드가 있어요. 다시 골라 주세요.");
  if (!isWeekend(date)) {
    const count = (role: Role) => chosen.filter((t) => t?.role === role).length;
    if (
      rules.requireAnchor &&
      available.some((t) => t.role === "ANCHOR") &&
      count("ANCHOR") !== 1
    )
      throw new Error("매일 활동을 하나 골라 주세요.");
    if (available.some((t) => t.role === "ROTATION") && count("ROTATION") !== 1)
      throw new Error("바꿔 하는 활동을 하나 골라 주세요.");
    if (count("FREE") < 1)
      throw new Error("자유 활동이나 쉬는 카드를 하나 골라 주세요.");
  }
  return chosen as Template[];
}

/** Keep planning possible when a parent's deck is temporarily too small. */
export function planningDeck(
  templates: Template[],
  date: string,
  rules: Rules,
  history: Plan[],
): Template[] {
  const cards = templates.filter((t) => eligible(t, date));
  const usable = cards.filter(
    (t) => !isLocked(t, date, history, rules.consecutiveLimit),
  );
  const count = usable.length;
  const anchor = usable.some((t) => t.role === "ANCHOR");
  const rotation = usable.some((t) => t.role === "ROTATION");
  const requiredFree = isWeekend(date)
    ? 0
    : Math.max(1, 3 - (anchor ? 1 : 0) - (rotation ? 1 : 0));
  const free = usable.filter((t) => t.role === "FREE").length;
  const additions = Math.max(
    slotsFor(date, rules).length - count,
    requiredFree - free,
    0,
  );
  for (let i = 0; i < additions; i++)
    cards.push({
      id: `fallback-rest-${i}`,
      title: ["조용히 쉬기", "기지개 켜기", "창밖 바라보기"][i],
      icon: "☁️",
      category: "생활",
      role: "FREE",
      dayType: "EVERYDAY",
      minutes: 15,
      active: true,
      rest: true,
    });
  return cards;
}
