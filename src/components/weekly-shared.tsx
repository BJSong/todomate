"use client";

import { useEffect, useId, useRef, useState } from "react";
import { liveQuery } from "dexie";
import { db } from "@/data/local/db";
import { settleWeekly } from "@/data/local/weekly";
import { operatingDate } from "@/domain/plan";
import {
  currentWeek,
  type WeeklyActivity,
  type WeeklyBlock,
  type WeeklyGoal,
  type WeeklySubject,
} from "@/domain/weekly";

export function useWeeklyData(viewedWeek?: string) {
  const [now, setNow] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    week: string;
    activities: WeeklyActivity[];
    blocks: WeeklyBlock[];
    subjects: WeeklySubject[];
    goals: WeeklyGoal[];
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const week = viewedWeek || (now ? currentWeek(now) : "");
  useEffect(() => {
    let settling = false;
    let disposed = false;
    let lastSettledDate = "";
    const tick = () => {
      const time = Date.now();
      const date = operatingDate(time);
      setNow(time);
      if (!settling && date !== lastSettledDate) {
        settling = true;
        void settleWeekly()
          .then(() => {
            lastSettledDate = date;
          })
          .catch(() => {
            if (!disposed)
              setError(
                "기록을 열지 못했어요. 브라우저 저장 공간을 확인해 주세요.",
              );
          })
          .finally(() => {
            settling = false;
          });
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!week) return;
    const subscription = liveQuery(() =>
      db.transaction(
        "r",
        [
          db.weeklyActivities,
          db.weeklyBlocks,
          db.weeklySubjects,
          db.weeklyGoals,
        ],
        async () => ({
          week,
          activities: (await db.weeklyActivities.toArray())
            .filter((a) => !a.archived)
            .sort(
              (a, b) => (a.order ?? a.createdAt) - (b.order ?? b.createdAt),
            ),
          blocks: await db.weeklyBlocks
            .where("week")
            .equals(week)
            .sortBy("order"),
          subjects: await db.weeklySubjects.toArray(),
          goals: await db.weeklyGoals.where("week").equals(week).toArray(),
        }),
      ),
    ).subscribe({
      next: (value) => {
        setSnapshot(value);
      },
      error: () => setError("저장소를 열지 못했어요. 다시 열어 주세요."),
    });
    return () => subscription.unsubscribe();
  }, [week]);
  async function act(work: () => Promise<unknown>) {
    setError("");
    setBusy(true);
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
  return {
    now,
    activities: snapshot?.activities ?? [],
    blocks: snapshot?.week === week ? snapshot.blocks : [],
    subjects: snapshot?.subjects ?? [],
    goals: snapshot?.week === week ? snapshot.goals : [],
    ready: snapshot !== null,
    error,
    setError,
    busy,
    act,
    week,
  };
}

export function WeeklyLoading({ error }: { error: string }) {
  return (
    <main className="weekly-loading">
      <span className="loading-dot" />
      <h1>일주일을 불러오고 있어요</h1>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

export function Feedback({
  error,
  dismiss,
}: {
  error: string;
  dismiss: () => void;
}) {
  if (!error) return null;
  return (
    <div className="weekly-feedback" role="alert">
      <span>{error}</span>
      <button onClick={dismiss} aria-label="알림 닫기">
        닫기
      </button>
    </div>
  );
}

export function ConfirmDialog({
  title,
  children,
  confirm,
  cancel,
  action = "확인",
  destructive = false,
  busy = false,
  error,
}: {
  title: string;
  children: React.ReactNode;
  confirm: () => void;
  cancel: () => void;
  action?: string;
  destructive?: boolean;
  busy?: boolean;
  error?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="weekly-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) cancel();
      }}
      aria-labelledby={titleId}
    >
      <h2 id={titleId}>{title}</h2>
      <div className="dialog-copy">{children}</div>
      {error && (
        <p className="board-dialog-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button
          className="soft-button"
          disabled={busy}
          onClick={cancel}
          autoFocus
        >
          취소
        </button>
        <button
          className={destructive ? "danger-button" : "solid-button"}
          disabled={busy}
          onClick={confirm}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
