import { describe, expect, it } from "bun:test";
import { buildTimeEntryComment, hasMatchingTimeEntry, planTimeEntries } from "./time-entry-plan";

describe("planTimeEntries", () => {
  it("an empty schedule", () => {
    expect(planTimeEntries([], [{ earningId: 1, hours: 8 }], 8)).toEqual([]);
  });

  it("one day, one allocation", () => {
    const schedule = [{ date: "2026-05-04", hours: 8 }];
    const allocations = [{ earningId: 1, hours: 8 }];
    expect(planTimeEntries(schedule, allocations, 8)).toEqual([
      { spentOn: "2026-05-04", earningId: 1, hours: 8 },
    ]);
  });

  it("a day with zero hours", () => {
    const schedule = [
      { date: "2026-05-04", hours: 0 },
      { date: "2026-05-05", hours: 4 },
    ];
    const allocations = [{ earningId: 1, hours: 4 }];
    expect(planTimeEntries(schedule, allocations, 4)).toEqual([
      { spentOn: "2026-05-05", earningId: 1, hours: 4 },
    ]);
  });

  it("two allocations whose shares do not divide the day evenly", () => {
    const schedule = [{ date: "2026-05-04", hours: 8 }];
    const allocations = [
      { earningId: 1, hours: 16 },
      { earningId: 2, hours: 8 },
    ];
    expect(planTimeEntries(schedule, allocations, 24)).toEqual([
      { spentOn: "2026-05-04", earningId: 1, hours: 5.33 },
      { spentOn: "2026-05-04", earningId: 2, hours: 2.67 },
    ]);
  });

  it("three equal shares of one hour", () => {
    const schedule = [{ date: "2026-05-04", hours: 1 }];
    const allocations = [
      { earningId: 1, hours: 1 },
      { earningId: 2, hours: 1 },
      { earningId: 3, hours: 1 },
    ];
    expect(planTimeEntries(schedule, allocations, 3)).toEqual([
      { spentOn: "2026-05-04", earningId: 1, hours: 0.33 },
      { spentOn: "2026-05-04", earningId: 2, hours: 0.33 },
      { spentOn: "2026-05-04", earningId: 3, hours: 0.34 },
    ]);
  });

  it("an allocation whose share rounds to zero", () => {
    const schedule = [{ date: "2026-05-04", hours: 0.01 }];
    const allocations = [
      { earningId: 1, hours: 1 },
      { earningId: 2, hours: 99 },
    ];
    expect(planTimeEntries(schedule, allocations, 100)).toEqual([
      { spentOn: "2026-05-04", earningId: 2, hours: 0.01 },
    ]);
  });

  it("three days, two allocations", () => {
    const schedule = [
      { date: "2026-05-04", hours: 8 },
      { date: "2026-05-05", hours: 8 },
      { date: "2026-05-06", hours: 8 },
    ];
    const allocations = [
      { earningId: 114518, hours: 16 },
      { earningId: 115498, hours: 8 },
    ];
    expect(planTimeEntries(schedule, allocations, 24)).toEqual([
      { spentOn: "2026-05-04", earningId: 114518, hours: 5.33 },
      { spentOn: "2026-05-04", earningId: 115498, hours: 2.67 },
      { spentOn: "2026-05-05", earningId: 114518, hours: 5.33 },
      { spentOn: "2026-05-05", earningId: 115498, hours: 2.67 },
      { spentOn: "2026-05-06", earningId: 114518, hours: 5.33 },
      { spentOn: "2026-05-06", earningId: 115498, hours: 2.67 },
    ]);
  });
});

describe("buildTimeEntryComment", () => {
  const earnings = new Map([[114518, { id: 114518, subject: "R&D - support migracji" }]]);

  it("a known earning", () => {
    const plan = { spentOn: "2026-05-04", earningId: 114518, hours: 4 };
    expect(buildTimeEntryComment(plan, earnings)).toEqual(
      "Odbiór 4h z #114518 (R&D - support migracji)",
    );
  });

  it("fractional hours", () => {
    const plan = { spentOn: "2026-05-04", earningId: 114518, hours: 2.67 };
    expect(buildTimeEntryComment(plan, earnings)).toEqual(
      "Odbiór 2.67h z #114518 (R&D - support migracji)",
    );
  });

  it("an earning missing from the map", () => {
    const plan = { spentOn: "2026-05-04", earningId: 1, hours: 4 };
    expect(buildTimeEntryComment(plan, earnings)).toEqual("Odbiór 4h z #1 (brak danych)");
  });
});

describe("hasMatchingTimeEntry", () => {
  const plan = { spentOn: "2026-05-04", earningId: 1, hours: 4 };
  const entry = { hours: 4, activityId: 8, spentOn: "2026-05-04", comments: "c" };

  it("no existing entries", () => {
    expect(hasMatchingTimeEntry([], plan, 8, "c")).toEqual(false);
  });

  it("an entry equal in every field", () => {
    expect(hasMatchingTimeEntry([entry], plan, 8, "c")).toEqual(true);
  });

  it("hours within rounding noise", () => {
    expect(hasMatchingTimeEntry([{ ...entry, hours: 4.0000001 }], plan, 8, "c")).toEqual(true);
  });

  it("hours off by a hundredth", () => {
    expect(hasMatchingTimeEntry([{ ...entry, hours: 4.01 }], plan, 8, "c")).toEqual(false);
  });

  it("another activity", () => {
    expect(hasMatchingTimeEntry([{ ...entry, activityId: 9 }], plan, 8, "c")).toEqual(false);
  });

  it("another day", () => {
    expect(hasMatchingTimeEntry([{ ...entry, spentOn: "2026-05-05" }], plan, 8, "c")).toEqual(
      false,
    );
  });

  it("another comment", () => {
    expect(hasMatchingTimeEntry([{ ...entry, comments: null }], plan, 8, "c")).toEqual(false);
  });
});
