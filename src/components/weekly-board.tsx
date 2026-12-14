"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { operatingDate } from "@/domain/plan";
import { FullscreenButton } from "./fullscreen-button";
import {
  activeTime,
  addDays,
  blockHeight,
  supplyBlockHeight,
  clock,
  currentWeek,
  progress,
  subjectColor,
  weekDays,
  type WeeklyActivity,
  type WeeklyBlock,
} from "@/domain/weekly";
import {
  canReturnBlock,
  commandBlock,
  deleteBlock,
  moveBlock,
  placeBlock,
} from "@/data/local/weekly";
import {
  ConfirmDialog,
  Feedback,
  useWeeklyData,
  WeeklyLoading,
} from "./weekly-shared";

import {
  ActivityEditor,
  BoardDialog,
  RecordEditor,
  SubjectsEditor,
  WeekStatistics,
} from "./weekly-editors";

type BoardPanel =
  | { kind: "activity"; activity?: WeeklyActivity }
  | { kind: "record"; date: string; block?: WeeklyBlock }
  | { kind: "options" | "delete"; block: WeeklyBlock }
  | { kind: "subjects" | "statistics" };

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
  const [panel, setPanel] = useState<BoardPanel | null>(null);
  const [pickerDate, setPickerDate] = useState("");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [picker, setPicker] = useState<DragItem | null>(null);
  const [trayRatio, setTrayRatio] = useState<number | null>(null);
  const [automaticRatio, setAutomaticRatio] = useState(1 / 3);
  const [focusedId, setFocusedId] = useState<string | null | undefined>();
  const [resetId, setResetId] = useState<string | null>(null);
  const lastOpenRatio = useRef<number | null>(null);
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
  const resizeMoved = useRef(false);
  const resizingCleanup = useRef<(() => void) | null>(null);
  const ratio = trayRatio ?? automaticRatio;
  const trayCollapsed = ratio === 0;
  const expandedId =
    focusedId === undefined
      ? data.blocks.find((b) => b.state === "RUNNING")?.id
      : focusedId;
  const dragging = drag !== null;
  const today = data.now ? operatingDate(data.now) : "";
  const isCurrent = data.now > 0 && data.week === currentWeek(data.now);
  const currentProgress = progress(data.blocks, today);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const raw = localStorage.getItem("weekly-tray-ratio");
        const stored = Number(raw);
        const open = Number(localStorage.getItem("weekly-tray-open-ratio"));
        if (open >= 1 / 3 && open <= 0.5) lastOpenRatio.current = open;
        if (
          raw !== null &&
          (stored === 0 || (stored >= 1 / 3 && stored <= 0.5))
        )
          setTrayRatio(stored);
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
      const rowHeight = supplyBlockHeight() + 8;
      setAutomaticRatio(
        Math.max(
          1 / 3,
          Math.min(
            0.5,
            (60 + Math.max(1, rows) * rowHeight) /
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
    if (data.busy || e.button !== 0) return;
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
      if (
        element?.closest("[data-tray-drop]") &&
        item.block &&
        canReturnBlock(item.block)
      )
        return { date: null, index: 0 };
      const column = element?.closest<HTMLElement>("[data-drop-date]");
      const date = column?.dataset.dropDate;
      if (!column || !date) return;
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
      const drop =
        active && event.type !== "pointercancel"
          ? findDrop(event.clientX, event.clientY)
          : undefined;
      cleanup();
      if (active)
        setTimeout(() => {
          ignoreClick.current = false;
        }, 0);
      setLiveDrag(null);
      if (!drop) return;
      void data.act(async () => {
        if (item.activity && drop.date)
          await placeBlock(item.activity.id, drop.date, drop.index);
        if (item.block) {
          await moveBlock(item.block.id, drop.date, drop.index);
          if (undoId === item.block.id) setUndoId(null);
          if (drop.date !== item.block.date && expandedId === item.block.id)
            setFocusedId(null);
        }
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
  function changeTray(next: number | null) {
    if (next === 0 && ratio > 0) lastOpenRatio.current = ratio;
    if (next !== null && next > 0) lastOpenRatio.current = next;
    setTrayRatio(next);
    try {
      if (next === null) localStorage.removeItem("weekly-tray-ratio");
      else localStorage.setItem("weekly-tray-ratio", String(next));
      if (lastOpenRatio.current)
        localStorage.setItem(
          "weekly-tray-open-ratio",
          String(lastOpenRatio.current),
        );
    } catch {
      /* Layout preferences are optional. */
    }
  }
  function toggleTray() {
    changeTray(trayCollapsed ? (lastOpenRatio.current ?? automaticRatio) : 0);
  }
  function resize(e: ReactPointerEvent) {
    resizeMoved.current = false;
    e.preventDefault();
    const rect = splitRef.current?.getBoundingClientRect();
    if (!rect) return;
    (
      (e.target as HTMLElement).closest("button") ?? e.currentTarget
    ).setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const update = (event: PointerEvent) => {
      if (Math.abs(event.clientY - startY) <= 6) return;
      resizeMoved.current = true;
      const raw = (rect.bottom - event.clientY) / rect.height;
      changeTray(raw < 0.12 ? 0 : Math.max(1 / 3, Math.min(0.5, raw)));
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
    command: "START" | "PAUSE" | "COMPLETE" | "UNDO" | "RESET",
  ) {
    if (data.busy) return;
    const ok = await data.act(() => commandBlock(block.id, command));
    if (ok && command === "COMPLETE") {
      setFocusedId(null);
      setUndoId(block.id);
      setAnnouncement(`${block.name} 완료!`);
    }
    if (ok && command === "UNDO") {
      setUndoId(null);
      setFocusedId(block.id);
    }
    if (ok && command === "RESET") {
      setFocusedId(null);
      setResetId(null);
    }
    if (ok && command === "START") setFocusedId(block.id);
    return ok;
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
    setFocusedId(block.id);
    if (block.state === "PLANNED") void perform(block, "START");
  }
  function openPanel(next: BoardPanel) {
    data.setError("");
    setPanel(next);
  }
  function openPicker(next: DragItem) {
    data.setError("");
    setPickerDate(next.block?.date ?? (isCurrent ? today : data.week));
    setPicker(next);
  }
  async function applyPlacement(date: string | null) {
    if (!picker) return;
    const ok = await data.act(() =>
      picker.activity && date
        ? placeBlock(picker.activity.id, date)
        : moveBlock(picker.block!.id, date),
    );
    if (!ok) return;
    if (picker.block?.id === undoId) setUndoId(null);
    if (
      picker.block &&
      picker.block.date !== date &&
      expandedId === picker.block.id
    )
      setFocusedId(null);
    setPicker(null);
  }
  if (!data.ready) return <WeeklyLoading error={data.error} />;
  const days = weekDays(data.week);
  const resetBlock = data.blocks.find(
    (b) => b.id === resetId && ["RUNNING", "PAUSED"].includes(b.state),
  );
  const undoBlock = data.blocks.find(
    (b) =>
      b.id === undoId &&
      b.state === "DONE" &&
      !b.undoInvalidated &&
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
              {dateLabel(data.week)} <span>— {dateLabel(days[6])}</span>
            </strong>
            <button
              className="week-arrow"
              aria-label="다음 주 보기"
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
          <div className="planner-actions">
            <FullscreenButton onError={data.setError} />
            <button
              className="board-toolbar-button"
              onClick={() => openPanel({ kind: "activity" })}
            >
              <span aria-hidden="true">+</span> 할 일 추가
            </button>
            <button
              className="board-toolbar-button"
              onClick={() => openPanel({ kind: "subjects" })}
            >
              과목 관리
            </button>
            <button
              className="board-toolbar-button"
              onClick={() => openPanel({ kind: "statistics" })}
            >
              통계
            </button>
          </div>
        </header>
        <div
          ref={splitRef}
          className={`planner-split ${trayCollapsed ? "tray-is-collapsed" : ""}`}
          style={{ "--tray-ratio": ratio } as CSSProperties}
        >
          <section className="week-board" aria-label="주간 할 일 보드">
            <div className="weekday-headings">
              {days.map((day, i) => {
                const dayProgress = progress(data.blocks, day);
                return (
                  <div
                    className={`weekday-heading ${day === today ? "is-today" : ""}`}
                    key={day}
                  >
                    <div>
                      <strong>{labels[i]}</strong>
                      {day === today && (
                        <span className="today-label">오늘</span>
                      )}
                      <button
                        className="day-add"
                        aria-label={`${labels[i]}요일 블록 추가`}
                        onClick={() => openPanel({ kind: "record", date: day })}
                      >
                        +
                      </button>
                    </div>
                    <div className="weekday-meta">
                      <span className="weekday-date">
                        {Number(day.slice(5, 7))}월 {Number(day.slice(8))}일
                      </span>
                      <span
                        className="day-duration"
                        aria-label={`${labels[i]}요일 완료 ${dayProgress.completed}분 / 계획 ${dayProgress.total}분`}
                        title={`완료 ${dayProgress.completed}분 / 계획 ${dayProgress.total}분`}
                      >
                        {dayProgress.completed}분/{dayProgress.total}분
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="board-scroll" ref={boardRef}>
              <div className="weekday-columns">
                {days.map((day, i) => {
                  const dayBlocks = data.blocks
                    .filter((b) => b.date === day)
                    .sort((a, b) => a.order - b.order);
                  const drop = drag?.drop?.date === day ? drag.drop : null;
                  const sourceId = drag?.item.block?.id;
                  // Keep the source mounted and the other blocks stationary.
                  const before = drop
                    ? dayBlocks.filter((block) => block.id !== sourceId)[
                        drop.index
                      ]
                    : undefined;
                  return (
                    <section
                      className={`day-column ${day < today ? "past-day" : ""} ${drop ? "drop-column" : ""}`}
                      data-drop-date={day}
                      aria-label={`${labels[i]}요일 할 일`}
                      key={day}
                    >
                      {dayBlocks.map((block) => (
                        <div
                          key={block.id}
                          className={`block-position${block.id === sourceId ? " drag-source" : ""}${block.id === before?.id ? " drop-before" : ""}`}
                        >
                          <Block
                            block={block}
                            now={data.now}
                            busy={data.busy}
                            canStart={isCurrent && day === today}
                            expanded={expandedId === block.id}
                            color={subjectColor(block, data.subjects)}
                            onClick={() => clickBlock(block)}
                            onPointerDown={(e) => beginDrag(e, { block })}
                            onCommand={(command) =>
                              void perform(block, command)
                            }
                            onOptions={() =>
                              openPanel({ kind: "options", block })
                            }
                          />
                        </div>
                      ))}
                      {drop && !before && (
                        <div className="drop-at-end" aria-hidden="true" />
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
            aria-valuemin={0}
            aria-valuemax={50}
            aria-valuenow={Math.round(ratio * 100)}
            tabIndex={0}
            data-tray-drop
            onPointerDown={resize}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (
                !["ArrowUp", "ArrowDown", "Home", "End", "Enter", " "].includes(
                  e.key,
                )
              )
                return;
              e.preventDefault();
              if (e.key === "Home") changeTray(null);
              else if (e.key === "End") changeTray(0);
              else if (["Enter", " "].includes(e.key)) toggleTray();
              else if (e.key === "ArrowUp")
                changeTray(
                  trayCollapsed
                    ? (lastOpenRatio.current ?? automaticRatio)
                    : Math.min(0.5, ratio + 0.02),
                );
              else changeTray(ratio <= 1 / 3 + 0.02 ? 0 : ratio - 0.02);
            }}
          >
            <span />
            <button
              className="tray-toggle"
              onClick={() => {
                if (!resizeMoved.current) toggleTray();
                resizeMoved.current = false;
              }}
              aria-expanded={!trayCollapsed}
              aria-controls="weekly-task-tray"
            >
              {trayCollapsed ? "할 일 보관함 열기 ▴" : "보관함 접기 ▾"}
            </button>
          </div>
          <section
            id="weekly-task-tray"
            hidden={trayCollapsed}
            className={`task-tray ${drag?.drop?.date === null ? "return-highlight" : ""}`}
            ref={trayRef}
            data-tray-drop
            aria-label="이번 주 할 일 보관함"
          >
            <header className="tray-header">
              <h2>할 일 보관함</h2>
              {trayRatio !== null && (
                <button onClick={() => changeTray(null)}>높이 자동</button>
              )}
            </header>
            <div className="tray-grid">
              {data.activities.map((activity) => {
                const placed = data.blocks.filter(
                  (block) => block.activityId === activity.id,
                ).length;
                const target =
                  data.week >= currentWeek(data.now)
                    ? activity.count
                    : data.goals.find((goal) => goal.activityId === activity.id)
                        ?.count;
                const left = target === undefined ? undefined : target - placed;
                return (
                  <div className="supply-entry" key={activity.id}>
                    <div
                      className="task-block supply-block"
                      style={
                        {
                          "--block-color": subjectColor(
                            activity,
                            data.subjects,
                          ),
                          height: supplyBlockHeight(),
                        } as CSSProperties
                      }
                      onPointerDown={(event) => beginDrag(event, { activity })}
                      role="button"
                      tabIndex={0}
                      aria-label={`${activity.name} 요일에 놓기`}
                      aria-disabled={data.busy}
                      onClick={() => {
                        if (ignoreClick.current) {
                          ignoreClick.current = false;
                          return;
                        }
                        if (!data.busy) openPicker({ activity });
                      }}
                      onKeyDown={(event) => {
                        if (["Enter", " "].includes(event.key)) {
                          event.preventDefault();
                          if (!data.busy) openPicker({ activity });
                        }
                      }}
                    >
                      <span
                        className={`count-badge ${left !== undefined && left < 0 ? "over" : ""}`}
                        title={
                          target === undefined
                            ? `${placed}회 배치`
                            : `${placed}회 배치 / 목표 ${target}회`
                        }
                        aria-label={
                          left === undefined
                            ? `${placed}회 배치`
                            : left < 0
                              ? `${-left}회 초과 배치`
                              : `남은 ${left}회`
                        }
                      >
                        {left === undefined
                          ? `${placed}회 배치`
                          : left < 0
                            ? `+${-left}회`
                            : `${left}회`}
                      </span>
                      <strong title={activity.name}>{activity.name}</strong>
                      <span className="block-minutes">
                        {activity.minutes}분
                      </span>
                    </div>
                    <button
                      className="supply-edit"
                      aria-label={`${activity.name} 기본 설정 편집`}
                      onClick={() => openPanel({ kind: "activity", activity })}
                    >
                      ⋯
                    </button>
                  </div>
                );
              })}
              {!data.activities.length && (
                <div className="tray-empty">
                  <button
                    className="solid-button"
                    onClick={() => openPanel({ kind: "activity" })}
                  >
                    첫 할 일 만들기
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
              "--block-color": subjectColor(
                drag.item.activity ?? drag.item.block,
                data.subjects,
              ),
              width: drag.width,
              height: supplyBlockHeight(),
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
          {data.error && (
            <p className="board-dialog-error" role="alert">
              {data.error}
            </p>
          )}
          <p>놓을 요일을 골라 주세요.</p>
          <div>
            {days.map((day, index) => (
              <button
                type="button"
                key={day}
                className="soft-button"
                disabled={data.busy}
                onClick={() => void applyPlacement(day)}
              >
                {labels[index]}
                <small>{Number(day.slice(8))}일</small>
              </button>
            ))}
          </div>
          <form
            className="picker-date"
            onSubmit={(event) => {
              event.preventDefault();
              void applyPlacement(pickerDate);
            }}
          >
            <label>
              다른 날짜
              <input
                type="date"
                value={pickerDate}
                onChange={(event) => setPickerDate(event.target.value)}
                required
              />
            </label>
            <button className="soft-button" disabled={data.busy}>
              이 날짜에 놓기
            </button>
          </form>
          {picker.block && canReturnBlock(picker.block) && (
            <button
              className="return-button"
              disabled={data.busy}
              onClick={() => void applyPlacement(null)}
            >
              보관함으로 돌려놓기
            </button>
          )}
          <button className="picker-close" onClick={() => setPicker(null)}>
            닫기
          </button>
        </dialog>
      )}
      {panel?.kind === "activity" && (
        <ActivityEditor
          activity={panel.activity}
          subjects={data.subjects}
          error={data.error}
          busy={data.busy}
          act={data.act}
          close={() => setPanel(null)}
        />
      )}
      {panel?.kind === "record" && (
        <RecordEditor
          block={panel.block}
          date={panel.date}
          now={data.now}
          activities={data.activities}
          subjects={data.subjects}
          error={data.error}
          busy={data.busy}
          act={data.act}
          close={() => setPanel(null)}
        />
      )}
      {panel?.kind === "subjects" && (
        <SubjectsEditor
          subjects={data.subjects}
          error={data.error}
          busy={data.busy}
          act={data.act}
          close={() => setPanel(null)}
          clearError={() => data.setError("")}
        />
      )}
      {panel?.kind === "statistics" && (
        <WeekStatistics
          period={`${dateLabel(data.week)} – ${dateLabel(days[6])}`}
          blocks={data.blocks}
          subjects={data.subjects}
          close={() => setPanel(null)}
        />
      )}
      {panel?.kind === "options" && (
        <BoardDialog title={panel.block.name} close={() => setPanel(null)}>
          <div className="block-menu-actions">
            <button
              className="soft-button"
              onClick={() =>
                openPanel({
                  kind: "record",
                  block: panel.block,
                  date: panel.block.date,
                })
              }
            >
              기록 편집
            </button>
            <button
              className="soft-button"
              onClick={() => {
                openPicker({ block: panel.block });
                setPanel(null);
              }}
            >
              날짜 이동
            </button>
            {panel.block.date === today &&
              ["RUNNING", "PAUSED"].includes(panel.block.state) && (
                <button
                  className="return-button"
                  onClick={() => {
                    setResetId(panel.block.id);
                    setPanel(null);
                  }}
                >
                  시작 취소
                </button>
              )}
            <button
              className="danger-button"
              onClick={() => openPanel({ kind: "delete", block: panel.block })}
            >
              블록 삭제
            </button>
          </div>
        </BoardDialog>
      )}
      {panel?.kind === "delete" && (
        <ConfirmDialog
          title="블록을 삭제할까요?"
          action="삭제"
          destructive
          busy={data.busy}
          error={data.error}
          cancel={() => setPanel(null)}
          confirm={async () => {
            const { id, name } = panel.block;
            if (!(await data.act(() => deleteBlock(id)))) return;
            if (undoId === id) setUndoId(null);
            if (expandedId === id) setFocusedId(null);
            setAnnouncement(`${name} 블록을 삭제했어요.`);
            setPanel(null);
          }}
        >
          <p>
            {dateLabel(panel.block.date)}의 ‘{panel.block.name}’ 배치를 지워요.
          </p>
          {panel.block.startedAt !== null && (
            <p>이 블록의 수행 기록도 삭제돼요.</p>
          )}
        </ConfirmDialog>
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
      {resetBlock && (
        <ConfirmDialog
          title="시작 전으로 되돌릴까요?"
          action="시작 취소"
          destructive
          cancel={() => setResetId(null)}
          confirm={() => {
            if (!data.busy) void perform(resetBlock, "RESET");
          }}
        >
          <p>
            누적 수행시간 {clock(activeTime(resetBlock, data.now))}을 지워요.
          </p>
          <p>요일 배치와 주간 횟수는 그대로 유지됩니다.</p>
        </ConfirmDialog>
      )}
      <Feedback
        error={panel || picker ? "" : data.error}
        dismiss={() => data.setError("")}
      />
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
  color,
  expanded,
  onClick,
  onPointerDown,
  onCommand,
  onOptions,
}: {
  block: WeeklyBlock;
  now: number;
  busy: boolean;
  canStart: boolean;
  color: string;
  expanded: boolean;
  onClick: () => void;
  onPointerDown: (e: ReactPointerEvent) => void;
  onCommand: (command: "START" | "PAUSE" | "COMPLETE") => void;
  onOptions: () => void;
}) {
  const duration = activeTime(block, now);
  const difference = Math.floor(duration / 1000) * 1000 - block.minutes * 60000;
  const overtime = difference > 0 && block.startedAt !== null;
  const interactive = canStart && !["DONE", "MISSED"].includes(block.state);
  const active = ["RUNNING", "PAUSED"].includes(block.state);
  const height = Math.max(
    expanded ? 128 : overtime ? 64 : 48,
    blockHeight(block.minutes),
  );
  return (
    <article
      data-block-id={block.id}
      className={`placed-block state-${block.state.toLowerCase()} ${overtime ? "has-overtime" : ""} ${expanded ? "is-expanded" : "is-compact"}`}
      aria-label={`${block.name} ${block.minutes}분 ${block.state === "DONE" ? "완료" : block.state === "RUNNING" ? "진행 중" : block.state === "PAUSED" ? "정지" : block.state === "MISSED" ? "미완료" : "시작 전"}`}
      style={{ "--block-color": color, height } as CSSProperties}
    >
      <div
        className="task-block block-body"
        onPointerDown={onPointerDown}
        onClick={onClick}
      >
        {interactive && (
          <button
            className="block-start-hit"
            disabled={busy}
            aria-expanded={expanded}
            aria-label={`${block.name} ${block.state === "PLANNED" ? "시작" : "타이머 펼치기"}`}
          />
        )}
        <div className="block-title-row">
          {block.state === "DONE" && (
            <span className="completion-seal">
              <ControlIcon kind="check" />
            </span>
          )}
          <strong title={block.name}>{block.name}</strong>
          <button
            className="move-block"
            aria-label={`${block.name} 더 보기`}
            disabled={busy}
            onClick={(event) => {
              event.stopPropagation();
              onOptions();
            }}
          >
            ⋯
          </button>
        </div>
        <div className="block-metrics">
          {block.startedAt === null ? (
            <span className="block-minutes">{block.minutes}분</span>
          ) : (
            <>
              <span className="block-clock" aria-label="누적 수행시간">
                {clock(duration)}
              </span>
              {block.state !== "DONE" && (
                <span className="goal-inline">/ {block.minutes}분</span>
              )}
            </>
          )}
          {block.state === "MISSED" && (
            <span className="missed-label">미완료</span>
          )}
          {block.state === "DONE" && difference < 0 && (
            <span className="saved-time" aria-label="세이브 시간">
              −{clock(-difference)}
            </span>
          )}
        </div>
        {expanded && interactive && active && (
          <div className="timer-actions">
            <button
              className={`transport-button ${block.state === "RUNNING" ? "is-playing" : ""}`}
              disabled={busy}
              aria-label={`${block.name} ${block.state === "RUNNING" ? "일시정지" : "이어 하기"}`}
              onClick={(e) => {
                e.stopPropagation();
                onCommand(block.state === "RUNNING" ? "PAUSE" : "START");
              }}
            >
              <ControlIcon
                kind={block.state === "RUNNING" ? "pause" : "play"}
              />
            </button>
            <button
              className="complete-button"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                onCommand("COMPLETE");
              }}
            >
              <ControlIcon kind="check" />
              <span>완료</span>
            </button>
          </div>
        )}
        {block.state === "MISSED" && expanded && (
          <span className="planned-summary">미완료</span>
        )}
      </div>
      {overtime && (
        <div className="overtime-segment" aria-label="추가 수행시간">
          +{clock(difference)}
        </div>
      )}
    </article>
  );
}

function ControlIcon({ kind }: { kind: "play" | "pause" | "check" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      {kind === "play" ? (
        <path d="M8 5.5v13l11-6.5Z" fill="currentColor" />
      ) : kind === "pause" ? (
        <>
          <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
          <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
        </>
      ) : (
        <path
          d="m5 12 4 4L19 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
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
      <h2>{isCurrent ? "오늘 완료" : "선택한 주"}</h2>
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
              : "다른 주를 보는 중"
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
