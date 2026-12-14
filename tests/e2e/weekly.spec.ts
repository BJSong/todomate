import { test, expect, type Page } from "@playwright/test";
const monday = new Date("2026-12-07T09:00:00+09:00");
async function addActivity(
  page: Page,
  name: string,
  minutes: number,
  count = 3,
) {
  await page.getByRole("button", { name: "할 일 추가", exact: true }).click();
  await page.getByLabel("할 일 이름", { exact: true }).fill(name);
  await page.getByLabel("목표시간 (분)", { exact: true }).fill(String(minutes));
  await page.getByLabel("주간 목표 (회)", { exact: true }).fill(String(count));
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "저장했어요" }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "닫기", exact: true })
    .click();
}
async function place(page: Page, name: string, weekday = "월") {
  await page
    .getByRole("button", { name: `${name} 요일에 놓기`, exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: new RegExp(`^${weekday}`) })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: monday });
});

test("board setup, early finish, overtime, undo, timer restoration and target-based completion", async ({
  page,
}) => {
  await page.goto("/tablet");
  await addActivity(page, "독서", 30);
  await addActivity(page, "운동", 40);

  await place(page, "독서");
  await place(page, "운동");
  await expect(page.locator(".is-today .day-duration")).toHaveText("0분/70분");
  await expect(
    page.locator(".weekday-heading").nth(1).locator(".day-duration"),
  ).toHaveText("0분/0분");
  const reading = page
    .locator("article.placed-block")
    .filter({ hasText: "독서" });
  const exercise = page
    .locator("article.placed-block")
    .filter({ hasText: "운동" });
  await reading.getByRole("button", { name: "독서 시작", exact: true }).click();
  await page.clock.fastForward(20 * 60000);
  await expect(reading.getByLabel("누적 수행시간")).toHaveText("20:00");
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "0",
  );
  await reading.getByRole("button", { name: "완료", exact: true }).click();
  await expect(reading.getByLabel("세이브 시간")).toHaveText("−10:00");
  await expect(page.locator(".is-today .day-duration")).toHaveText("30분/70분");
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "43",
  );
  await page.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(reading).toHaveClass(/state-paused/);
  await expect(page.locator(".is-today .day-duration")).toHaveText("0분/70분");
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "0",
  );
  await reading.getByRole("button", { name: "완료", exact: true }).click();
  await exercise
    .getByRole("button", { name: "운동 시작", exact: true })
    .click();
  await page.clock.fastForward(45 * 60000);
  await expect(exercise.getByLabel("추가 수행시간")).toHaveText("+05:00");
  await expect
    .poll(async () => Math.round((await exercise.boundingBox())!.height))
    .toBe(128);
  await page.reload();
  await expect(exercise.getByLabel("누적 수행시간")).toHaveText("45:00");
  await exercise.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "100",
  );
  await page.reload();
  await expect(page.locator(".state-done")).toHaveCount(2);
  await expect(page.locator(".is-today .day-duration")).toHaveText("70분/70분");
  await expect(reading.locator(".completion-seal")).toBeVisible();
  await expect(reading).toHaveCSS("height", "72px");
  await expect(exercise.getByLabel("추가 수행시간")).toHaveText("+05:00");
  await page.screenshot({
    path: "output/playwright/weekly-completed.png",
    fullPage: true,
    animations: "disabled",
  });
});

