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
  await page.getByLabel("수행시간", { exact: true }).fill(String(minutes));
  await page.getByLabel("주간 횟수", { exact: true }).fill(String(count));
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "저장했어요" }),
  ).toBeVisible();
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

test("parent setup, early finish, overtime, undo, timer restoration and target-based completion", async ({
  page,
}) => {
  await page.goto("/parent");
  await addActivity(page, "독서", 30);
  await addActivity(page, "운동", 40);
  await page.getByRole("link", { name: /주간 보드/ }).click();
  await place(page, "독서");
  await place(page, "운동");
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
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "43",
  );
  await page.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(reading).toHaveClass(/state-paused/);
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
  await page.reload();
  await expect(exercise.getByLabel("누적 수행시간")).toHaveText("45:00");
  await exercise.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "100",
  );
  await page.reload();
  await expect(page.locator(".state-done")).toHaveCount(2);
  await expect(exercise.getByLabel("추가 수행시간")).toHaveText("+05:00");
  await page.screenshot({
    path: "output/playwright/weekly-completed.png",
    fullPage: true,
    animations: "disabled",
  });
});

test("weekly counts, return, frozen snapshots, over-allocation and delete confirmation", async ({
  page,
}) => {
  await page.goto("/parent");
  await addActivity(page, "독서", 20, 3);
  await page.goto("/tablet");
  await place(page, "독서");
  await place(page, "독서", "화");
  await place(page, "독서", "수");
  await expect(page.locator(".supply-block .count-badge")).toHaveText("0회");
  await page
    .getByRole("region", { name: "화요일 할 일" })
    .getByRole("button", { name: "독서 이동" })
    .click();
  await page.getByRole("button", { name: "보관함으로 돌려놓기" }).click();
  await expect(page.locator(".supply-block .count-badge")).toHaveText("1회");
  await page.getByRole("button", { name: "독서 시작", exact: true }).click();
  await expect(page.locator(".state-running")).toHaveCount(1);
  await page.goto("/parent");
  await page.locator(".activity-row").filter({ hasText: "독서" }).click();
  await page.getByLabel("할 일 이름").fill("책 읽기");
  await page.getByLabel("수행시간", { exact: true }).fill("35");
  await page.getByLabel("주간 횟수").fill("1");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "저장했어요" }),
  ).toBeVisible();
  await expect(
    page.getByText("1회 초과 배치돼 있어요.", { exact: false }),
  ).toBeVisible();
  await page.goto("/tablet");
  await expect(page.locator(".state-running")).toContainText("독서");
  await expect(
    page.getByRole("region", { name: "수요일 할 일" }),
  ).toContainText("책 읽기");
  await expect(
    page.getByRole("region", { name: "수요일 할 일" }),
  ).toContainText("35분");
  await page.goto("/parent");
  await page.locator(".activity-row").filter({ hasText: "책 읽기" }).click();
  await page.getByRole("button", { name: "할 일 삭제", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("시작 전 블록 1개");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "삭제", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".activity-row")).toHaveCount(0);
  await page.goto("/tablet");
  await expect(page.locator(".placed-block")).toHaveCount(1);
  await expect(page.locator(".placed-block")).toContainText("독서");
});

test("switching blocks pauses previous time, manual pauses do not auto-resume", async ({
  page,
}) => {
  await page.goto("/parent");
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
  await math.getByRole("button", { name: "수학 정지" }).click();
  await page.clock.fastForward(11 * 60000);
  await expect(math.getByLabel("누적 수행시간")).toHaveText("11:00");
  await page.reload();
  await reading
    .getByRole("button", { name: "독서 이어 하기", exact: true })
    .click();
  await page.clock.fastForward(60000);
  await expect(reading.getByLabel("누적 수행시간")).toHaveText("06:00");
  await expect(page.locator(".state-running")).toHaveCount(1);
});

test("seven columns, proportionate blocks, full-height gauge and parent layout at tablet sizes", async ({
  page,
}) => {
  await page.goto("/parent");
  for (const [name, minutes] of [
    ["영어", 15],
    ["독서", 20],
    ["그림", 25],
    ["수학", 30],
    ["운동", 40],
  ] as const)
    await addActivity(page, name, minutes);
  await page.screenshot({
    path: "output/playwright/weekly-parent.png",
    fullPage: true,
  });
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
        elements.map((el) => el.getBoundingClientRect().height),
      );
    for (let i = 1; i < heights.length; i++)
      expect(heights[i]).toBeGreaterThan(heights[i - 1]);
    await page.screenshot({
      path: `output/playwright/weekly-board-${size.width}.png`,
      fullPage: true,
      animations: "disabled",
    });
    await page.goto("/parent");
    await page.locator(".activity-row").filter({ hasText: "수학" }).click();
    await expect(
      page.getByRole("button", { name: "저장", exact: true }),
    ).toBeInViewport();
    await page.screenshot({
      path: `output/playwright/weekly-parent-${size.width}.png`,
      fullPage: true,
    });
    await page.goto("/tablet");
  }
});

test("week rollover keeps history and resets availability; unsaved parent edits require discard", async ({
  page,
}) => {
  await page.goto("/parent");
  await addActivity(page, "독서", 20, 1);
  await page.getByLabel("할 일 이름").fill("저장하지 않은 이름");
  await page.getByRole("link", { name: /주간 보드/ }).click();
  await expect(page.getByRole("dialog")).toContainText("변경 내용을 버릴까요");
  await page.getByRole("button", { name: "버리고 이동" }).click();
  await place(page, "독서");
  await page.clock.setSystemTime(new Date("2026-12-14T09:00:00+09:00"));
  await page.reload();
  await expect(page.locator(".placed-block")).toHaveCount(0);
  await expect(page.locator(".count-badge")).toHaveText("1회");
  await page.getByRole("button", { name: "지난주 보기" }).click();
  await expect(page.locator(".placed-block")).toHaveCount(1);
  await expect(page.locator(".placed-block")).toContainText("미완료");
});

test("long-press dragging places and returns a block without starting the timer", async ({
  page,
}) => {
  // Real clock so the hold threshold advances independently of pointer events.
  await page.clock.resume();
  await page.goto("/parent");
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
  await page.goto("/parent");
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
