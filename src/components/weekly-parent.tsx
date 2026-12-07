"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FullscreenButton } from "./fullscreen-button";
import { saveActivity, deleteActivity } from "@/data/local/weekly";
import {
  COLORS,
  supplyBlockHeight,
  remaining,
  type WeeklyActivity,
} from "@/domain/weekly";
import {
  useWeeklyData,
  WeeklyLoading,
  Feedback,
  ConfirmDialog,
} from "./weekly-shared";

type Form = {
  id?: string;
  name: string;
  minutes: string;
  count: string;
  color: string;
};
function newForm(index = 0): Form {
  return {
    name: "",
    minutes: "20",
    count: "3",
    color: COLORS[index % COLORS.length].value,
  };
}
function editForm(a: WeeklyActivity): Form {
  return {
    id: a.id,
    name: a.name,
    minutes: String(a.minutes),
    count: String(a.count),
    color: a.color,
  };
}

export function WeeklyParent() {
  const data = useWeeklyData();
  const router = useRouter();
  const [form, setForm] = useState<Form>(newForm());
  const [saved, setSaved] = useState<Form>(newForm());
  const [pending, setPending] = useState<(() => void) | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  function guard(work: () => void) {
    if (dirty) setPending(() => work);
    else work();
  }
  function select(value: Form) {
    setForm(value);
    setSaved(value);
    setNotice("");
  }
  function field(key: keyof Form, value: string) {
    setForm((previous) => ({ ...previous, [key]: value }));
    setNotice("");
  }
  if (!data.ready) return <WeeklyLoading error={data.error} />;
  const selected = data.activities.find((a) => a.id === form.id);
  const planned = form.id
    ? data.blocks.filter(
        (b) => b.activityId === form.id && b.state === "PLANNED",
      ).length
    : 0;
  const assigned = form.id
    ? data.blocks.filter((b) => b.activityId === form.id).length
    : 0;
  const over = Math.max(0, assigned - (Number(form.count) || 0));
  const previewMinutes = Math.max(1, Math.min(1440, Number(form.minutes) || 1));
  return (
    <main className="parent-app">
      <header className="parent-top">
        <Link
          href="/tablet"
          onClick={(e) => {
            if (dirty) {
              e.preventDefault();
              guard(() => router.push("/tablet"));
            }
          }}
          className="back-link"
        >
          ← <span>주간 보드</span>
        </Link>
        <h1>부모 설정</h1>
        <span className="local-label">이 기기에 저장돼요</span>
        <FullscreenButton onError={data.setError} />
      </header>
      <div className="parent-workspace">
        <section className="activity-library" aria-labelledby="library-title">
          <div className="library-heading">
            <div>
              <span className="section-kicker">WEEKLY ACTIVITIES</span>
              <h2 id="library-title">
                우리 아이 할 일 <small>{data.activities.length}</small>
              </h2>
            </div>
            <button
              className="add-button"
              disabled={data.busy}
              onClick={() =>
                guard(() => select(newForm(data.activities.length)))
              }
              aria-label="할 일 추가"
            >
              +
            </button>
          </div>
          <p className="library-description">한 번 설정하면 매주 이어져요.</p>
          <div className="activity-list">
            {data.activities.map((activity) => {
              const left = remaining(activity, data.blocks, data.week);
              return (
                <button
                  key={activity.id}
                  className={`activity-row ${form.id === activity.id ? "selected" : ""}`}
                  aria-pressed={form.id === activity.id}
                  disabled={data.busy}
                  onClick={() => guard(() => select(editForm(activity)))}
                >
                  <span
                    className="activity-swatch"
                    style={{ background: activity.color }}
                  />
                  <span className="activity-summary">
                    <strong>{activity.name}</strong>
                    <span>
                      {activity.minutes}분 <i /> 주 {activity.count}회
                    </span>
                  </span>
                  <span className={left < 0 ? "list-count over" : "list-count"}>
                    {left < 0 ? `${-left}회 초과` : `${left}회 남음`}
                  </span>
                  <span className="row-chevron">›</span>
                </button>
              );
            })}
            {!data.activities.length && (
              <div className="library-empty">
                <strong>첫 할 일을 만들어 주세요</strong>
                <p>
                  아이와 함께 할 일을 정하고
                  <br />
                  이름과 시간을 입력해 보세요.
                </p>
              </div>
            )}
          </div>
          <footer className="library-foot">
            월요일마다 배치는 새로, 설정은 그대로.
            <br />
            지난주 수행 기록은 보관해요.
          </footer>
        </section>
        <section className="activity-editor" aria-labelledby="editor-title">
          <div className="editor-heading">
            <span className="section-kicker">
              {selected ? "EDIT ACTIVITY" : "NEW ACTIVITY"}
            </span>
            <h2 id="editor-title">
              {selected ? "할 일 편집" : "새 할 일 만들기"}
            </h2>
            <p>아이의 일주일에 놓을 블록을 만들어 주세요.</p>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (data.busy) return;
              const value = await (async () => {
                let result: WeeklyActivity | undefined;
                const ok = await data.act(async () => {
                  result = await saveActivity(
                    {
                      name: form.name,
                      minutes: Number(form.minutes),
                      count: Number(form.count),
                      color: form.color,
                    },
                    form.id,
                  );
                });
                return ok ? result : undefined;
              })();
              if (value) {
                select(
                  form.id
                    ? editForm(value)
                    : newForm(data.activities.length + 1),
                );
                setNotice("저장했어요. 아이의 보드에도 반영됐어요.");
                if (!form.id) nameRef.current?.focus();
              }
            }}
          >
            <div className="editor-columns">
              <div className="editor-fields">
                <label className="field-label">
                  할 일 이름
                  <input
                    name="name"
                    ref={nameRef}
                    autoComplete="off"
                    maxLength={60}
                    placeholder="예: 책 읽기"
                    value={form.name}
                    onChange={(e) => field("name", e.target.value)}
                    required
                  />
                </label>
                <div className="number-fields">
                  <label className="field-label">
                    수행시간
                    <div className="number-input">
                      <input
                        name="minutes"
                        aria-label="수행시간"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={1440}
                        step={1}
                        value={form.minutes}
                        onChange={(e) => field("minutes", e.target.value)}
                        required
                      />
                      <span>분</span>
                    </div>
                  </label>
                  <label className="field-label">
                    주간 횟수
                    <div className="number-input">
                      <input
                        name="count"
                        aria-label="주간 횟수"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={999}
                        step={1}
                        value={form.count}
                        onChange={(e) => field("count", e.target.value)}
                        required
                      />
                      <span>회</span>
                    </div>
                  </label>
                </div>
                <fieldset className="palette">
                  <legend>블록 색상</legend>
                  <div>
                    {COLORS.map((color) => (
                      <button
                        type="button"
                        key={color.value}
                        title={color.name}
                        aria-label={`${color.name} 색상`}
                        aria-pressed={form.color === color.value}
                        className={
                          form.color === color.value
                            ? "color-choice chosen"
                            : "color-choice"
                        }
                        style={{ background: color.value }}
                        onClick={() => field("color", color.value)}
                      >
                        {form.color === color.value ? "✓" : ""}
                      </button>
                    ))}
                  </div>
                </fieldset>
                {over > 0 && (
                  <p className="field-warning" role="status">
                    {over}회 초과 배치돼 있어요. 기존 블록은 유지하고 추가
                    배치만 막아요.
                  </p>
                )}
                {selected && (
                  <p className="field-note">
                    이름·시간·색상 변경은 시작 전 블록에만 반영돼요. 시작·완료한
                    기록은 그대로예요.
                  </p>
                )}
              </div>
              <aside className="block-preview-area">
                <span>블록 미리보기</span>
                <div className="preview-scroll">
                  <div
                    className="task-block preview-block"
                    style={
                      {
                        "--block-color": form.color,
                        height: supplyBlockHeight(),
                      } as CSSProperties
                    }
                  >
                    <span className="count-badge">
                      {Math.max(0, (Number(form.count) || 0) - assigned)}회
                    </span>
                    <strong>{form.name.trim() || "할 일 이름"}</strong>
                    <span className="block-minutes">{previewMinutes}분</span>
                  </div>
                </div>
                <small>시간과 관계없이 같은 크기로 보여요.</small>
              </aside>
            </div>
            <div className="editor-actions">
              {selected && (
                <button
                  type="button"
                  className="delete-link"
                  disabled={data.busy}
                  onClick={() => setDeleting(true)}
                >
                  할 일 삭제
                </button>
              )}
              <span className="save-notice" role="status">
                {notice ||
                  (dirty ? "아직 저장하지 않은 변경사항이 있어요" : "")}
              </span>
              <button
                className="solid-button"
                disabled={data.busy || (!dirty && !!selected)}
                type="submit"
              >
                {data.busy ? "저장 중…" : "저장"}
              </button>
            </div>
          </form>
        </section>
      </div>
      <Feedback error={data.error} dismiss={() => data.setError("")} />
      {pending && (
        <ConfirmDialog
          title="변경 내용을 버릴까요?"
          action="버리고 이동"
          confirm={() => {
            const work = pending;
            setPending(null);
            work();
          }}
          cancel={() => setPending(null)}
        >
          <p>아직 저장하지 않은 내용이 있어요.</p>
        </ConfirmDialog>
      )}
      {deleting && selected && (
        <ConfirmDialog
          title={`‘${selected.name}’을 삭제할까요?`}
          action="삭제"
          destructive
          cancel={() => setDeleting(false)}
          confirm={async () => {
            if (data.busy) return;
            const ok = await data.act(() => deleteActivity(selected.id));
            if (ok) {
              setDeleting(false);
              select(newForm(data.activities.length));
            }
          }}
        >
          <p>이번 주 시작 전 블록 {planned}개도 함께 삭제됩니다.</p>
          <p>시작·완료한 블록과 지난 기록은 보존합니다.</p>
        </ConfirmDialog>
      )}
    </main>
  );
}
