import { describe, expect, it } from "vitest";
import {
  transition,
  elapsed,
  MINIMUM_DURATION_MS,
  type Task,
} from "../src/domain/task";
const ready: Task = {
  id: "task",
  planId: "plan",
  childId: "child",
  title: "책 읽기",
  icon: "📖",
  status: "READY",
  minimumDurationMs: MINIMUM_DURATION_MS,
  accumulatedActiveMs: 0,
  activeSegmentStartedAt: null,
  completedAt: null,
  reflection: null,
  revision: 0,
};
describe("activity state and duration", () => {
  it("restores elapsed time from persisted state and gates completion", () => {
    const started = transition(ready, { type: "START" }, 1000);
    const restored = JSON.parse(JSON.stringify(started));
    expect(elapsed(restored, 61000)).toBe(60000);
    expect(() => transition(restored, { type: "FINISH" }, 61000)).toThrow();
    const reflecting = transition(
      restored,
      { type: "FINISH" },
      1000 + MINIMUM_DURATION_MS,
    );
    expect(reflecting.status).toBe("REFLECTING");
    const back = transition(reflecting, { type: "BACK" }, 1000000);
    expect(elapsed(back, 1000000)).toBe(MINIMUM_DURATION_MS);
    const again = transition(back, { type: "FINISH" }, 1000000);
    expect(
      transition(again, { type: "REFLECT", reflection: "HARD" }, 1001000),
    ).toMatchObject({ status: "DONE", reflection: "HARD" });
  });
  it("rejects clock reversal and illegal transitions", () => {
    expect(() =>
      transition(
        transition(ready, { type: "START" }, 1000),
        { type: "FINISH" },
        500,
      ),
    ).toThrow("시간");
    expect(() =>
      transition(ready, { type: "REFLECT", reflection: "EASY" }, 1000),
    ).toThrow();
  });
});
it("freezes for ten minutes and restores elapsed time after automatic resume", () => {
  const start = transition(ready, { type: "START" }, 1000);
  const pause = transition(start, { type: "PAUSE" }, 61000);
  expect(elapsed(pause, 61000 + 300000)).toBe(60000);
  expect(elapsed(pause, 61000 + 600000 + 120000)).toBe(180000);
  const resumed = transition(
    pause,
    { type: "RESUME" },
    61000 + 600000 + 120000,
  );
  expect(elapsed(resumed, 61000 + 600000 + 120000)).toBe(180000);
  expect(transition(resumed, { type: "BAILOUT" }, 900000)).toMatchObject({
    status: "READY",
    accumulatedActiveMs: 0,
    activeSegmentStartedAt: null,
  });
});
