"use client";
import { useEffect, useState } from "react";
import { liveQuery, type Subscription } from "dexie";
import {
  db,
  initialize,
  advanceDay,
  createPlan,
  dispatch,
  saveRules,
  saveTemplate,
  markRestDay,
} from "@/data/local/db";
import {
  elapsed,
  type Task,
  type Reflection,
  type Command,
} from "@/domain/task";
import {
  planningDeck,
  DEFAULT_RULES,
  isLocked,
  operatingDate,
  slotsFor,
  isWeekend,
  type Plan,
  type Rules,
  type Template,
} from "@/domain/plan";
import { Dragon } from "./dragon";
const labels = { EASY: "쉬웠어요", NORMAL: "보통이에요", HARD: "어려웠어요" };
const states = {
  READY: "준비됐어요",
  IN_PROGRESS: "활동 중이에요",
  PAUSED: "잠깐 쉬고 있어요",
  REFLECTING: "돌아보고 있어요",
  DONE: "완료했어요",
  EXPIRED: "종료된 활동이에요",
};
const roleLabels = {
  ANCHOR: "매일 활동",
  ROTATION: "바꿔 하는 활동",
  FREE: "자유 / 쉼표",
};
interface Snapshot {
  tasks: Task[];
  plans: Plan[];
  templates: Template[];
  rules: Rules;
  dragonName: string;
}
export function WeekendRoutine({ parent = false }: { parent?: boolean }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const [slot, setSlot] = useState(0);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    let disposed = false;
    const refresh = () => {
      const time = Date.now();
      setNow(time);
      void advanceDay(db, time).catch(() =>
        setError("기록을 정리하지 못했어요. 저장 공간을 확인해 주세요."),
      );
    };
    let subscription: Subscription | undefined;
    void initialize()
      .then(() => {
        if (disposed) return;
        subscription = liveQuery(async () => ({
          tasks: await db.tasks.toArray(),
          plans: await db.plans.toArray(),
          templates: await db.templates.toArray(),
          rules: (await db.rules.get("local")) ?? DEFAULT_RULES,
          dragonName:
            (await db.profiles.get("demo-child"))?.dragonName ?? "나의 용",
        })).subscribe({
          next: (value) => {
            if (!disposed) setData(value);
          },
          error: () => setError("저장소를 열지 못했어요. 다시 열어 주세요."),
        });
        refresh();
      })
      .catch(() =>
        setError("저장소를 열지 못했어요. 브라우저 저장 공간을 확인해 주세요."),
      );
    const timer = setInterval(refresh, 1000);
    return () => {
      disposed = true;
      subscription?.unsubscribe();
      clearInterval(timer);
    };
  }, []);
  async function act(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "저장하지 못했어요. 다시 시도해 주세요.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!data || !now)
    return (
      <section className="parent-panel">
        <h1>오늘의 기록을 불러와요.</h1>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </section>
    );
  const date = operatingDate(now);
  const plan = data.plans.find((p) => p.date === date && !p.closed);
  const tasks = data.tasks
    .filter((t) => t.planId === plan?.id)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0));
  const active = tasks.find((t) =>
    ["IN_PROGRESS", "PAUSED", "REFLECTING"].includes(t.status),
  );
  const task =
    active ?? tasks.find((t) => t.id === focus && t.status === "READY");
  const total = data.plans.filter((p) => p.success && !p.restDay).length;
  if (parent)
    return (
      <Parent
        data={data}
        plan={plan}
        tasks={tasks}
        total={total}
        busy={busy}
        error={error}
        act={act}
      />
    );
  const rules = data.rules;
  const slots = slotsFor(date, rules);
  const available = planningDeck(data.templates, date, rules, data.plans);
  const allDone = tasks.length > 0 && tasks.every((t) => t.status === "DONE");
  const command = (value: Command) =>
    task && void act(() => dispatch(task.id, value));
  const duration = task ? elapsed(task, now) : 0;
  const remaining = task ? Math.max(0, task.minimumDurationMs - duration) : 0;
  const seconds = Math.ceil(remaining / 1000);
  const ambient = task?.status === "IN_PROGRESS" || task?.status === "PAUSED";
  return (
    <>
      <section
        className={`workspace ${ambient ? "ambient" : ""}`}
        aria-busy={busy}
      >
        <div className="activity-area">
          {plan?.legacy && (
            <p className="notice">
              이전 버전에서 정한 오늘의 활동은 그대로 유지해요. 새 정거장 계획은
              다음 날부터 시작해요.
            </p>
          )}
          {!plan ? (
            <>
              <span className="eyebrow">
                {date} ·{" "}
                {isWeekend(date) ? "주말의 작은 계획" : "오늘의 세 정거장"}
              </span>
              <h1>
                오늘의 하루를
                <br />
                골라 볼까?
              </h1>
              <p className="muted">
                {isWeekend(date)
                  ? "주말에는 원하는 활동을 자유롭게 골라 줘."
                  : "매일 활동, 바꿔 하는 활동, 자유 활동을 하나씩 골라 줘."}
              </p>
              <div className="slot-picker">
                {slots.map((label, i) => (
                  <button
                    key={label}
                    className={slot === i ? "current" : ""}
                    onClick={() => setSlot(i)}
                    aria-pressed={slot === i}
                  >
                    <small>
                      {i + 1} · {label}
                    </small>
                    <strong>
                      {available.find((t) => t.id === selection[i])?.title ??
                        "활동 고르기"}
                    </strong>
                  </button>
                ))}
              </div>
              {rules.requireAnchor &&
                !isWeekend(date) &&
                !available.some((t) => t.role === "ANCHOR") && (
                  <p className="notice">
                    오늘은 매일 활동 카드가 없어 자유롭게 골라도 괜찮아.
                  </p>
                )}
              <div className="deck">
                {available.map((card) => {
                  const locked = isLocked(
                    card,
                    date,
                    data.plans,
                    rules.consecutiveLimit,
                  );
                  const used =
                    selection.includes(card.id) && selection[slot] !== card.id;
                  return (
                    <button
                      key={card.id}
                      className={`activity-card ${selection[slot] === card.id ? "selected" : ""}`}
                      disabled={locked || used}
                      aria-pressed={selection[slot] === card.id}
                      onClick={() => {
                        setSelection((previous) => {
                          const next = [...previous];
                          next[slot] = card.id;
                          return next;
                        });
                        setSlot(Math.min(slot + 1, slots.length - 1));
                      }}
                    >
                      <span className="card-icon">{card.icon}</span>
                      <strong>{card.title}</strong>
                      <span>
                        {roleLabels[card.role]} ·{" "}
                        {card.rest ? "잠깐 쉬기" : `${card.minutes}분`}
                      </span>
                      {locked && <span>오늘은 쉬는 카드예요</span>}
                      {used && <span>다른 정거장에서 골랐어요</span>}
                    </button>
                  );
                })}
              </div>
              <button
                className="primary"
                disabled={busy || slots.some((_, i) => !selection[i])}
                onClick={() =>
                  void act(() => createPlan(selection.slice(0, slots.length)))
                }
              >
                이 계획으로 할래 <span>→</span>
              </button>
              {rules.allowRest && (
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() => void act(() => createPlan([], true))}
                >
                  오늘은 쉬는 날로 할래
                </button>
              )}
            </>
          ) : plan.restDay ? (
            <>
              <span className="eyebrow">오늘은 쉬는 날</span>
              <h1>
                잠시 쉬어 가도
                <br />
                괜찮아.
              </h1>
              <p className="muted">지금까지의 발걸음은 그대로 남아 있어.</p>
            </>
          ) : task ? (
            <>
              <span className="eyebrow">
                {task.chunk ?? "오늘의 활동"} · {task.title}
              </span>
              {task.status === "READY" ? (
                <>
                  <h1>
                    {task.title}
                    <br />
                    시작해 볼까?
                  </h1>
                  <p className="muted">
                    {task.rest
                      ? "편하게 쉰 뒤 마음을 알려 줘."
                      : `${task.minimumDurationMs / 60000}분 동안 천천히 해 봐.`}
                  </p>
                  <div className="chosen-icon">{task.icon}</div>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => command({ type: "START" })}
                  >
                    시작할래 →
                  </button>
                  <button
                    className="text-button"
                    onClick={() => setFocus(null)}
                  >
                    오늘의 정거장으로
                  </button>
                </>
              ) : task.status === "REFLECTING" ? (
                <>
                  <h1>
                    오늘 이 활동은
                    <br />
                    어땠어?
                  </h1>
                  <p className="muted">어떤 마음이든 괜찮아.</p>
                  <div className="reflections">
                    {(["EASY", "NORMAL", "HARD"] as Reflection[]).map(
                      (value, i) => (
                        <button
                          key={value}
                          disabled={busy}
                          onClick={() => {
                            setFocus(null);
                            command({ type: "REFLECT", reflection: value });
                          }}
                        >
                          <span>{["🙂", "😌", "🧐"][i]}</span>
                          {labels[value]}
                        </button>
                      ),
                    )}
                  </div>
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => command({ type: "BACK" })}
                  >
                    활동으로 돌아가기
                  </button>
                </>
              ) : (
                <>
                  <h1>
                    {task.status === "PAUSED"
                      ? "잠깐 쉬어 가자."
                      : "천천히, 내 속도로."}
                  </h1>
                  <p className="muted">
                    {task.status === "PAUSED"
                      ? "10분이 지나면 시간이 다시 흘러가."
                      : "화면은 잠깐 내려놓아도 괜찮아."}
                  </p>
                  <div
                    className="timer"
                    style={
                      {
                        "--progress": `${task.minimumDurationMs ? Math.min(100, (duration / task.minimumDurationMs) * 100) : 100}%`,
                      } as React.CSSProperties
                    }
                  >
                    <div>
                      <strong aria-label="남은 활동 시간">{`${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`}</strong>
                      <span>
                        {task.status === "PAUSED"
                          ? `${Math.ceil(Math.max(0, (task.pauseUntil ?? now) - now) / 60000)}분 뒤 다시 시작`
                          : "완료까지 남은 시간"}
                      </span>
                    </div>
                  </div>
                  {task.status === "PAUSED" ? (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => command({ type: "RESUME" })}
                    >
                      다시 시작할래
                    </button>
                  ) : (
                    <>
                      <button
                        className="primary"
                        disabled={busy || remaining > 0}
                        onClick={() => command({ type: "FINISH" })}
                      >
                        활동 다 했어 ✓
                      </button>
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() => command({ type: "PAUSE" })}
                      >
                        잠깐 멈춤 · 화장실 / 밥 먹고 올래
                      </button>
                    </>
                  )}
                  {(plan.rules?.allowBailout ?? true) && (
                    <button
                      className="text-button bailout"
                      disabled={busy || plan.bailoutUsed}
                      onClick={() => {
                        setFocus(null);
                        command({ type: "BAILOUT" });
                      }}
                    >
                      다른 일 먼저 할래{" "}
                      {plan.bailoutUsed ? "· 오늘은 사용했어" : "· 하루 한 번"}
                    </button>
                  )}
                </>
              )}
            </>
          ) : (
            <>
              <span className="eyebrow">{date} · 오늘의 정거장</span>
              <h1>
                {allDone ? "오늘의 계획을 마쳤어." : "하나씩, 내 속도로."}
              </h1>
              <p className="muted">
                {allDone
                  ? "오늘도 수고했어. 이제 편히 쉬어."
                  : "하고 싶은 정거장을 눌러 시작해 봐."}
              </p>
              <div className="today-slots">
                {tasks.map((t) => (
                  <button
                    data-duration={t.minimumDurationMs / 60000}
                    className={`task-row ${t.status === "DONE" ? "finished" : ""}`}
                    key={t.id}
                    disabled={t.status !== "READY"}
                    onClick={() => setFocus(t.id)}
                  >
                    <span className="task-symbol">
                      {t.status === "DONE" ? "✓" : t.icon}
                    </span>
                    <span>
                      <small>{t.chunk ?? "이전 버전 활동"}</small>
                      <strong>{t.title}</strong>
                      <small>
                        {t.reflection ? labels[t.reflection] : states[t.status]}
                      </small>
                    </span>
                    <span>{t.status === "READY" ? "→" : ""}</span>
                  </button>
                ))}
              </div>
              {allDone && (
                <p className="saved">이 기기에 오늘의 기록을 저장했어요.</p>
              )}
              <p className="notice">스스로 해낸 날 · {total}일</p>
            </>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </div>
        <aside className="companion">
          <div className="companion-note">
            {ambient ? "용도 조용히 기다릴게." : "작은 시작이면 충분해."}
          </div>
          <Dragon
            name={data.dragonName}
            sleeping={ambient || allDone || plan?.restDay}
          />
          <span className="cat-name">{data.dragonName} · 함께 자라는 친구</span>
        </aside>
      </section>
      <footer className="bottom-note">
        <span>작은 활동 하나, 나만의 속도로.</span>
        <span>기록은 이 기기에 보관돼요</span>
      </footer>
    </>
  );
}
function Parent({
  data,
  plan,
  tasks,
  total,
  busy,
  error,
  act,
}: {
  data: Snapshot;
  plan: Plan | undefined;
  tasks: Task[];
  total: number;
  busy: boolean;
  error: string;
  act: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const [editing, setEditing] = useState<Template | null>(null);
  const [message, setMessage] = useState("");
  const rules = data.rules;
  const updateRules = (patch: Partial<Rules>) =>
    void act(() => saveRules({ ...rules, ...patch, preset: "사용자 설정" }));
  return (
    <section className="parent-panel settings">
      <span className="eyebrow">보호자 공간 · 이 기기의 기록</span>
      <h1>오늘의 작은 발걸음</h1>
      <p className="muted">
        스스로 해낸 날 {total}일 ·{" "}
        {plan?.restDay
          ? "오늘은 휴식일"
          : plan
            ? "오늘의 계획을 정했어요"
            : "아직 계획을 정하지 않았어요"}
      </p>
      {tasks.map((t) => (
        <div className="record" key={t.id}>
          <span
            className={`dot ${t.status === "DONE" ? "done" : ["IN_PROGRESS", "PAUSED", "REFLECTING"].includes(t.status) ? "working" : ""}`}
          />
          <div>
            <small>{t.chunk ?? "이전 버전 활동"}</small>
            <h2>{t.title}</h2>
            <p>
              {states[t.status]}
              {t.reflection ? ` · ${labels[t.reflection]}` : ""}
              {t.completedAt
                ? ` · ${new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Seoul" }).format(t.completedAt)}`
                : ""}
            </p>
          </div>
        </div>
      ))}
      {plan && !plan.restDay && !plan.closed && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                "오늘을 휴식일로 바꿀까요? 완료 기록은 보존하고 성공일에는 더하지 않아요.",
              )
            )
              void act(() => markRestDay(plan.id));
          }}
        >
          오늘을 휴식일로 바꾸기
        </button>
      )}
      <section className="settings-section">
        <h2>우리 집 운영 규칙</h2>
        <p className="notice">
          변경한 규칙과 카드는 다음에 확정하는 계획부터 적용돼요.
        </p>
        <label>
          운영 모드
          <select
            value={rules.preset}
            disabled={busy}
            onChange={(e) => {
              const preset = e.target.value;
              void act(() =>
                saveRules({
                  ...rules,
                  preset,
                  requireAnchor: preset !== "방학 자율",
                  consecutiveLimit: preset === "밸런스" ? 3 : 0,
                  weekendSlots: preset === "밸런스" ? 2 : 1,
                  allowBailout: true,
                  allowRest: true,
                }),
              );
            }}
          >
            <option>초보</option>
            <option>밸런스</option>
            <option>방학 자율</option>
            <option disabled>사용자 설정</option>
          </select>
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={rules.requireAnchor}
            disabled={busy}
            onChange={(e) => updateRules({ requireAnchor: e.target.checked })}
          />
          평일에 매일 활동 1개 포함
        </label>
        <label>
          주말 정거장
          <select
            value={rules.weekendSlots}
            disabled={busy}
            onChange={(e) =>
              updateRules({ weekendSlots: Number(e.target.value) as 1 | 2 })
            }
          >
            <option value={1}>1개</option>
            <option value={2}>2개</option>
          </select>
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={rules.consecutiveLimit === 3}
            disabled={busy}
            onChange={(e) =>
              updateRules({ consecutiveLimit: e.target.checked ? 3 : 0 })
            }
          />
          같은 로테이션 카드 3일 선택 후 하루 쉬기
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={rules.allowBailout}
            disabled={busy}
            onChange={(e) => updateRules({ allowBailout: e.target.checked })}
          />
          다른 일 먼저 하기 · 하루 1회
        </label>
        <label className="check-label">
          <input
            type="checkbox"
            checked={rules.allowRest}
            disabled={busy}
            onChange={(e) => updateRules({ allowRest: e.target.checked })}
          />
          아이가 계획 전에 휴식일 선택
        </label>
      </section>
      <section className="settings-section">
        <h2>우리 집 활동 카드</h2>
        <div className="template-list">
          {data.templates.map((t) => (
            <div key={t.id}>
              <span>
                {t.icon} {t.title}
                <small>
                  {roleLabels[t.role]} · {t.category} · {t.minutes}분
                  {!t.active ? " · 숨김" : ""}
                </small>
              </span>
              <button
                className="secondary"
                disabled={busy || t.rest}
                onClick={() => {
                  setEditing(t);
                  setMessage("");
                }}
              >
                수정
              </button>
              <button
                className="secondary"
                disabled={busy || t.rest}
                onClick={() =>
                  void act(() => saveTemplate({ ...t, active: !t.active }))
                }
              >
                {t.active ? "숨기기" : "보이기"}
              </button>
            </div>
          ))}
        </div>
        <button
          className="secondary"
          onClick={() => {
            setEditing({
              id: crypto.randomUUID(),
              title: "",
              icon: "⭐",
              category: "생활",
              role: "FREE",
              dayType: "EVERYDAY",
              minutes: 15,
              active: true,
            });
            setMessage("");
          }}
        >
          활동 카드 추가
        </button>
        {editing && (
          <form
            className="template-form"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                await saveTemplate(editing);
                setEditing(null);
                setMessage(
                  "카드를 저장했어요. 다음 계획부터 사용할 수 있어요.",
                );
              });
            }}
          >
            <h3>활동 카드 편집</h3>
            <label>
              이름
              <input
                required
                maxLength={100}
                value={editing.title}
                onChange={(e) =>
                  setEditing({ ...editing, title: e.target.value })
                }
              />
            </label>
            <label>
              그림
              <select
                value={editing.icon}
                onChange={(e) =>
                  setEditing({ ...editing, icon: e.target.value })
                }
              >
                {["⭐", "📖", "✏️", "🎨", "🪴", "🌿", "🧩"].map((icon) => (
                  <option key={icon}>{icon}</option>
                ))}
              </select>
            </label>
            <label>
              분류
              <select
                value={editing.category}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    category: e.target.value as Template["category"],
                  })
                }
              >
                {["학습", "생활", "놀이"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              카드 역할
              <select
                value={editing.role}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    role: e.target.value as Template["role"],
                  })
                }
              >
                {Object.entries(roleLabels).map(([v, label]) => (
                  <option value={v} key={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              사용하는 날
              <select
                value={editing.dayType}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    dayType: e.target.value as Template["dayType"],
                  })
                }
              >
                <option value="EVERYDAY">매일</option>
                <option value="WEEKDAY_ONLY">평일만</option>
                <option value="WEEKEND_ONLY">주말만</option>
              </select>
            </label>
            <label>
              활동 시간
              <select
                value={editing.minutes}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    minutes: Number(e.target.value) as Template["minutes"],
                  })
                }
              >
                {[15, 25, 40].map((v) => (
                  <option key={v} value={v}>
                    {v}분
                  </option>
                ))}
              </select>
            </label>
            <button className="primary" disabled={busy}>
              카드 저장
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => setEditing(null)}
            >
              취소
            </button>
          </form>
        )}
        {message && (
          <p role="status" className="saved">
            {message}
          </p>
        )}
      </section>
      <section className="settings-section">
        <h2>지나온 기록</h2>
        {data.plans
          .slice()
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((p) => (
            <details key={p.id}>
              <summary>
                {p.date} ·{" "}
                {p.restDay
                  ? "쉬는 날"
                  : p.success
                    ? "스스로 해낸 날"
                    : p.closed
                      ? "하루 기록"
                      : "진행 중"}
                {p.legacy ? " · 이전 버전" : ""}
              </summary>
              {data.tasks
                .filter((t) => t.planId === p.id)
                .map((t) => (
                  <p key={t.id}>
                    {t.icon} {t.title} · {states[t.status]}
                    {t.reflection ? ` · ${labels[t.reflection]}` : ""}
                  </p>
                ))}
            </details>
          ))}
      </section>
      <aside className="notice">
        로그인이나 설정 잠금이 없는 로컬 버전이에요. 다른 기기와 공유되지
        않아요.
      </aside>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <a className="primary link-button" href="/tablet">
        아이 화면으로
      </a>
    </section>
  );
}
