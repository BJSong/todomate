import { expect, it } from "vitest";
import {
  DEFAULT_RULES as rules,
  DEFAULT_TEMPLATES as cards,
  operatingDate,
  isLocked,
  slotsFor,
  validateSelection,
  planningDeck,
  type Plan,
} from "../src/domain/plan";
it("uses Seoul 06:00 operating boundary across weekend and year", () => {
  expect(operatingDate(Date.parse("2026-10-30T20:59:59Z"))).toBe("2026-10-30");
  expect(operatingDate(Date.parse("2026-10-30T21:00:00Z"))).toBe("2026-10-31");
  expect(operatingDate(Date.parse("2026-12-31T20:59:59Z"))).toBe("2026-12-31");
  expect(slotsFor("2026-10-31", rules)).toHaveLength(2);
  expect(slotsFor("2026-11-02", rules)).toHaveLength(3);
});
it("locks on the fourth weekday, freezes weekend and resets Monday", () => {
  const history: Plan[] = ["2026-10-26", "2026-10-27", "2026-10-28"].map(
    (date) => ({ id: date, date, childId: "child", templateIds: ["drawing"] }),
  );
  const drawing = cards.find((t) => t.id === "drawing")!;
  expect(isLocked(drawing, "2026-10-29", history, 3)).toBe(true);
  expect(isLocked(drawing, "2026-10-30", history, 3)).toBe(false);
  expect(isLocked(drawing, "2026-10-31", history, 3)).toBe(false);
  expect(isLocked(drawing, "2026-11-02", history, 3)).toBe(false);
});
it("enforces unique weekday roles and weekend visibility", () => {
  expect(
    validateSelection(
      ["reading", "drawing", "rest"],
      cards,
      "2026-10-26",
      rules,
      [],
    ),
  ).toHaveLength(3);
  expect(() =>
    validateSelection(
      ["reading", "reading", "rest"],
      cards,
      "2026-10-26",
      rules,
      [],
    ),
  ).toThrow();
  expect(() =>
    validateSelection(["math", "drawing"], cards, "2026-10-31", rules, []),
  ).toThrow();
  const fallback = planningDeck([], "2026-10-26", rules, []);
  expect(
    validateSelection(
      fallback.map((t) => t.id),
      fallback,
      "2026-10-26",
      rules,
      [],
    ),
  ).toHaveLength(3);
});
it("adds enough free cards when only duplicate anchor roles remain", () => {
  const anchors = cards.filter((t) => t.role === "ANCHOR");
  const deck = planningDeck(anchors, "2026-10-26", rules, []);
  const free = deck.filter((t) => t.role === "FREE");
  expect(free).toHaveLength(2);
  expect(
    validateSelection(
      [anchors[0].id, ...free.map((t) => t.id)],
      deck,
      "2026-10-26",
      rules,
      [],
    ),
  ).toHaveLength(3);
});
