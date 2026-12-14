"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  addOneOffBlock,
  deleteActivity,
  editBlock,
  placeBlock,
  saveActivity,
  saveSubject,
  setSubjectArchived,
} from "@/data/local/weekly";
import {
  activeTime,
  clock,
  COLORS,
  subjectColor,
  subjectStatistics,
  type WeeklyActivity,
  type WeeklyBlock,
  type WeeklySubject,
} from "@/domain/weekly";

type EditorActions = {
  subjects: WeeklySubject[];
  busy: boolean;
  error: string;
  act: (work: () => Promise<unknown>) => Promise<boolean>;
  close: () => void;
};

export function BoardDialog({
  title,
  close,
  error,
  children,
}: {
  title: string;
  close: () => void;
  error?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    const trigger = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="weekly-dialog board-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="board-dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button type="button" onClick={close}>
          닫기
        </button>
      </header>
      {error && (
        <p className="board-dialog-error" role="alert">
          {error}
        </p>
      )}
      {children}
    </dialog>
  );
}

function SubjectSelect({
  subjects,
  value,
  change,
}: {
  subjects: WeeklySubject[];
  value: string;
  change: (id: string) => void;
}) {
  return (
    <label>
      과목
      <select value={value} onChange={(event) => change(event.target.value)}>
        <option value="">미분류</option>
        {subjects
          .filter((subject) => !subject.archived || subject.id === value)
          .map((subject) => (
            <option key={subject.id} value={subject.id}>
              {subject.name}
              {subject.archived ? " (보관됨)" : ""}
            </option>
          ))}
      </select>
    </label>
  );
}

function SubjectPreview({
  subjects,
  subjectId,
  fallback,
}: {
  subjects: WeeklySubject[];
  subjectId: string;
  fallback: string;
}) {
  const subject = subjects.find((item) => item.id === subjectId);
  return (
    <p className="subject-preview">
      <span style={{ background: subject?.color ?? fallback }} />
      {subject?.name ?? "미분류"}
    </p>
  );
}

export function ActivityEditor({
  activity,
  subjects,
  busy,
  error,
  act,
  close,
}: EditorActions & { activity?: WeeklyActivity }) {
  const [name, setName] = useState(activity?.name ?? "");
  const [minutes, setMinutes] = useState(String(activity?.minutes ?? 20));
  const [count, setCount] = useState(String(activity?.count ?? 1));
  const [subjectId, setSubjectId] = useState(activity?.subjectId ?? "");
  const [notice, setNotice] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const color = activity?.color ?? COLORS[0].value;
  return (
    <BoardDialog
      title={activity ? "기본 할 일 편집" : "할 일 추가"}
      close={close}
      error={error}
    >
      <form
        className="board-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const ok = await act(() =>
            saveActivity(
              {
                name,
                minutes: Number(minutes),
                count: Number(count),
                color,
                subjectId: subjectId || null,
              },
              activity?.id,
            ),
          );
          if (!ok) return;
          setNotice("저장했어요.");
          if (!activity) {
            setName("");
            setMinutes("20");
            setCount("1");
            setSubjectId("");
            nameRef.current?.focus();
          }
        }}
      >
        <label>
          할 일 이름
          <input
            value={name}
            ref={nameRef}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={60}
            autoFocus
          />
        </label>
        <div className="board-form-row">
          <label>
            목표시간 (분)
            <input
              type="number"
              min="1"
              max="1440"
              value={minutes}
              onChange={(event) => setMinutes(event.target.value)}
              required
            />
          </label>
          <label>
            주간 목표 (회)
            <input
              type="number"
              min="1"
              max="999"
              value={count}
              onChange={(event) => setCount(event.target.value)}
              required
            />
          </label>
        </div>
        <SubjectSelect
          subjects={subjects}
          value={subjectId}
          change={setSubjectId}
        />
        <SubjectPreview
          subjects={subjects}
          subjectId={subjectId}
          fallback={color}
        />
        {activity && (
          <p className="board-form-note">
            기본 설정은 새로 배치하는 블록에 적용돼요.
          </p>
        )}
        <footer>
          <span role="status">{notice}</span>
          {activity && (
            <button
              className="return-button"
              type="button"
              disabled={busy}
              onClick={async () => {
                if (await act(() => deleteActivity(activity.id))) close();
              }}
            >
              보관함에서 숨기기
            </button>
          )}
          <button className="solid-button" disabled={busy}>
            저장
          </button>
        </footer>
      </form>
    </BoardDialog>
  );
}

