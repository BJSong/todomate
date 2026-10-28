import { test, expect } from "@playwright/test";
test("publishes a weekday timetable and saves completion before optional reflection", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-26T07:00:00Z") });
  page.on("dialog", (d) => d.accept());
  await page.goto("/tablet");
  await expect(
    page.getByRole("heading", { name: "오늘 정해진 할 일이 없어요." }),
  ).toBeVisible();
  await page.getByRole("link", { name: "시간표 등록하기" }).click();
  await page
    .getByRole("button", { name: "+ 시간 구간 추가", exact: true })
    .click();
  await page.getByLabel("구간 이름", { exact: true }).fill("집에서 할 일");
  await page.getByLabel("할 일", { exact: true }).fill("수학 문제집 2장");
  await page.getByRole("button", { name: "+ 이 구간에 할 일 추가" }).click();
  await page.getByLabel("할 일", { exact: true }).nth(1).fill("책 읽기");
  await page.getByLabel("필수", { exact: true }).nth(1).uncheck();
  await page
    .getByLabel("최소 수행시간", { exact: true })
    .nth(1)
    .selectOption("25");
  await page.getByRole("button", { name: "+ 이 구간에 할 일 추가" }).click();
  await page.getByLabel("할 일", { exact: true }).nth(2).fill("내 물건 정리");
  await page
    .getByLabel("최소 수행시간", { exact: true })
    .nth(2)
    .selectOption("40");
  await page.getByLabel("필수", { exact: true }).nth(2).uncheck();
  await page.getByLabel("종료 시각", { exact: true }).fill("18:00");
  await page.getByLabel("적용 시작일").fill("2026-10-26");
  await page.getByRole("button", { name: "시간표 게시", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "시간표를 게시했어요" }),
  ).toBeVisible();
  await page.goto("/tablet");
  await page.evaluate(async () => {
    const image = new Image();
    image.src = "/images/dragon-egg.webp";
    await image.decode();
  });
  const heights = await page
    .locator(".journal-task")
    .evaluateAll((rows) =>
      rows.map((row) => row.getBoundingClientRect().height),
    );
  expect(heights).toEqual([120, 168, 228]);
  await page.screenshot({
    path: "output/playwright/timetable-app.png",
    fullPage: true,
  });
  const row = page
    .locator(".journal-task")
    .filter({ hasText: "수학 문제집 2장" });
  await row.getByRole("button", { name: "시작" }).click();
  await expect(
    page.getByRole("button", { name: "시간을 채우면 완료할 수 있어" }),
  ).toBeDisabled();
  await page.screenshot({
    path: "output/playwright/focus-app.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "잠깐 멈춤 · 10분" }).click();
  await expect(
    page.getByRole("button", { name: "다시 시작할래" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /돌아가기/ }).click();
  await page.getByRole("button", { name: "다시 시작할래" }).click();
  await expect(
    page.getByRole("button", { name: "시간을 채우면 완료할 수 있어" }),
  ).toBeDisabled();
  await page.clock.setSystemTime(new Date("2026-10-26T07:30:00Z"));
  await page.clock.runFor(1000);
  await page.getByRole("button", { name: "완료 표시" }).click();
  await expect(
    row.getByRole("button", { name: "수학 문제집 2장 완료, 회고 남기기" }),
  ).toBeVisible();
  // Reload before reflection: DONE must already be persisted.
  await page.reload();
  await expect(
    row.getByRole("button", { name: "수학 문제집 2장 완료, 회고 남기기" }),
  ).toBeVisible();
  expect((await row.boundingBox())!.height).toBe(120);
  await row
    .getByRole("button", { name: "수학 문제집 2장 완료, 회고 남기기" })
    .click();
  await page.getByRole("button", { name: "🧐 어려웠어요" }).click();
  await expect(row.getByText(/어려웠어요/)).toBeVisible();
  await page.goto("/parent");
  await page.getByLabel("이름", { exact: true }).fill("아루");
  await page.getByRole("button", { name: "이름 저장" }).click();
  await expect(page.getByText("용의 이름을 저장했어요.")).toBeVisible();
  await page.goto("/tablet");
  await expect(
    page.locator(".nest-top").getByText("아루", { exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: "output/playwright/timetable-app-mobile.png",
    fullPage: true,
  });
  await page.goto("/parent");
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: "output/playwright/parent-app-mobile.png",
    fullPage: true,
  });
});
test("weekday copying is independent and a weekday without entries stays neutral", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-26T07:00:00Z") });
  page.on("dialog", (d) => d.accept());
  await page.goto("/parent");
  await page
    .getByRole("button", { name: "+ 시간 구간 추가", exact: true })
    .click();
  await page.getByLabel("구간 이름", { exact: true }).fill("공부");
  await page.getByLabel("할 일", { exact: true }).fill("독서");
  await page.getByRole("button", { name: "요일 복사", exact: true }).click();
  await page.getByRole("tab", { name: /화/ }).click();
  await expect(page.getByLabel("할 일", { exact: true })).toHaveValue("독서");
  await page.getByLabel("할 일", { exact: true }).fill("화요일 독서");
  await page.getByRole("tab", { name: /월/ }).click();
  await expect(page.getByLabel("할 일", { exact: true })).toHaveValue("독서");
  await page.getByLabel("적용 시작일").fill("2026-10-26");
  await page.getByRole("button", { name: "시간표 게시", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "시간표를 게시했어요" }),
  ).toBeVisible();
  await page.clock.setSystemTime(new Date("2026-10-28T07:00:00Z"));
  await page.goto("/tablet");
  await expect(
    page.getByRole("heading", { name: "오늘 정해진 할 일이 없어요." }),
  ).toBeVisible();
  await expect(page.locator(".journal-count")).toContainText("0 / 0");
});
test("weekend still supports free choice and rest-day restoration", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-10-31T07:00:00Z") });
  await page.goto("/tablet");
  await expect(
    page.getByRole("button", { name: /오전 맑음 루틴/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /수학 문제 풀기/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "오늘은 쉬는 날로 할래" }).click();
  await expect(
    page.getByRole("heading", { name: "잠시 쉬어 가도 괜찮아." }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "잠시 쉬어 가도 괜찮아." }),
  ).toBeVisible();
});
test("egg stage does not expose future forms or a combined growth asset", async ({
  page,
  request,
}) => {
  await page.clock.install({ time: new Date("2026-10-26T07:00:00Z") });
  await page.goto("/tablet");
  await expect(
    page.getByRole("heading", { name: "아직은 작은 알" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: /성장 모습|성장 기록 보기|새끼 용|어린 용|비행/,
    }),
  ).toHaveCount(0);
  await expect(page.locator(".dragon-nest")).not.toContainText("01 / 05");
  expect(
    (await request.get("/images/dragon-growth-concept.webp")).status(),
  ).toBe(404);
  expect((await request.get("/images/dragon-egg.webp")).status()).toBe(200);
});
