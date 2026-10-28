import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test("design preview links to real parent settings and resumes its paused timer", async ({
  page,
}) => {
  const markup = await readFile("docs/design-concept.html", "utf8");
  await page.clock.install({ time: new Date("2026-10-27T07:00:00Z") });
  await page.route("**/preview-design", (route) =>
    route.fulfill({ body: markup, contentType: "text/html" }),
  );
  await page.goto("/preview-design");
  await expect(page.getByRole("link", { name: "보호자 공간" })).toHaveAttribute(
    "href",
    "http://127.0.0.1:3217/parent",
  );
  await page.getByRole("button", { name: "시작" }).click();
  const timer = page.getByLabel("남은 수행시간");
  await expect(timer).toHaveText("25:00");
  await page.clock.runFor(2000);
  await expect(timer).toHaveText("24:58");
  await page.getByRole("button", { name: "잠깐 멈춤" }).click();
  await page.clock.runFor(5000);
  await expect(timer).toHaveText("24:58");
  await page.getByRole("button", { name: "다시 시작", exact: true }).click();
  await page.clock.runFor(2000);
  await expect(timer).toHaveText("24:56");
  await page.getByRole("button", { name: "잠깐 멈춤" }).click();
  await page.clock.fastForward(10 * 60 * 1000 + 1000);
  await expect(page.getByRole("button", { name: "잠깐 멈춤" })).toBeVisible();
  await expect(timer).not.toHaveText("24:56");
});
