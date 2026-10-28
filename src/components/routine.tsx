"use client";
import { useEffect, useState } from "react";
import { liveQuery, type Subscription } from "dexie";
import { db, initialize, dispatch, markRestDay } from "@/data/local/db";
import { ensureDailyTimetable, saveDragonName } from "@/data/local/timetable";
import { operatingDate, isWeekend, type Plan } from "@/domain/plan";
import {
  elapsed,
  type Task,
  type Command,
  type Reflection,
} from "@/domain/task";
import {
  currentMinute,
  displayDay,
  formatMinute,
  type TimetableDraft,
  type TimetableVersion,
} from "@/domain/timetable";
import { Dragon } from "./dragon";
import { TimetableEditor } from "./timetable-editor";
import { WeekendRoutine } from "./weekend-routine";
const reflections = {
  EASY: "쉬웠어요",
  NORMAL: "보통이에요",
  HARD: "어려웠어요",
};
const states = {
  READY: "대기",
  IN_PROGRESS: "활동 중",
  PAUSED: "잠깐 쉬는 중",
  REFLECTING: "완료 확인 대기",
  DONE: "완료",
  EXPIRED: "종료",
};
export interface Snapshot {
  tasks: Task[];
  plans: Plan[];
  draft: TimetableDraft | undefined;
  versions: TimetableVersion[];
  dragonName: string;
}
export type Action = (work: () => Promise<unknown>) => Promise<boolean>;
export function Routine({ parent = false }: { parent?: boolean }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  useEffect(() => {
    let disposed = false;
    let subscription: Subscription | undefined;
    let running = false;
    const tick = async () => {
      setNow(Date.now());
      if (running) return;
      running = true;
      try {
        await ensureDailyTimetable();
      } catch {
        if (!disposed)
          setError("기록을 준비하지 못했어요. 저장 공간을 확인해 주세요.");
      } finally {
        running = false;
      }
    };
    void initialize()
      .then(() => {
        if (disposed) return;
        subscription = liveQuery(async () => ({
          tasks: await db.tasks.toArray(),
          plans: await db.plans.toArray(),
          draft: await db.timetableDrafts.get("local"),
          versions: await db.timetableVersions.toArray(),
          dragonName: (await db.profiles.get("demo-child"))?.dragonName ?? "",
        })).subscribe({
          next: (value) => {
            if (!disposed) setData(value);
          },
          error: () => setError("저장소를 열지 못했어요. 다시 열어 주세요."),
        });
        void tick();
      })
      .catch(() =>
        setError("저장소를 열지 못했어요. 브라우저 저장 공간을 확인해 주세요."),
      );
    const timer = setInterval(() => void tick(), 1000);
    return () => {
      disposed = true;
      subscription?.unsubscribe();
      clearInterval(timer);
    };
  }, []);
  async function act(work: () => Promise<unknown>) {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "저장하지 못했어요. 다시 시도해 주세요.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (!data || !now)
    return (
      <section className="journal-loading">
        <h1>오늘의 기록을 불러와요.</h1>
        {error && (
          <p className="error" role="alert">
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
  const selected = tasks.find((t) => t.id === focus);
  const task =
    selected &&
    ["IN_PROGRESS", "PAUSED", "REFLECTING"].includes(selected.status)
      ? selected
      : undefined;
  if (parent)
    return (
      <Parent
        data={data}
        date={date}
        plan={plan}
        tasks={tasks}
        busy={busy}
        error={error}
        act={act}
      />
    );
  if (isWeekend(date)) return <WeekendRoutine />;
  const send = async (command: Command) => {
    if (!task) return;
    if (await act(() => dispatch(task.id, command))) {
      if (command.type === "COMPLETE") {
        setReview(task.id);
        setFocus(null);
      }
      if (command.type === "BAILOUT") setFocus(null);
    }
  };
  if (task) {
    const remaining = Math.max(0, task.minimumDurationMs - elapsed(task, now));
    const seconds = Math.ceil(remaining / 1000);
    return (
      <section className="flight-focus">
        <p className="journal-kicker">
          {task.chunk ?? "이전 계획"} · {task.title}
        </p>
        <h1>{task.title}</h1>
        <p className="focus-status">
          {task.status === "PAUSED"
            ? "잠깐 쉬는 중이야."
            : "내 속도로, 차근차근."}
        </p>
        <div
          className="flight-dial"
          style={
            {
              "--progress": `${Math.min(100, (elapsed(task, now) / task.minimumDurationMs) * 100)}%`,
            } as React.CSSProperties
          }
        >
          <div>
            <strong aria-label="남은 수행시간">
              {String(Math.floor(seconds / 60)).padStart(2, "0")}:
              {String(seconds % 60).padStart(2, "0")}
            </strong>
            <span>
              {task.status === "PAUSED"
                ? `${Math.ceil(Math.max(0, (task.pauseUntil ?? now) - now) / 60000)}분 뒤 자동 재개`
                : "완료까지 남은 시간"}
            </span>
          </div>
        </div>
        {task.status === "PAUSED" ? (
          <button
            className="journal-primary"
            disabled={busy}
            onClick={() => void send({ type: "RESUME" })}
          >
            다시 시작할래
          </button>
        ) : (
          <button
            className="journal-primary"
            disabled={busy || remaining > 0}
            onClick={() => void send({ type: "COMPLETE" })}
          >
            {remaining > 0 ? "시간을 채우면 완료할 수 있어" : "완료 표시 ✓"}
          </button>
        )}
        <div className="focus-actions">
          {task.status === "IN_PROGRESS" && (
            <button
              disabled={busy}
              onClick={() => void send({ type: "PAUSE" })}
            >
              잠깐 멈춤 · 10분
            </button>
          )}
          <button onClick={() => setFocus(null)}>시간표 보기</button>
          {task.status !== "REFLECTING" && (
            <button
              disabled={busy || plan?.bailoutUsed}
              onClick={() => void send({ type: "BAILOUT" })}
            >
              다른 일 먼저{plan?.bailoutUsed ? " · 오늘 사용함" : ""}
            </button>
          )}
        </div>
        <p className="journal-muted">
          {data.dragonName || "나의 용"}의 알은 둥지에서 조용히 기다려.
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </section>
    );
  }
  const required = tasks.filter((t) => !t.rest && t.required !== false);
  const done = required.filter((t) => t.status === "DONE").length;
  const blocks =
    plan?.blocks ??
    (tasks.length
      ? [{ id: "legacy", label: "이전 버전에서 정한 활동", start: 0, end: 0 }]
      : []);
  return (
    <>
      <div className="journal-layout">
        <section className="journal-timetable">
          <div className="journal-heading">
            <div>
              <p className="journal-kicker">{displayDay(date)}</p>
              <h1>
                오늘의 <mark>시간표</mark>
              </h1>
            </div>
            <span className="journal-count">
              <strong>{done}</strong> / {required.length} 필수 완료
            </span>
          </div>
          {plan?.mode !== "TIMETABLE" && plan && (
            <p className="journal-notice">
              기존에 정한 오늘의 활동은 보존했어요. 새 시간표는 게시한
              적용일부터 시작해요.
            </p>
          )}
          {active && (
            <button
              className="active-banner"
              onClick={() => setFocus(active.id)}
            >
              {active.status === "PAUSED"
                ? "잠깐 쉬는 중"
                : active.status === "REFLECTING"
                  ? "완료 확인 대기"
                  : "활동 중"}{" "}
              · {active.title}
              <span>돌아가기 ↗</span>
            </button>
          )}
          {plan?.restDay ? (
            <div className="journal-empty">
              <h2>오늘은 쉬는 날</h2>
              <p>지금까지의 발걸음은 그대로 남아 있어.</p>
            </div>
          ) : blocks.length === 0 ? (
            <div className="journal-empty">
              <h2>오늘 정해진 할 일이 없어요.</h2>
              <p>보호자 공간에서 요일별 시간표를 등록할 수 있어요.</p>
              <a href="/parent" className="journal-link">
                시간표 등록하기 ↗
              </a>
            </div>
          ) : (
            blocks.map((block) => {
              const items = tasks.filter(
                (t) =>
                  t.blockId === block.id ||
                  (block.id === "legacy" && !t.blockId),
              );
              const current =
                block.start <= currentMinute(now) &&
                currentMinute(now) < block.end;
              return (
                <section
                  className={`journal-block ${current ? "current" : ""}`}
                  key={block.id}
                >
                  <div className="journal-time">
                    {block.end > 0 ? (
                      <>
                        <strong>{formatMinute(block.start)}</strong>
                        <span>– {formatMinute(block.end)}</span>
                        {current && <em>지금 시간</em>}
                      </>
                    ) : (
                      <strong>기록</strong>
                    )}
                  </div>
                  <div className="journal-items">
                    <h2>{block.label}</h2>
                    {items.map((item) => (
                      <div
                        key={item.id}
                        data-duration={item.minimumDurationMs / 60000}
                        className={`journal-task ${item.status === "DONE" ? "done" : ""}`}
                      >
                        <span className="journal-check" aria-hidden="true">
                          {item.status === "DONE" ? "✓" : ""}
                        </span>
                        <div className="journal-task-copy">
                          <strong>{item.title}</strong>
                          <p>
                            {item.required === false ? "선택 · " : ""}
                            {item.status === "DONE"
                              ? `${formatCompletion(item.completedAt!)} 완료`
                              : item.status === "EXPIRED"
                                ? "운영일 종료"
                                : `${item.minimumDurationMs / 60000}분 활동`}
                            {item.reflection
                              ? ` · ${reflections[item.reflection]}`
                              : ""}
                          </p>
                        </div>
                        {item.status === "READY" ? (
                          <button
                            className="journal-start"
                            disabled={busy || !!active}
                            onClick={() =>
                              void act(async () => {
                                await dispatch(item.id, { type: "START" });
                                setFocus(item.id);
                              })
                            }
                          >
                            시작 ↗
                          </button>
                        ) : item.status === "DONE" ? (
                          <button
                            className="journal-seal"
                            aria-label={`${item.title} 완료, 회고 남기기`}
                            onClick={() =>
                              setReview(review === item.id ? null : item.id)
                            }
                          >
                            해냈다 ✓
                          </button>
                        ) : item.status !== "EXPIRED" ? (
                          <button
                            className="journal-secondary"
                            onClick={() => setFocus(item.id)}
                          >
                            {states[item.status]} ↗
                          </button>
                        ) : null}
                        {review === item.id && item.status === "DONE" && (
                          <div className="journal-reflection">
                            <span>오늘 이 활동은 어땠어? (선택)</span>
                            {(["EASY", "NORMAL", "HARD"] as Reflection[]).map(
                              (value, i) => (
                                <button
                                  key={value}
                                  disabled={busy}
                                  aria-pressed={item.reflection === value}
                                  onClick={() =>
                                    void act(async () => {
                                      await dispatch(item.id, {
                                        type: "SET_REFLECTION",
                                        reflection: value,
                                      });
                                      setReview(null);
                                    })
                                  }
                                >
                                  {["🙂", "😌", "🧐"][i]} {reflections[value]}
                                </button>
                              ),
                            )}
                            <button onClick={() => setReview(null)}>
                              닫기
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              );
            })
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </section>
        <aside className="dragon-nest">
          <div className="nest-top">
            <span>{data.dragonName || "나의 용"}</span>
            <span>함께하는 첫날</span>
          </div>
          <h2>아직은 작은 알</h2>
          <p>우리의 첫날, 둥지에서 함께 시작해.</p>
          <Dragon name={data.dragonName || "나의 용"} />
          <p className="nest-note">
            서두르지 않아도 괜찮아.
            <br />
            네가 쉬는 날에는 용도 함께 쉬어.
          </p>
          <span className="journal-muted">
            현재는 알의 초기 모습이에요. 성장 기능은 이후 단계에 연결돼요.
          </span>
        </aside>
      </div>
      <footer className="journal-footer">
        <span>오늘의 실천을 한 장씩 기록해요.</span>
        <span>기록은 이 기기에 저장돼요.</span>
      </footer>
    </>
  );
}
function formatCompletion(now: number) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
}
function Parent({
  data,
  date,
  plan,
  tasks,
  busy,
  error,
  act,
}: {
  data: Snapshot;
  date: string;
  plan: Plan | undefined;
  tasks: Task[];
  busy: boolean;
  error: string;
  act: Action;
}) {
  const [name, setName] = useState(data.dragonName);
  const [saved, setSaved] = useState("");
  const [weekend, setWeekend] = useState(false);
  return (
    <div className="parent-journal">
      <div className="journal-heading">
        <div>
          <p className="journal-kicker">보호자 공간 · 이 기기의 설정</p>
          <h1>
            한 주의 <mark>시간표</mark>
          </h1>
        </div>
        <a className="journal-link" href="/tablet">
          아이 화면 ↗
        </a>
      </div>
      <p className="journal-notice">
        로그인·설정 잠금이 없는 로컬 버전입니다. 다른 기기의 기록은 조회하지
        않습니다.
      </p>
      <TimetableEditor data={data} date={date} busy={busy} act={act} />
      <section className="parent-section">
        <h2>오늘의 기록</h2>
        <p className="journal-muted">
          {displayDay(date)} ·{" "}
          {plan?.restDay
            ? "휴식일"
            : !plan
              ? "아직 시간표가 없어요"
              : `${tasks.filter((t) => t.status === "DONE").length} / ${tasks.length} 완료`}
        </p>
        {tasks.map((t) => (
          <div className="parent-record" key={t.id}>
            <span
              className={`status-mark ${t.status === "DONE" ? "done" : ["IN_PROGRESS", "PAUSED", "REFLECTING"].includes(t.status) ? "working" : ""}`}
            >
              {t.status === "DONE" ? "✓" : "○"}
            </span>
            <strong>{t.title}</strong>
            <span>
              {states[t.status]}
              {t.completedAt ? ` · ${formatCompletion(t.completedAt)}` : ""}
              {t.reflection ? ` · ${reflections[t.reflection]}` : ""}
            </span>
          </div>
        ))}
        {plan && !plan.restDay && (
          <button
            className="journal-secondary"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "오늘을 휴식일로 바꿀까요? 완료 이력은 남고 성공일에는 더하지 않아요.",
                )
              )
                void act(() => markRestDay(plan.id));
            }}
          >
            오늘을 휴식일로 바꾸기
          </button>
        )}
      </section>
      <section className="parent-section">
        <h2>나의 용</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await saveDragonName(name);
              setSaved("용의 이름을 저장했어요.");
            });
          }}
          className="dragon-name-form"
        >
          <label htmlFor="dragon-name">이름</label>
          <input
            id="dragon-name"
            maxLength={20}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="journal-secondary" disabled={busy}>
            이름 저장
          </button>
        </form>
        <p role="status" className="journal-muted">
          {saved}
        </p>
        <p className="journal-muted">
          알에서 시작해요. 부화·성장은 이후 단계이며 현재는 자동으로 단계를
          변경하지 않아요.
        </p>
      </section>
      <section className="parent-section">
        <h2>지나온 기록</h2>
        {data.plans
          .slice()
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((p) => (
            <details key={p.id}>
              <summary>
                {p.date} ·{" "}
                {p.restDay
                  ? "휴식일"
                  : p.success
                    ? "스스로 해낸 날"
                    : p.closed
                      ? "하루 기록"
                      : "진행 중"}
                {p.mode === "LEGACY_FREE" ? " · 이전 계획" : ""}
              </summary>
              {data.tasks
                .filter((t) => t.planId === p.id)
                .map((t) => (
                  <p key={t.id}>
                    {t.title} · {states[t.status]}
                    {t.reflection ? ` · ${reflections[t.reflection]}` : ""}
                  </p>
                ))}
            </details>
          ))}
      </section>
      <section className="parent-section">
        <button
          className="journal-secondary"
          onClick={() => setWeekend(!weekend)}
          aria-expanded={weekend}
        >
          주말 자유 활동 설정 {weekend ? "접기" : "열기"}
        </button>
        {weekend && <WeekendRoutine parent />}
      </section>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </div>
  );
}