test("weekly goals are advisory and template changes preserve existing blocks", async ({
  page,
}) => {
  await page.goto("/tablet");
  await addActivity(page, "독서", 20, 1);
  await place(page, "독서");
  await place(page, "독서", "화");
  await expect(page.locator(".supply-block .count-badge")).toHaveText("+1회");
  await page
    .getByRole("region", { name: "화요일 할 일" })
    .getByRole("button", { name: "독서 더 보기" })
    .click();
  await page.getByRole("button", { name: "날짜 이동", exact: true }).click();
  await page.getByRole("button", { name: "보관함으로 돌려놓기" }).click();
  await expect(page.locator(".supply-block .count-badge")).toHaveText("0회");
  await page
    .getByRole("button", { name: "독서 기본 설정 편집", exact: true })
    .click();
  await page.getByLabel("할 일 이름").fill("책 읽기");
  await page.getByLabel("목표시간 (분)").fill("35");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "저장했어요" }),
  ).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "닫기", exact: true })
    .click();
  await place(page, "책 읽기", "수");
  await expect(
    page.getByRole("region", { name: "월요일 할 일" }),
  ).toContainText("독서");
  await expect(
    page.getByRole("region", { name: "월요일 할 일" }),
  ).toContainText("20분");
  await expect(
    page.getByRole("region", { name: "수요일 할 일" }),
  ).toContainText("35분");
  await page.getByRole("button", { name: "책 읽기 기본 설정 편집" }).click();
  await page.getByRole("button", { name: "보관함에서 숨기기" }).click();
  await expect(page.locator(".supply-block")).toHaveCount(0);
  await expect(page.locator(".placed-block")).toHaveCount(2);
});

test("switching blocks pauses previous time, manual pauses do not auto-resume", async ({
  page,
}) => {
  await page.goto("/tablet");
  await addActivity(page, "독서", 20);
  await addActivity(page, "수학", 30);
  await page.goto("/tablet");
  await place(page, "독서");
  await place(page, "수학");
  const reading = page.locator(".placed-block").filter({ hasText: "독서" });
  const math = page.locator(".placed-block").filter({ hasText: "수학" });
  await reading.getByRole("button", { name: "독서 시작", exact: true }).click();
  await page.clock.fastForward(5 * 60000);
  await math.getByRole("button", { name: "수학 시작", exact: true }).click();
  await page.clock.fastForward(11 * 60000);
  await expect(reading.getByLabel("누적 수행시간")).toHaveText("05:00");
  await expect(math.getByLabel("누적 수행시간")).toHaveText("11:00");
  await math.getByRole("button", { name: "수학 일시정지" }).click();
  await page.clock.fastForward(11 * 60000);
  await expect(math.getByLabel("누적 수행시간")).toHaveText("11:00");
  await page.reload();
  await reading
    .getByRole("button", { name: "독서 타이머 펼치기", exact: true })
    .click();
  await reading
    .getByRole("button", { name: "독서 이어 하기", exact: true })
    .click();
  await page.clock.fastForward(60000);
  await expect(reading.getByLabel("누적 수행시간")).toHaveText("06:00");
  await expect(page.locator(".state-running")).toHaveCount(1);
});

