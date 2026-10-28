"use client";
import { useState, useEffect } from "react";
import { weekday } from "@/domain/plan";
import {
  copyDay,
  EMPTY_WEEK,
  formatMinute,
  parseMinute,
  tomorrow,
  type TimetableBlock,
  type Week,
} from "@/domain/timetable";
import { publishTimetable, saveDraft } from "@/data/local/timetable";
import type { Action, Snapshot } from "./routine";
const days = [
  ["1", "월"],
  ["2", "화"],
  ["3", "수"],
  ["4", "목"],
  ["5", "금"],
];
export function TimetableEditor({
  data,
  date,
  busy,
  act,
}: {
  data: Snapshot;
  date: string;
  busy: boolean;
  act: Action;
}) {
  const [week, setWeek] = useState<Week>(
    data.draft?.days ?? structuredClone(EMPTY_WEEK),
  );
  const initialDay =
    weekday(date) >= 1 && weekday(date) <= 5 ? weekday(date) : 1;
  const [day, setDay] = useState(String(initialDay));
  const [to, setTo] = useState(String(initialDay === 5 ? 1 : initialDay + 1));
  const [effective, setEffective] = useState(tomorrow(date));
  const [message, setMessage] = useState("");
  const [dirty, setDirty] = useState(false);
  const [localError, setLocalError] = useState("");
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function change(value: Week) {
    setWeek(value);
    setDirty(true);
    setMessage("");
    setLocalError("");
  }
  function patch(id: string, value: Partial<TimetableBlock>) {
    change({
      ...week,
      [day]: week[day].map((b) => (b.id === id ? { ...b, ...value } : b)),
    });
  }
  function addBlock() {
    const previous = week[day].at(-1);
    const start = Math.min(1380, previous?.end ?? 960);
    change({
      ...week,
      [day]: [
        ...week[day],
        {
          id: crypto.randomUUID(),
          label: "",
          start,
          end: Math.min(start + 60, 1440),
          items: [
            { id: crypto.randomUUID(), title: "", minutes: 15, required: true },
          ],
        },
      ],
    });
  }
  const versions = data.versions
    .slice()
    .sort((a, b) => b.revision - a.revision);
  return (
    <section className="timetable-editor">
      <div className="week-tabs" role="tablist" aria-label="평일 시간표">
        {days.map(([value, label]) => (
          <button
            key={value}
            role="tab"
            id={`day-${value}`}
            aria-selected={day === value}
            aria-controls="day-editor"
            onClick={() => setDay(value)}
          >
            {label}
            <small>{week[value].length}구간</small>
          </button>
        ))}
      </div>
      <div className="editor-toolbar">
        <span>{days.find(([v]) => v === day)?.[1]}요일 시간표</span>
        <div>
          <label htmlFor="copy-day">복사할 요일</label>
          <select
            id="copy-day"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          >
            {days.map(([value, label]) => (
              <option key={value} value={value}>
                {label}요일
              </option>
            ))}
          </select>
          <button
            type="button"
            className="journal-secondary"
            onClick={() => {
              try {
                if (
                  week[to].length &&
                  !window.confirm(
                    "대상 요일의 초안을 덮어쓸까요? 이미 게시한 시간표는 바뀌지 않아요.",
                  )
                )
                  return;
                change(copyDay(week, day, to));
                setMessage("요일을 복사했어요. 적용하려면 게시해 주세요.");
              } catch (e) {
                setLocalError((e as Error).message);
              }
            }}
          >
            요일 복사
          </button>
        </div>
      </div>
      <div id="day-editor" role="tabpanel" aria-labelledby={`day-${day}`}>
        {week[day].length === 0 && (
          <div className="editor-empty">
            등록한 구간이 없어요. 시간 구간을 추가해 주세요.
          </div>
        )}
        {week[day].map((block, index) => (
          <fieldset className="block-editor" key={block.id}>
            <legend>{index + 1}번째 시간 구간</legend>
            <div className="block-fields">
              <label>
                구간 이름
                <input
                  maxLength={60}
                  value={block.label}
                  placeholder="예: 집에서 할 일"
                  onChange={(e) => patch(block.id, { label: e.target.value })}
                />
              </label>
              <label>
                시작 시각
                <input
                  type="time"
                  min="06:00"
                  max="23:59"
                  value={
                    Number.isFinite(block.start)
                      ? formatMinute(block.start)
                      : ""
                  }
                  onChange={(e) =>
                    patch(block.id, { start: parseMinute(e.target.value) })
                  }
                />
              </label>
              <label>
                종료 시각
                {block.end === 1440 ? (
                  <button
                    type="button"
                    className="journal-secondary"
                    onClick={() => patch(block.id, { end: 1380 })}
                  >
                    24:00 · 변경
                  </button>
                ) : (
                  <input
                    type="time"
                    min="06:00"
                    max="23:59"
                    value={
                      Number.isFinite(block.end) ? formatMinute(block.end) : ""
                    }
                    onChange={(e) =>
                      patch(block.id, { end: parseMinute(e.target.value) })
                    }
                  />
                )}
              </label>
              <button
                className="editor-icon"
                type="button"
                onClick={() => patch(block.id, { end: 1440 })}
              >
                자정까지
              </button>
              <button
                className="editor-icon"
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      "이 구간을 초안에서 지울까요? 게시된 이력은 유지돼요.",
                    )
                  )
                    change({
                      ...week,
                      [day]: week[day].filter((b) => b.id !== block.id),
                    });
                }}
              >
                구간 삭제
              </button>
            </div>
            {block.items.map((item, i) => (
              <div className="item-editor" key={item.id}>
                <span className="item-index">{i + 1}</span>
                <label className="item-title">
                  할 일
                  <input
                    maxLength={100}
                    value={item.title}
                    placeholder="예: 독서"
                    onChange={(e) =>
                      patch(block.id, {
                        items: block.items.map((t) =>
                          t.id === item.id
                            ? { ...t, title: e.target.value }
                            : t,
                        ),
                      })
                    }
                  />
                </label>
                <label>
                  최소 수행시간
                  <select
                    aria-label="최소 수행시간"
                    value={item.minutes}
                    onChange={(e) =>
                      patch(block.id, {
                        items: block.items.map((t) =>
                          t.id === item.id
                            ? {
                                ...t,
                                minutes: Number(e.target.value) as 15 | 25 | 40,
                              }
                            : t,
                        ),
                      })
                    }
                  >
                    {[15, 25, 40].map((n) => (
                      <option key={n} value={n}>
                        {n}분
                      </option>
                    ))}
                  </select>
                </label>
                <label className="required-label">
                  <input
                    type="checkbox"
                    checked={item.required}
                    onChange={(e) =>
                      patch(block.id, {
                        items: block.items.map((t) =>
                          t.id === item.id
                            ? { ...t, required: e.target.checked }
                            : t,
                        ),
                      })
                    }
                  />
                  필수
                </label>
                <div className="item-move">
                  <button
                    type="button"
                    className="editor-icon"
                    disabled={i === 0}
                    aria-label={`${item.title || "할 일"} 위로`}
                    onClick={() => {
                      const items = [...block.items];
                      [items[i - 1], items[i]] = [items[i], items[i - 1]];
                      patch(block.id, { items });
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="editor-icon"
                    disabled={i === block.items.length - 1}
                    aria-label={`${item.title || "할 일"} 아래로`}
                    onClick={() => {
                      const items = [...block.items];
                      [items[i + 1], items[i]] = [items[i], items[i + 1]];
                      patch(block.id, { items });
                    }}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="editor-icon"
                    aria-label={`${item.title || "할 일"} 삭제`}
                    onClick={() =>
                      patch(block.id, {
                        items: block.items.filter((t) => t.id !== item.id),
                      })
                    }
                  >
                    삭제
                  </button>
                </div>
              </div>
            ))}
            {block.items.reduce((sum, t) => sum + t.minutes, 0) >
              block.end - block.start && (
              <p className="duration-warning">
                최소 수행시간 합계가 구간보다 길어요. 시간이나 할 일 수를 확인해
                주세요. 저장은 가능해요.
              </p>
            )}
            <button
              type="button"
              className="journal-secondary"
              onClick={() =>
                patch(block.id, {
                  items: [
                    ...block.items,
                    {
                      id: crypto.randomUUID(),
                      title: "",
                      minutes: 15,
                      required: true,
                    },
                  ],
                })
              }
            >
              + 이 구간에 할 일 추가
            </button>
          </fieldset>
        ))}
        <button type="button" className="journal-secondary" onClick={addBlock}>
          + 시간 구간 추가
        </button>
      </div>
      <details className="published-versions">
        <summary>게시 전 주간 미리보기</summary>
        {days.map(([d, label]) => (
          <div key={d}>
            <strong>{label}요일</strong>
            <ul>
              {week[d].length ? (
                week[d].map((b) => (
                  <li key={b.id}>
                    {Number.isFinite(b.start)
                      ? formatMinute(b.start)
                      : "시작 미정"}
                    –
                    {Number.isFinite(b.end) ? formatMinute(b.end) : "종료 미정"}{" "}
                    {b.label || "구간 이름 미정"}:{" "}
                    {b.items
                      .map(
                        (t) =>
                          `${t.title || "할 일 미정"} (${t.minutes}분, ${t.required ? "필수" : "선택"})`,
                      )
                      .join(", ")}
                  </li>
                ))
              ) : (
                <li>정해진 할 일 없음</li>
              )}
            </ul>
          </div>
        ))}
      </details>
      <div className="publish-panel">
        <div>
          <strong>
            {dirty ? "저장하지 않은 변경이 있어요" : "편집한 주간 시간표"}
          </strong>
          <p>
            게시 전 변경은 아이 화면에 반영되지 않아요. 빈 요일은 할 일이 없는
            날로 게시돼요.
          </p>
          <p>
            오늘 계획이 없다면 오늘부터 적용할 수 있어요. 이미 생긴 계획과 지난
            기록은 바뀌지 않아요.
          </p>
        </div>
        <div className="publish-controls">
          <label>
            적용 시작일
            <input
              type="date"
              min={date}
              value={effective}
              onChange={(e) => setEffective(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="journal-secondary"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await saveDraft(week);
                setDirty(false);
                setMessage(
                  "초안을 저장했어요. 아이에게 반영하려면 게시해 주세요.",
                );
              })
            }
          >
            초안 저장
          </button>
          <button
            type="button"
            className="journal-primary"
            disabled={busy}
            onClick={() => {
              if (
                !window.confirm(
                  `${effective}부터 적용할 월~금 시간표를 게시할까요?`,
                )
              )
                return;
              void act(async () => {
                await publishTimetable(week, effective);
                setDirty(false);
                setMessage(`${effective}부터 적용할 시간표를 게시했어요.`);
              });
            }}
          >
            시간표 게시
          </button>
        </div>
      </div>
      {localError && (
        <p className="error" role="alert">
          {localError}
        </p>
      )}
      {message && (
        <p className="editor-message" role="status">
          {message}
        </p>
      )}
      {versions.length > 0 && (
        <details className="published-versions">
          <summary>게시한 시간표 · {versions.length}개 버전</summary>
          {versions.map((v) => (
            <div key={v.id}>
              <strong>
                버전 {v.revision} · {v.effectiveFrom}부터
              </strong>
              <ul>
                {days.map(([d, label]) => (
                  <li key={d}>
                    {label}요일:{" "}
                    {v.days[d].length
                      ? v.days[d]
                          .map(
                            (b) =>
                              `${formatMinute(b.start)}–${formatMinute(b.end)} ${b.label} (${b.items.map((t) => t.title).join(", ")})`,
                          )
                          .join(" / ")
                      : "정해진 할 일 없음"}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