export function RecordEditor({
  block,
  date,
  now,
  activities,
  subjects,
  busy,
  error,
  act,
  close,
}: EditorActions & {
  block?: WeeklyBlock;
  date: string;
  now: number;
  activities: WeeklyActivity[];
}) {
  const [name, setName] = useState(block?.name ?? "");
  const [minutes, setMinutes] = useState(String(block?.minutes ?? 20));
  const [targetDate, setTargetDate] = useState(date);
  const [subjectId, setSubjectId] = useState(block?.subjectId ?? "");
  const [template, setTemplate] = useState("");
  const [completed, setCompleted] = useState(block?.state === "DONE");
  const [initialSeconds] = useState(() =>
    block ? Math.floor(activeTime(block, now) / 1000) : 0,
  );
  const [actualMinutes, setActualMinutes] = useState(
    String(Math.floor(initialSeconds / 60)),
  );
  const [actualSeconds, setActualSeconds] = useState(
    String(initialSeconds % 60),
  );
  const [actualChanged, setActualChanged] = useState(false);
  const [revision] = useState(block?.revision);
  return (
    <BoardDialog
      title={block ? "블록 기록 편집" : "날짜에 블록 추가"}
      close={close}
      error={error}
    >
      <form
        className="board-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const input = {
            name,
            date: targetDate,
            minutes: Number(minutes),
            subjectId: subjectId || null,
            completed,
            actualMs: actualChanged
              ? (Number(actualMinutes) * 60 + Number(actualSeconds)) * 1000
              : undefined,
          };
          const ok = await act(() => {
            if (block) return editBlock(block.id, input, revision!);
            return template
              ? placeBlock(template, targetDate)
              : addOneOffBlock(input);
          });
          if (ok) close();
        }}
      >
        {!block && activities.length > 0 && (
          <label>
            추가할 할 일
            <select
              value={template}
              onChange={(event) => setTemplate(event.target.value)}
            >
              <option value="">이 날짜에만 새 블록 만들기</option>
              {activities.map((activity) => (
                <option key={activity.id} value={activity.id}>
                  {activity.name} · {activity.minutes}분
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          날짜
          <input
            type="date"
            value={targetDate}
            onChange={(event) => setTargetDate(event.target.value)}
            required
          />
        </label>
        {!template && (
          <>
            <label>
              할 일 이름
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={60}
              />
            </label>
            <div className="board-form-row">
              <label>
                목표시간 (분)
                <input
                  type="number"
                  min="1"
                  max="1440"
                  value={minutes}
                  onChange={(event) => setMinutes(event.target.value)}
                  required
                />
              </label>
              <SubjectSelect
                subjects={subjects}
                value={subjectId}
                change={setSubjectId}
              />
            </div>
            <fieldset>
              <legend>실제 수행시간</legend>
              <div className="board-form-row">
                <label>
                  실제 수행시간 (분)
                  <input
                    type="number"
                    min="0"
                    value={actualMinutes}
                    onChange={(event) => {
                      setActualMinutes(event.target.value);
                      setActualChanged(true);
                    }}
                    required
                  />
                </label>
                <label>
                  실제 수행시간 (초)
                  <input
                    type="number"
                    min="0"
                    max="59"
                    value={actualSeconds}
                    onChange={(event) => {
                      setActualSeconds(event.target.value);
                      setActualChanged(true);
                    }}
                    required
                  />
                </label>
              </div>
            </fieldset>
            <label className="board-form-check">
              <input
                type="checkbox"
                checked={completed}
                onChange={(event) => setCompleted(event.target.checked)}
              />
              완료
            </label>
            {block?.state === "RUNNING" && (
              <p className="board-form-note">
                저장할 때 타이머가 일시정지돼요.
              </p>
            )}
          </>
        )}
        <footer>
          <button className="solid-button" disabled={busy}>
            {block ? "저장" : "배치"}
          </button>
        </footer>
      </form>
    </BoardDialog>
  );
}

export function SubjectsEditor({
  subjects,
  busy,
  error,
  act,
  close,
  clearError,
}: EditorActions & { clearError: () => void }) {
  const [id, setId] = useState<string>();
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(COLORS[0].value);
  const [notice, setNotice] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  function select(subject?: WeeklySubject) {
    setId(subject?.id);
    setName(subject?.name ?? "");
    setColor(subject?.color ?? COLORS[subjects.length % COLORS.length].value);
    setNotice("");
    clearError();
    nameRef.current?.focus();
  }
  return (
    <BoardDialog title="과목 관리" close={close} error={error}>
      <form
        className="board-form"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          setNotice("");
          if (await act(() => saveSubject({ name, color }, id))) {
            select();
            setNotice(id ? "과목을 수정했어요." : "과목을 추가했어요.");
          } else {
            nameRef.current?.focus();
          }
        }}
      >
        <label>
          과목 이름
          <input
            ref={nameRef}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setNotice("");
              clearError();
            }}
            required
            maxLength={40}
            enterKeyHint="done"
          />
        </label>
        <fieldset>
          <legend>과목 색상</legend>
          <div className="subject-colors">
            {COLORS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-label={option.name}
                aria-pressed={color === option.value}
                style={{ background: option.value }}
                onClick={() => setColor(option.value)}
              >
                {color === option.value && <span aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
        </fieldset>
        <footer>
          <span role="status">{notice}</span>
          {id && (
            <button
              type="button"
              className="soft-button"
              disabled={busy}
              onClick={() => select()}
            >
              새 과목
            </button>
          )}
          <button type="submit" className="solid-button" disabled={busy}>
            {id ? "변경 저장" : "과목 추가"}
          </button>
        </footer>
      </form>
      {subjects.length > 0 && (
        <ul className="subject-list" aria-label="등록된 과목">
          {subjects.map((subject) => (
            <li key={subject.id}>
              <button
                type="button"
                aria-pressed={id === subject.id}
                disabled={busy}
                onClick={() => select(subject)}
              >
                <span
                  className="subject-dot"
                  style={{ background: subject.color }}
                />
                {subject.name}
                {subject.archived && <small>보관됨</small>}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void act(() =>
                    setSubjectArchived(subject.id, !subject.archived),
                  )
                }
              >
                {subject.archived ? "다시 사용" : "보관"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </BoardDialog>
  );
}

export function WeekStatistics({
  blocks,
  subjects,
  period,
  close,
}: {
  blocks: WeeklyBlock[];
  subjects: WeeklySubject[];
  period: string;
  close: () => void;
}) {
  const rows = subjectStatistics(blocks, subjects);
  return (
    <BoardDialog title="과목별 주간 통계" close={close}>
      <p className="stats-period">{period}</p>
      {rows.length ? (
        <table className="subject-statistics">
          <thead>
            <tr>
              <th scope="col">과목</th>
              <th scope="col">목표시간</th>
              <th scope="col">완료한 할 일의 실제 수행시간</th>
              <th scope="col">완료 횟수</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id ?? "unclassified"}>
                <th scope="row">
                  <span
                    className="subject-dot"
                    style={{
                      background: subjectColor(
                        { subjectId: row.id, color: row.color },
                        subjects,
                      ),
                    }}
                  />
                  {row.name}
                </th>
                <td>{row.target}분</td>
                <td>
                  {row.actualMs % 60000 === 0
                    ? `${row.actualMs / 60000}분`
                    : clock(row.actualMs)}
                </td>
                <td>{row.completed}회</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>이 주에는 배치한 할 일이 없어요.</p>
      )}
    </BoardDialog>
  );
}
