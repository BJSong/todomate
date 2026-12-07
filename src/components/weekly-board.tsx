"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { operatingDate } from "@/domain/plan";
import {
  activeTime,
  addDays,
  blockHeight,
  clock,
  currentWeek,
  progress,
  remaining,
  weekDays,
  type WeeklyActivity,
  type WeeklyBlock,
} from "@/domain/weekly";
import { commandBlock, moveBlock, placeBlock } from "@/data/local/weekly";
import { Feedback, useWeeklyData, WeeklyLoading } from "./weekly-shared";

type DragItem =
  | { activity: WeeklyActivity; block?: never }
  | { block: WeeklyBlock; activity?: never };
type Drop = { date: string | null; index: number };
type Drag = {
  item: DragItem;
  x: number;
  y: number;
  width: number;
  drop?: Drop;
};
const labels = ["월", "화", "수", "목", "금", "토", "일"];
function dateLabel(date: string) {
  return `${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일`;
}

export function WeeklyBoard() {
  const [viewedWeek, setViewedWeek] = useState<string>();
  const data = useWeeklyData(viewedWeek);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [picker, setPicker] = useState<DragItem | null>(null);
  const [trayRatio, setTrayRatio] = useState<number | null>(null);
  const [automaticRatio, setAutomaticRatio] = useState(1 / 3);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const pickerRef = useRef<HTMLDialogElement>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const trayRef = useRef<HTMLElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const pendingRef = useRef<{
    timer: ReturnType<typeof setTimeout>;
    x: number;
    y: number;
  } | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const ignoreClick = useRef(false);
  const resizingCleanup = useRef<(() => void) | null>(null);
  const ratio = trayRatio ?? automaticRatio;
  const dragging = drag !== null;
  const today = data.now ? operatingDate(data.now) : "";
  const isCurrent = data.now > 0 && data.week === currentWeek(data.now);
  const currentProgress = progress(data.blocks, today);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const stored = Number(localStorage.getItem("weekly-tray-ratio"));
        if (stored >= 1 / 3 && stored <= 0.5) setTrayRatio(stored);
      } catch {
        /* Layout preferences are optional; IndexedDB remains authoritative. */
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      cleanupRef.current?.();
      resizingCleanup.current?.();
    };
  }, []);
  useEffect(() => {
    if (!data.ready || !splitRef.current) return;
    const update = () => {
      const rect = splitRef.current?.getBoundingClientRect();
      if (!rect) return;
      const columns = Math.max(1, Math.floor((rect.width - 32) / 144));
      const rows = Math.ceil(data.activities.length / columns);
      const rowHeight =
        Math.max(100, ...data.activities.map((a) => blockHeight(a.minutes))) +
        12;
      setAutomaticRatio(
        Math.max(
          1 / 3,
          Math.min(
            0.5,
            (90 + Math.max(1, rows) * rowHeight) /
              Math.max(1, rect.height - 24),
          ),
        ),
      );
    };
    const observer = new ResizeObserver(update);
    observer.observe(splitRef.current);
    update();
    return () => observer.disconnect();
  }, [data.ready, data.activities]);
  useEffect(() => {
    if (!dragging) return;
    const timer = setInterval(() => {
      const current = dragRef.current;
      if (!current) return;
      const surface =
        current.drop?.date === null
          ? trayRef.current?.querySelector(".tray-grid")
          : boardRef.current;
      if (!surface) return;
      const rect = surface.getBoundingClientRect();
      if (current.y < rect.top + 48 && current.y > rect.top - 16)
        surface.scrollTop -= 12;
      if (current.y > rect.bottom - 48 && current.y < rect.bottom + 16)
        surface.scrollTop += 12;
    }, 40);
    return () => clearInterval(timer);
  }, [dragging]);

  useEffect(() => {
    if (!picker) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = pickerRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      previous?.focus();
    };
  }, [picker]);
  function setLiveDrag(value: Drag | null) {
    dragRef.current = value;
    setDrag(value);
  }
  function beginDrag(e: ReactPointerEvent, item: DragItem) {
    if (
      !isCurrent ||
      data.busy ||
      (item.block && item.block.state !== "PLANNED")
    )
      return;
    if (item.activity && remaining(item.activity, data.blocks, data.week) <= 0)
      return;
    const control = (e.target as HTMLElement).closest("button,a");
    if (control && !control.classList.contains("block-start-hit")) return;
    cleanupRef.current?.();
    const rect = e.currentTarget.getBoundingClientRect();
    const initial = { x: e.clientX, y: e.clientY };
    ignoreClick.current = false;
    let active = false;
    let cancelled = false;
    const findDrop = (x: number, y: number): Drop | undefined => {
      const element = document.elementFromPoint(x, y);
      if (element?.closest("[data-tray-drop]") && item.block)
        return { date: null, index: 0 };
      const column = element?.closest<HTMLElement>("[data-drop-date]");
      const date = column?.dataset.dropDate;
      if (!column || !date || date < today) return;
      const candidates = Array.from(
        column.querySelectorAll<HTMLElement>("[data-block-id]"),
      ).filter((el) => el.dataset.blockId !== item.block?.id);
      const found = candidates.findIndex(
        (el) =>
          y <
          el.getBoundingClientRect().top +
            el.getBoundingClientRect().height / 2,
      );
      return { date, index: found < 0 ? candidates.length : found };
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== e.pointerId || cancelled) return;
      if (!active) {
        if (
          Math.hypot(event.clientX - initial.x, event.clientY - initial.y) > 10
        ) {
          cancelled = true;
          if (pendingRef.current) clearTimeout(pendingRef.current.timer);
        }
        return;
      }
      event.preventDefault();
      setLiveDrag({
        item,
        width: rect.width,
        x: event.clientX,
        y: event.clientY,
        drop: findDrop(event.clientX, event.clientY),
      });
    };
    const finish = (event: PointerEvent) => {
      if (event.pointerId !== e.pointerId) return;
      const value = dragRef.current;
      cleanup();
      if (active)
        setTimeout(() => {
          ignoreClick.current = false;
        }, 0);
      if (!active || !value?.drop || event.type === "pointercancel") {
        setLiveDrag(null);
        return;
      }
      setLiveDrag(null);
      const drop = value.drop;
      void data.act(async () => {
        if (item.activity && drop.date)
          await placeBlock(item.activity.id, drop.date, drop.index);
        if (item.block) await moveBlock(item.block.id, drop.date, drop.index);
        setAnnouncement(
          drop.date
            ? `${dateLabel(drop.date)}에 놓았어요.`
            : "블록을 돌려놓았어요.",
        );
      });
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        cleanup();
        ignoreClick.current = false;
        setLiveDrag(null);
      }
    };
    const preventTouch = (event: TouchEvent) => {
      if (active) event.preventDefault();
    };
    const cleanup = () => {
      if (pendingRef.current) clearTimeout(pendingRef.current.timer);
      pendingRef.current = null;
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", finish);
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("touchmove", preventTouch);
      cleanupRef.current = null;
    };
    pendingRef.current = {
      ...initial,
      timer: setTimeout(() => {
        if (cancelled) return;
        active = true;
        ignoreClick.current = true;
        setLiveDrag({
          item,
          width: rect.width,
          ...initial,
          drop: findDrop(initial.x, initial.y),
        });
      }, 350),
    };
    cleanupRef.current = cleanup;
    document.addEventListener("pointermove", move, { passive: false });
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", finish);
    document.addEventListener("keydown", keydown);
    document.addEventListener("touchmove", preventTouch, { passive: false });
  }
  function resize(e: ReactPointerEvent) {
    e.preventDefault();
    const rect = splitRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const update = (event: PointerEvent) => {
      const next = Math.max(
        1 / 3,
        Math.min(0.5, (rect.bottom - event.clientY) / rect.height),
      );
      setTrayRatio(next);
      try {
        localStorage.setItem("weekly-tray-ratio", String(next));
      } catch {
        /* Optional preference. */
      }
    };
    const stop = () => {
      document.removeEventListener("pointermove", update);
      document.removeEventListener("pointerup", stop);
      document.removeEventListener("pointercancel", stop);
      resizingCleanup.current = null;
    };
    resizingCleanup.current = stop;
    document.addEventListener("pointermove", update);
    document.addEventListener("pointerup", stop);
    document.addEventListener("pointercancel", stop);
  }
  async function perform(
    block: WeeklyBlock,
    command: "START" | "PAUSE" | "COMPLETE" | "UNDO",
  ) {
    if (data.busy) return;
    const ok = await data.act(() => commandBlock(block.id, command));
    if (ok && command === "COMPLETE") {
      setUndoId(block.id);
      setAnnouncement(`${block.name} 완료!`);
    }
    if (ok && command === "UNDO") setUndoId(null);
  }
  function clickBlock(block: WeeklyBlock) {
    if (ignoreClick.current) {
      ignoreClick.current = false;
      return;
    }
    if (
      !isCurrent ||
      block.date !== today ||
      block.state === "DONE" ||
      block.state === "MISSED"
    )
      return;
    if (block.state !== "RUNNING") void perform(block, "START");
  }
  if (!data.ready) return <WeeklyLoading error={data.error} />;
  const days = weekDays(data.week);
  const undoBlock = data.blocks.find(
    (b) =>
      b.id === undoId &&
      b.state === "DONE" &&
      b.completedAt !== null &&
      data.now - b.completedAt <= 15000,
  );
  return (
    <main className={`weekly-app ${drag ? "is-dragging" : ""}`}>
      <div className="planner-main">
        <header className="planner-header">
          <h1>
            나의 일주일<span>MY LITTLE WEEK</span>
          </h1>
          <div className="week-navigation">
            <button
              className="week-arrow"
              aria-label="지난주 보기"
              onClick={() => setViewedWeek(addDays(data.week, -7))}
            >
              ‹
            </button>
            <strong>
              {dateLabel(data.week)} <span>— {Number(days[6].slice(8))}일</span>
            </strong>
            <button
              className="week-arrow"
              aria-label="다음 주 보기"
              disabled={isCurrent}
              onClick={() => setViewedWeek(addDays(data.week, 7))}
            >
              ›
            </button>
            {!isCurrent && (
              <button
                className="this-week-button"
                onClick={() => setViewedWeek(undefined)}
              >
                이번 주
              </button>
            )}
          </div>
          <Link className="parent-link" href="/parent">
            <span aria-hidden="true">⚙</span> 부모 설정
          </Link>
        </header>
        <div
          ref={splitRef}
          className="planner-split"
          style={{ "--tray-ratio": ratio } as CSSProperties}
        >
          <section className="week-board" aria-label="주간 할 일 보드">
            <div className="weekday-headings">
              {days.map((day, i) => (
                <div
                  className={`weekday-heading ${day === today ? "is-today" : ""}`}
                  key={day}
                >
                  <div>
                    <strong>{labels[i]}</strong>
                    {day === today && <span className="today-label">오늘</span>}
                  </div>
                  <span>
                    {Number(day.slice(5, 7))}월 {Number(day.slice(8))}일
                  </span>
                </div>
              ))}
            </div>
            <div className="board-scroll" ref={boardRef}>
              <div className="weekday-columns">
                {days.map((day, i) => {
                  const dayBlocks = data.blocks
                    .filter((b) => b.date === day)
                    .sort((a, b) => a.order - b.order);
                  const dropping = drag?.drop?.date === day;
                  const displayed = dayBlocks.filter(
                    (b) => drag?.item.block?.id !== b.id,
                  );
                  return (
                    <section
                      className={`day-column ${day < today ? "past-day" : ""} ${dropping ? "drop-column" : ""}`}
                      data-drop-date={day}
                      aria-label={`${labels[i]}요일 할 일`}
                      key={day}
                    >
                      {displayed.map((block, index) => (
                        <div key={block.id} className="block-position">
                          {dropping && drag.drop?.index === index && (
                            <div
                              className="drop-placeholder"
                              style={{
                                height: blockHeight(
                                  drag.item.activity?.minutes ??
                                    drag.item.block!.minutes,
                                ),
                              }}
                            />
                          )}
                          <Block
                            block={block}
                            now={data.now}
                            busy={data.busy}
                            canStart={isCurrent && day === today}
                            canMove={isCurrent && day >= today}
                            onClick={() => clickBlock(block)}
                            onPointerDown={(e) => beginDrag(e, { block })}
                            onCommand={(command) =>
                              void perform(block, command)
                            }
                            onMove={() => setPicker({ block })}
                          />
                        </div>
                      ))}
                      {dropping && drag.drop?.index === displayed.length && (
                        <div
                          className="drop-placeholder"
                          style={{
                            height: blockHeight(
                              drag.item.activity?.minutes ??
                                drag.item.block!.minutes,
                            ),
                          }}
                        />
                      )}
                      {!dayBlocks.length && !dropping && (
                        <div className="empty-day">
                          {isCurrent && day >= today ? (
                            <>
                              <span className="empty-plus">+</span>
                              <span>할 일을 놓아요</span>
                            </>
                          ) : (
                            <span>기록 없음</span>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          </section>
          <div
            className="splitter"
            role="separator"
            aria-label="블록 보관함 높이 조절"
            aria-orientation="horizontal"
            aria-valuemin={33}
            aria-valuemax={50}
            aria-valuenow={Math.round(ratio * 100)}
            tabIndex={0}
            onPointerDown={resize}
            onKeyDown={(e) => {
              if (!["ArrowUp", "ArrowDown", "Home"].includes(e.key)) return;
              e.preventDefault();
              const next =
                e.key === "Home"
                  ? null
                  : Math.max(
                      1 / 3,
                      Math.min(
                        0.5,
                        ratio + (e.key === "ArrowUp" ? 0.02 : -0.02),
                      ),
                    );
              setTrayRatio(next);
              try {
                if (next === null) localStorage.removeItem("weekly-tray-ratio");
                else localStorage.setItem("weekly-tray-ratio", String(next));
              } catch {
                /* Optional preference. */
              }
            }}
          >
            <span />
          </div>
          <section
            className={`task-tray ${drag?.drop?.date === null ? "return-highlight" : ""}`}
            ref={trayRef}
            data-tray-drop
            aria-label="이번 주 할 일 보관함"
          >
            <header className="tray-header">
              <h2>{isCurrent ? "이번 주 할 일" : "지난주 기록"}</h2>
              <span>
                {drag?.item.block
                  ? "이곳에 놓으면 횟수가 돌아와요"
                  : isCurrent
                    ? "길게 눌러 요일에 놓아요"
                    : "지난 기록은 변경되지 않아요"}
              </span>
              {trayRatio !== null && (
                <button
                  onClick={() => {
                    setTrayRatio(null);
                    try {
                      localStorage.removeItem("weekly-tray-ratio");
                    } catch {}
                  }}
                >
                  높이 자동
                </button>
              )}
            </header>
            <div className="tray-grid">
              {isCurrent &&
                data.activities.map((activity) => {
                  const left = remaining(activity, data.blocks, data.week);
                  return (
                    <div
                      key={activity.id}
                      className={`task-block supply-block ${left <= 0 ? "exhausted" : ""}`}
                      style={
                        {
                          "--block-color": activity.color,
                          minHeight: blockHeight(activity.minutes),
                        } as CSSProperties
                      }
                      onPointerDown={(e) => beginDrag(e, { activity })}
                    >
                      <span
                        className={`count-badge ${left < 0 ? "over" : ""}`}
                        aria-label={
                          left < 0 ? `${-left}회 초과 배치` : `남은 ${left}회`
                        }
                      >
                        {left < 0 ? `+${-left}회` : `${left}회`}
                      </span>
                      <strong title={activity.name}>{activity.name}</strong>
                      <span className="block-minutes">
                        {activity.minutes}분
                      </span>
                      <button
                        className="place-button"
                        aria-label={`${activity.name} 요일에 놓기`}
                        disabled={left <= 0 || data.busy}
                        onClick={() => {
                          if (ignoreClick.current) {
                            ignoreClick.current = false;
                            return;
                          }
                          setPicker({ activity });
                        }}
                      >
                        {left < 0
                          ? "초과 배치"
                          : left === 0
                            ? "모두 배치했어요"
                            : "요일에 놓기"}
                      </button>
                    </div>
                  );
                })}
              {isCurrent && !data.activities.length && (
                <div className="tray-empty">
                  <div>
                    <h3>이번 주를 함께 만들어 볼까요?</h3>
                    <p>부모 설정에서 할 일을 추가하면 이곳에 블록이 생겨요.</p>
                  </div>
                  <Link href="/parent" className="solid-button">
                    첫 할 일 만들기
                  </Link>
                </div>
              )}
              {!isCurrent && (
                <div className="history-note">
                  수행시간과 완료 기록을 요일별로 확인할 수 있어요.
                  <button
                    className="soft-button"
                    onClick={() => setViewedWeek(undefined)}
                  >
                    이번 주로 돌아가기
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
      <ProgressGauge value={currentProgress} isCurrent={isCurrent} />
      {drag && (
        <div
          className="drag-ghost task-block"
          style={
            {
              "--block-color": (drag.item.activity ?? drag.item.block).color,
              width: drag.width,
              minHeight: blockHeight(
                (drag.item.activity ?? drag.item.block).minutes,
              ),
              left: drag.x - drag.width / 2,
              top: drag.y - 42,
            } as CSSProperties
          }
        >
          <strong>{(drag.item.activity ?? drag.item.block).name}</strong>
          <span className="block-minutes">
            {(drag.item.activity ?? drag.item.block).minutes}분
          </span>
        </div>
      )}
      {picker && (
        <dialog
          ref={pickerRef}
          className="day-picker"
          aria-label="블록 놓을 요일 선택"
          onCancel={(e) => {
            e.preventDefault();
            setPicker(null);
          }}
        >
          <h2>{(picker.activity ?? picker.block).name}</h2>
          <p>놓을 요일을 골라 주세요.</p>
          <div>
            {days.map((day, index) => (
              <button
                key={day}
                className="soft-button"
                disabled={day < today || data.busy}
                onClick={async () => {
                  const item = picker;
                  const ok = await data.act(() =>
                    item.activity
                      ? placeBlock(item.activity.id, day)
                      : moveBlock(item.block.id, day),
                  );
                  if (ok) setPicker(null);
                }}
              >
                {labels[index]}
                <small>{Number(day.slice(8))}일</small>
              </button>
            ))}
          </div>
          {picker.block && (
            <button
              className="return-button"
              disabled={data.busy}
              onClick={async () => {
                const ok = await data.act(() =>
                  moveBlock(picker.block!.id, null),
                );
                if (ok) setPicker(null);
              }}
            >
              보관함으로 돌려놓기
            </button>
          )}
          <button className="picker-close" onClick={() => setPicker(null)}>
            닫기
          </button>
        </dialog>
      )}
      {undoBlock && (
        <div className="undo-toast" role="status">
          <span>
            {undoBlock.name} 완료 <strong>{clock(undoBlock.activeMs)}</strong>
          </span>
          <button
            disabled={data.busy}
            onClick={() => void perform(undoBlock, "UNDO")}
          >
            되돌리기
          </button>
        </div>
      )}
      <Feedback error={data.error} dismiss={() => data.setError("")} />
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </main>
  );
}

function Block({
  block,
  now,
  busy,
  canStart,
  canMove,
  onClick,
  onPointerDown,
  onCommand,
  onMove,
}: {
  block: WeeklyBlock;
  now: number;
  busy: boolean;
  canStart: boolean;
  canMove: boolean;
  onClick: () => void;
  onPointerDown: (e: ReactPointerEvent) => void;
  onCommand: (command: "PAUSE" | "COMPLETE") => void;
  onMove: () => void;
}) {
  const duration = activeTime(block, now);
  const difference = Math.floor(duration / 1000) * 1000 - block.minutes * 60000;
  const overtime = difference > 0 && block.startedAt !== null;
  const interactive = canStart && !["DONE", "MISSED"].includes(block.state);
  return (
    <article
      data-block-id={block.id}
      className={`placed-block state-${block.state.toLowerCase()}`}
      aria-label={`${block.name} ${block.minutes}분 ${block.state === "DONE" ? "완료" : block.state === "RUNNING" ? "진행 중" : block.state === "PAUSED" ? "정지" : block.state === "MISSED" ? "미완료" : "시작 전"}`}
      style={{ "--block-color": block.color } as CSSProperties}
    >
      <div
        className="task-block block-body"
        style={{ minHeight: blockHeight(block.minutes) }}
        onPointerDown={onPointerDown}
        onClick={onClick}
      >
        {interactive && (
          <button
            className="block-start-hit"
            disabled={busy}
            aria-label={`${block.name} ${block.state === "PAUSED" ? "이어 하기" : "시작"}`}
          />
        )}
        <div className="block-topline">
          {block.state === "DONE" ? (
            <span className="block-state">✓ 완료</span>
          ) : block.state === "RUNNING" ? (
            <span className="block-state running-state">
              <i /> 진행 중
            </span>
          ) : block.state === "PAUSED" ? (
            <span className="block-state">잠시 멈춤</span>
          ) : block.state === "MISSED" ? (
            <span className="block-state">미완료</span>
          ) : (
            <span />
          )}
          {block.startedAt !== null && (
            <span className="goal-inline">{block.minutes}분</span>
          )}
          {block.state === "PLANNED" && canMove && (
            <button
              className="move-block"
              aria-label={`${block.name} 이동`}
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                onMove();
              }}
            >
              ⋯
            </button>
          )}
        </div>
        <strong title={block.name}>{block.name}</strong>
        {block.startedAt === null && (
          <span className="block-minutes">{block.minutes}분</span>
        )}
        {block.startedAt !== null && (
          <span className="block-clock" aria-label="누적 수행시간">
            {clock(duration)}
          </span>
        )}
        {block.state === "DONE" && difference < 0 && (
          <span className="saved-time" aria-label="세이브 시간">
            −{clock(-difference)}
          </span>
        )}
        {canStart && ["RUNNING", "PAUSED"].includes(block.state) && (
          <div className="timer-actions">
            {block.state === "RUNNING" && (
              <button
                disabled={busy}
                aria-label={`${block.name} 정지`}
                onClick={(e) => {
                  e.stopPropagation();
                  onCommand("PAUSE");
                }}
              >
                Ⅱ
              </button>
            )}
            <button
              className="complete-button"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                onCommand("COMPLETE");
              }}
            >
              완료
            </button>
          </div>
        )}
        {canStart && block.state === "PLANNED" && (
          <span className="tap-hint">눌러서 시작</span>
        )}
        {canStart && block.state === "PAUSED" && (
          <span className="tap-hint">눌러서 이어 하기</span>
        )}
      </div>
      {overtime && (
        <div
          className="overtime-segment"
          style={{ minHeight: 32 + (difference / 60000) * 2 }}
          aria-label="추가 수행시간"
        >
          +{clock(difference)}
        </div>
      )}
    </article>
  );
}

function ProgressGauge({
  value,
  isCurrent,
}: {
  value: ReturnType<typeof progress>;
  isCurrent: boolean;
}) {
  const fill = isCurrent ? value.percent : 0;
  return (
    <aside className="progress-sidebar" aria-label="오늘 완료 진행상황">
      <h2>{isCurrent ? "오늘 완료" : "지난주 기록"}</h2>
      <strong className="progress-percent">
        {fill}
        <span>%</span>
      </strong>
      <div className="gauge-layout">
        <div
          className="cute-gauge"
          role="progressbar"
          aria-label="오늘 완료율"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={fill}
          aria-valuetext={
            isCurrent
              ? `${value.total ? fill : 0}%, 완료 ${value.completed}분, 오늘 ${value.total}분`
              : "지난주 기록 조회 중"
          }
        >
          <span className="gauge-star" aria-hidden="true">
            ★
          </span>
          <div className="gauge-vessel">
            <span className="gauge-highlight" />
            <div
              className="gauge-fill"
              style={{
                height: `${fill}%`,
                visibility: fill ? "visible" : "hidden",
              }}
            >
              <div className="gauge-wave" />
              {fill > 0 && (
                <div className="gauge-face" aria-hidden="true">
                  <i />
                  <i />
                  <span />
                  <b />
                  <b />
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="gauge-ticks" aria-hidden="true">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
      </div>
      <div className="progress-totals">
        {isCurrent ? (
          <>
            <strong>완료 {value.completed}분</strong>
            <span>오늘 {value.total}분</span>
            {!value.total && (
              <small>
                오늘 할 일을
                <br />
                놓아 주세요
              </small>
            )}
            {value.percent === 100 && value.total > 0 && (
              <small>오늘 할 일 모두 완료!</small>
            )}
          </>
        ) : (
          <small>
            기록은 그대로
            <br />
            보관돼 있어요
          </small>
        )}
      </div>
    </aside>
  );
}