test("seven columns, compact equal blocks, full-height gauge and editing layout at tablet sizes", async ({
  page,
}) => {
  await page.goto("/tablet");
  for (const [name, minutes] of [
    ["영어", 15],
    ["독서", 20],
    ["그림", 25],
    ["수학", 30],
    ["운동", 40],
  ] as const)
    await addActivity(page, name, minutes);
  await page.goto("/tablet");
  await place(page, "독서");
  await place(page, "운동");
  await place(page, "수학", "화");
  await place(page, "영어", "수");
  await place(page, "그림", "금");
  for (const size of [
    { width: 1280, height: 800 },
    { width: 1024, height: 600 },
  ]) {
    await page.setViewportSize(size);
    await expect(page.locator(".weekday-heading")).toHaveCount(7);
    await expect(
      page.getByRole("button", { name: "전체 화면", exact: true }),
    ).toBeInViewport();
    const headingBoxes = await page
      .locator(".weekday-heading")
      .evaluateAll((elements) =>
        elements.map((el) => ({
          left: el.getBoundingClientRect().left,
          right: el.getBoundingClientRect().right,
        })),
      );
    const gauge = await page.locator(".progress-sidebar").boundingBox();
    expect(headingBoxes[6].right).toBeLessThanOrEqual(gauge!.x);
    expect(gauge!.height).toBe(size.height);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const heights = await page
      .locator(".supply-block")
      .evaluateAll((elements) =>
        elements.map(
          (el) => Math.round(el.getBoundingClientRect().height * 100) / 100,
        ),
      );
    expect(heights).toEqual([84, 84, 84, 84, 84]);
    expect(
      await page
        .locator(".placed-block")
        .evaluateAll((elements) =>
          elements.map(
            (el) => Math.round(el.getBoundingClientRect().height * 100) / 100,
          ),
        ),
    ).toEqual([61, 83, 72, 56, 67]);
    await page.screenshot({
      path: `output/playwright/weekly-board-${size.width}.png`,
      fullPage: true,
      animations: "disabled",
    });
    await page
      .getByRole("button", { name: "수학 기본 설정 편집", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "저장", exact: true }),
    ).toBeInViewport();
    await page.screenshot({
      path: `output/playwright/weekly-editor-${size.width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "닫기", exact: true })
      .click();
  }
});

test("week rollover keeps history and future placements", async ({ page }) => {
  await page.goto("/tablet");
  await addActivity(page, "독서", 20, 1);
  await place(page, "독서");
  await page.getByRole("button", { name: "다음 주 보기" }).click();
  await place(page, "독서");
  await page.clock.setSystemTime(new Date("2026-12-14T09:00:00+09:00"));
  await page.reload();
  await expect(page.locator(".placed-block")).toHaveCount(1);
  await expect(page.locator(".count-badge")).toHaveText("0회");
  await page.getByRole("button", { name: "지난주 보기" }).click();
  await expect(page.locator(".placed-block")).toContainText("미완료");
});

test("long-press dragging places and returns a block without starting the timer", async ({
  page,
}) => {
  // Real clock so the hold threshold advances independently of pointer events.
  await page.clock.resume();
  await page.goto("/tablet");
  await addActivity(page, "독서", 20, 3);
  await page.goto("/tablet");
  const supply = await page.locator(".supply-block").boundingBox();
  const target = await page
    .locator("[data-drop-date='2026-12-08']")
    .boundingBox();
  await page.mouse.move(supply!.x + 25, supply!.y + 45);
  await page.mouse.down();
  await expect(page.locator(".drag-ghost")).toBeVisible();
  await page.mouse.move(target!.x + target!.width / 2, target!.y + 40, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(
    page.getByRole("region", { name: "화요일 할 일" }).locator(".placed-block"),
  ).toHaveCount(1);
  await expect(page.locator(".state-running")).toHaveCount(0);
  await expect(page.locator(".supply-block .count-badge")).toHaveText("2회");
  const placed = await page.locator(".placed-block .block-body").boundingBox();
  const tray = await page.locator(".tray-header").boundingBox();
  await page.mouse.move(placed!.x + 20, placed!.y + 45);
  await page.mouse.down();
  await expect(page.locator(".drag-ghost")).toBeVisible();
  await page.mouse.move(tray!.x + 100, tray!.y + 15, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".placed-block")).toHaveCount(0);
  await expect(page.locator(".supply-block .count-badge")).toHaveText("3회");
});

test("touch long-press places a block and separator size persists", async ({
  page,
}) => {
  await page.clock.resume();
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto("/tablet");
  await addActivity(page, "독서", 20, 3);
  await page.goto("/tablet");
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });
  const supply = (await page.locator(".supply-block").boundingBox())!;
  const target = (await page
    .locator("[data-drop-date='2026-12-08']")
    .boundingBox())!;
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: supply.x + 30, y: supply.y + 50 }],
  });
  await expect(page.locator(".drag-ghost")).toBeVisible();
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: target.x + target.width / 2, y: target.y + 40 }],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await expect(
    page.getByRole("region", { name: "화요일 할 일" }).locator(".placed-block"),
  ).toHaveCount(1);
  await expect(page.locator(".count-badge")).toHaveText("2회");
  const separator = page.getByRole("separator");
  await separator.focus();
  await page.keyboard.press("ArrowUp");
  const height = await separator.getAttribute("aria-valuenow");
  await page.reload();
  await expect(separator).toHaveAttribute("aria-valuenow", height!);
});

test("touch dragging reorders blocks within a day and saves their order", async ({
  page,
}) => {
  await page.clock.resume();
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto("/tablet");
  await addActivity(page, "독서", 15);
  await addActivity(page, "수학", 30);
  await addActivity(page, "운동", 20);
  await place(page, "독서");
  await place(page, "수학");
  await place(page, "운동");
  await page.getByRole("button", { name: /보관함 접기/ }).click();

  const blocks = page
    .getByRole("region", { name: "월요일 할 일" })
    .getByRole("article");
  const names = blocks.locator(".block-title-row strong");
  const client = await page.context().newCDPSession(page);
  await client.send("Emulation.setTouchEmulationEnabled", {
    enabled: true,
    maxTouchPoints: 1,
  });

  async function dragWithinDay(from: number, to: number, fraction: number) {
    const source = (await blocks.nth(from).boundingBox())!;
    const target = (await blocks.nth(to).boundingBox())!;
    const x = source.x + source.width / 2;
    const startY = source.y + source.height / 2;
    const endY = target.y + target.height * fraction;
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y: startY }],
    });
    await expect(page.locator(".drag-ghost")).toBeVisible();
    for (const progress of [0.3, 0.6, 0.9, 1]) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: startY + (endY - startY) * progress }],
      });
    }
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }

  await expect(names).toHaveText(["독서", "수학", "운동"]);
  await dragWithinDay(0, 1, 0.8);
  await expect(names).toHaveText(["수학", "독서", "운동"]);
  await dragWithinDay(2, 0, 0.2);
  await expect(names).toHaveText(["운동", "수학", "독서"]);
  await expect(page.locator(".state-running")).toHaveCount(0);
  await page.reload();
  await expect(names).toHaveText(["운동", "수학", "독서"]);
});

test("body taps only open timers and transport buttons pause and resume", async ({
  page,
}) => {
  await page.goto("/tablet");
  await addActivity(page, "독서", 20);
  await page.goto("/tablet");
  await place(page, "독서");
  const block = page.locator(".placed-block");
  await block.getByRole("button", { name: "독서 시작", exact: true }).click();
  await expect(block.locator(".transport-button.is-playing svg")).toBeVisible();
  await page.clock.fastForward(60000);
  await block
    .getByRole("button", { name: "독서 타이머 펼치기", exact: true })
    .click();
  await expect(block).toHaveClass(/state-running/);
  await block
    .getByRole("button", { name: "독서 일시정지", exact: true })
    .click();
  await expect(block).toHaveClass(/state-paused/);
  const time = await block.getByLabel("누적 수행시간").textContent();
  await page.clock.fastForward(60000);
  await expect(block.getByLabel("누적 수행시간")).toHaveText(time!);
  await block
    .getByRole("button", { name: "독서 이어 하기", exact: true })
    .click();
  await expect(block).toHaveClass(/state-running/);
  expect((await block.boundingBox())!.height).toBe(128);
  await page.screenshot({
    path: "output/playwright/weekly-timer-controls.png",
    animations: "disabled",
  });
});

test("new saves reset to one repetition while editing stays on the selected activity", async ({
  page,
}) => {
  await page.goto("/parent");
  await expect(page).toHaveURL(/\/tablet$/);
  await page.getByRole("button", { name: "할 일 추가", exact: true }).click();
  await expect(page.getByLabel("주간 목표 (회)")).toHaveValue("1");
  await page.getByLabel("할 일 이름").fill("독서");
  await page.getByLabel("주간 목표 (회)").fill("3");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByLabel("할 일 이름")).toHaveValue("");
  await expect(page.getByLabel("주간 목표 (회)")).toHaveValue("1");
  await expect(page.getByLabel("할 일 이름")).toBeFocused();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "닫기", exact: true })
    .click();
  await page.getByRole("button", { name: "독서 기본 설정 편집" }).click();
  await page.getByLabel("목표시간 (분)").fill("30");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "저장했어요" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "기본 할 일 편집", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("할 일 이름")).toHaveValue("독서");
});

test("supply tray fully folds, remembers its height, and can be dragged open", async ({
  page,
}) => {
  await page.clock.resume();
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto("/tablet");
  await addActivity(page, "독서", 20, 8);
  await page.goto("/tablet");
  await expect(page.locator(".supply-block button")).toHaveCount(0);
  await expect(page.locator(".supply-block")).toHaveText(/8회독서20분/);
  for (let i = 0; i < 8; i++) await place(page, "독서");
  const oldHeight = (await page.locator(".board-scroll").boundingBox())!.height;
  const gauge = (await page.locator(".progress-sidebar").boundingBox())!.height;
  await page.getByRole("button", { name: "보관함 접기" }).click();
  await expect(
    page.getByRole("region", { name: "이번 주 할 일 보관함" }),
  ).toBeHidden();
  expect(
    (await page.locator(".board-scroll").boundingBox())!.height,
  ).toBeGreaterThan(oldHeight + 100);
  expect((await page.locator(".progress-sidebar").boundingBox())!.height).toBe(
    gauge,
  );
  await page.screenshot({
    path: "output/playwright/weekly-folded-eight.png",
    animations: "disabled",
  });
  await page.reload();
  await expect(
    page.getByRole("button", { name: "할 일 보관함 열기 ▴", exact: true }),
  ).toBeVisible();
  const handle = (await page
    .getByRole("button", { name: "할 일 보관함 열기 ▴", exact: true })
    .boundingBox())!;
  await page.mouse.move(
    handle.x + handle.width / 2,
    handle.y + handle.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, 340, { steps: 8 });
  await page.mouse.up();
  await expect(
    page.getByRole("region", { name: "이번 주 할 일 보관함" }),
  ).toBeVisible();
  const separator = page.getByRole("separator");
  const height = await separator.getAttribute("aria-valuenow");
  await page.getByRole("button", { name: "보관함 접기" }).click();
  await page
    .getByRole("button", { name: "할 일 보관함 열기 ▴", exact: true })
    .click();
  await expect(separator).toHaveAttribute("aria-valuenow", height!);
  const line = (await separator.boundingBox())!;
  await page.mouse.move(line.x + 20, line.y + line.height / 2);
  await page.mouse.down();
  await page.mouse.move(line.x + 20, 598, { steps: 8 });
  await page.mouse.up();
  await expect(
    page.getByRole("region", { name: "이번 주 할 일 보관함" }),
  ).toBeHidden();
});

test("selected timers expand, reset requires confirmation, and reset blocks can move again", async ({
  page,
}) => {
  await page.goto("/tablet");
  await addActivity(page, "독서", 20);
  await addActivity(page, "수학", 30);
  await page.goto("/tablet");
  await place(page, "독서");
  await place(page, "수학");
  const reading = page.locator(".placed-block").filter({ hasText: "독서" });
  const math = page.locator(".placed-block").filter({ hasText: "수학" });
  expect(Math.round((await reading.boundingBox())!.height)).toBe(61);
  expect(Math.round((await math.boundingBox())!.height)).toBe(72);
  await reading.getByRole("button", { name: "독서 시작", exact: true }).click();
  await page.clock.fastForward(60000);
  await math.getByRole("button", { name: "수학 시작", exact: true }).click();
  await expect(reading).toHaveClass(/is-compact/);
  await expect(page.locator(".is-expanded")).toHaveCount(1);
  await reading
    .getByRole("button", { name: "독서 타이머 펼치기", exact: true })
    .click();
  await expect(reading).toHaveClass(/state-paused/);
  await expect(math).toHaveClass(/state-running/);
  await reading.getByLabel("독서 더 보기").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "시작 취소", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("누적 수행시간");
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(reading.getByLabel("누적 수행시간")).toHaveText("01:00");
  await reading.getByLabel("독서 더 보기").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "시작 취소", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "시작 취소", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(reading).toHaveClass(/state-planned/);
  await expect(reading.getByLabel("누적 수행시간")).toHaveCount(0);
  await expect(
    page
      .locator(".supply-block")
      .filter({ hasText: "독서" })
      .locator(".count-badge"),
  ).toHaveText("2회");
  await reading.getByLabel("독서 더 보기").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "날짜 이동", exact: true })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: /^화/ }).click();
  await expect(
    page.getByRole("region", { name: "화요일 할 일" }),
  ).toContainText("독서");
  await expect(math).toHaveClass(/state-running/);
});

test("fullscreen toggles, follows external exits and remains available after opening and closing board tools", async ({
  page,
}) => {
  await page.goto("/tablet");
  const enter = () =>
    page.getByRole("button", { name: "전체 화면", exact: true });
  await expect(enter()).toBeEnabled();
  await enter().click();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.fullscreenElement === document.documentElement,
      ),
    )
    .toBe(true);
  await expect(
    page.getByRole("button", { name: "전체 화면 종료", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".weekday-heading")).toHaveCount(7);
  expect(
    await page
      .locator(".weekly-app")
      .evaluate(
        (el) =>
          Math.round(el.getBoundingClientRect().height) === window.innerHeight,
      ),
  ).toBe(true);
  await page
    .getByRole("button", { name: "전체 화면 종료", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
  await expect(enter()).toHaveAttribute("aria-pressed", "false");
  await enter().click();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.fullscreenElement === document.documentElement,
      ),
    )
    .toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await expect(enter()).toHaveAttribute("aria-pressed", "false");
  await enter().click();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.fullscreenElement === document.documentElement,
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "과목 관리", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "과목 관리" })).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "닫기", exact: true })
    .click();
  await page
    .getByRole("button", { name: "전체 화면 종료", exact: true })
    .click();
  await expect(enter()).toHaveAttribute("aria-pressed", "false");
});

test("fullscreen denial shows a recoverable message", async ({ page }) => {
  await page.goto("/tablet");
  const enter = page.getByRole("button", { name: "전체 화면", exact: true });
  await expect(enter).toBeEnabled();
  await page.evaluate(() => {
    document.documentElement.requestFullscreen = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await enter.click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "전체 화면으로 전환하지 못했어요" }),
  ).toContainText("전체 화면으로 전환하지 못했어요");
  await expect(enter).toBeEnabled();
  await expect(enter).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
});

test("subject registration gives feedback and can start again from edit mode", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.goto("/tablet");
  await page.getByRole("button", { name: "과목 관리", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "과목 관리" });
  const name = dialog.getByRole("textbox", { name: "과목 이름" });
  const add = dialog.getByRole("button", { name: "과목 추가", exact: true });
  await add.click();
  await expect(dialog.getByRole("alert")).toContainText("과목 이름");
  await name.fill("수학");
  await add.click();
  await expect(dialog.getByRole("status")).toHaveText("과목을 추가했어요.");
  const math = dialog.getByRole("button", { name: "수학", exact: true });
  await math.click();
  await expect(name).toHaveValue("수학");
  await dialog.getByRole("button", { name: "새 과목", exact: true }).click();
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("");
  await name.fill("과학");
  await name.press("Enter");
  await expect(math).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "과학", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "과목 관리", exact: true }).click();
  await expect(math).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "과학", exact: true }),
  ).toBeVisible();
});

test("a placed block can be deleted after confirmation without deleting its template", async ({
  page,
}) => {
  await page.goto("/tablet");
  await addActivity(page, "독서", 30, 2);
  await place(page, "독서");
  await place(page, "독서", "화");
  const block = page.getByRole("region", { name: "월요일 할 일" });
  await block.getByRole("button", { name: "독서 시작" }).click();
  await page.clock.fastForward(60_000);
  await block.getByRole("button", { name: "완료", exact: true }).click();
  const clock = block.getByLabel("누적 수행시간");
  await expect(clock).toHaveText("01:00");
  const confirmation = page.getByRole("dialog", { name: "블록을 삭제할까요?" });
  async function requestDelete() {
    await block.getByRole("button", { name: "독서 더 보기" }).click();
    await page.getByRole("button", { name: "블록 삭제", exact: true }).click();
    await expect(confirmation).toBeVisible();
  }
  await requestDelete();
  await confirmation.getByRole("button", { name: "취소", exact: true }).click();
  await expect(clock).toHaveText("01:00");
  await expect(page.locator(".count-badge")).toHaveText("0회");
  await requestDelete();
  await confirmation.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(block.getByRole("article")).toHaveCount(0);
  await expect(page.locator(".count-badge")).toHaveText("1회");
  await expect(page.locator(".is-today .day-duration")).toHaveText("0분/0분");
  await page.reload();
  await expect(
    page.getByRole("article", { name: "독서 30분 시작 전" }),
  ).toHaveCount(1);
  await expect(block.getByRole("article")).toHaveCount(0);
});

test("a past one-off can be corrected, recolored by subject, and moved to another week's statistics", async ({
  page,
}) => {
  await page.goto("/tablet");
  const dialog = page.getByRole("dialog");
  const close = () =>
    dialog.getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByRole("button", { name: "과목 관리", exact: true }).click();
  await dialog.getByLabel("과목 이름").fill("수학");
  await dialog.getByRole("button", { name: "하늘", exact: true }).click();
  await dialog.getByRole("button", { name: "과목 추가", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "수학", exact: true }),
  ).toBeVisible();
  await close();
  await page.getByRole("button", { name: "지난주 보기", exact: true }).click();
  await page
    .getByRole("button", { name: "일요일 블록 추가", exact: true })
    .click();
  await dialog.getByLabel("할 일 이름").fill("연산");
  await dialog
    .getByRole("combobox", { name: "과목", exact: true })
    .selectOption({ label: "수학" });
  await dialog.getByLabel("목표시간 (분)").fill("30");
  await dialog.getByLabel("실제 수행시간 (분)").fill("22");
  await dialog.getByLabel("완료", { exact: true }).check();
  await dialog.getByRole("button", { name: "배치", exact: true }).click();
  const block = page.getByRole("article", { name: "연산 30분 완료" });
  await expect(block).toBeVisible();
  await expect(block).toHaveCSS("--block-color", "#B9D8F5");
  await page.getByRole("button", { name: "통계", exact: true }).click();
  await expect(
    dialog.getByRole("row", { name: /수학 30분 22분 1회/ }),
  ).toBeVisible();
  await close();
  await page.getByRole("button", { name: "과목 관리", exact: true }).click();
  await dialog.getByRole("button", { name: "수학", exact: true }).click();
  await dialog.getByRole("button", { name: "민트", exact: true }).click();
  await dialog.getByRole("button", { name: "변경 저장", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "변경 저장", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "보관", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "다시 사용", exact: true }),
  ).toBeVisible();
  await close();
  await expect(block).toHaveCSS("--block-color", "#BCE3D9");
  await block.getByRole("button", { name: "연산 더 보기" }).click();
  await dialog.getByRole("button", { name: "기록 편집", exact: true }).click();
  await dialog.getByLabel("완료", { exact: true }).uncheck();
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  const incomplete = page.getByRole("article", { name: "연산 30분 미완료" });
  await expect(incomplete.getByLabel("누적 수행시간")).toHaveText("22:00");
  await page.getByRole("button", { name: "통계", exact: true }).click();
  await expect(
    dialog.getByRole("row", { name: /수학 30분 0분 0회/ }),
  ).toBeVisible();
  await close();
  await incomplete.getByRole("button", { name: "연산 더 보기" }).click();
  await dialog.getByRole("button", { name: "기록 편집", exact: true }).click();
  await dialog.getByLabel("날짜", { exact: true }).fill("2026-12-07");
  await dialog.getByLabel("완료", { exact: true }).check();
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator(".placed-block")).toHaveCount(0);
  await page.getByRole("button", { name: "이번 주", exact: true }).click();
  await expect(block.getByLabel("누적 수행시간")).toHaveText("22:00");
  await page.getByRole("button", { name: "통계", exact: true }).click();
  await expect(
    dialog.getByRole("row", { name: /수학 30분 22분 1회/ }),
  ).toBeVisible();
  await page.screenshot({
    path: "output/playwright/weekly-subject-statistics.png",
    animations: "disabled",
  });
});
