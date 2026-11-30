import type { EarningForDescription } from "@overtide/shared";

const EPSILON = 1e-6;

/** One time entry to log on a redemption issue: which day, against which earning, how many hours. */
export type TimeEntryPlan = { spentOn: string; earningId: number; hours: number };

/**
 * Spread the allocations across days proportionally to each allocation's share
 * of total hours. Per day, the last allocation absorbs any rounding drift so
 * the sum equals the day's hours exactly. Per allocation, summing across days
 * lands within 0.01h of the requested hours — same tolerance Redmine uses for
 * its own decimal-hour displays.
 */
export function planTimeEntries(
  daySchedule: Array<{ date: string; hours: number }>,
  allocations: Array<{ earningId: number; hours: number }>,
  totalHours: number,
): TimeEntryPlan[] {
  const plans: TimeEntryPlan[] = [];
  for (const day of daySchedule) {
    if (day.hours <= 0) continue;
    let dayRemaining = day.hours;
    for (let i = 0; i < allocations.length; i += 1) {
      const a = allocations[i]!;
      const isLast = i === allocations.length - 1;
      const raw = isLast ? dayRemaining : (a.hours / totalHours) * day.hours;
      const rounded = Math.round(raw * 100) / 100;
      if (rounded <= 0) continue;
      plans.push({ spentOn: day.date, earningId: a.earningId, hours: rounded });
      dayRemaining = Math.round((dayRemaining - rounded) * 100) / 100;
    }
  }
  return plans;
}

export function buildTimeEntryComment(
  plan: TimeEntryPlan,
  earningsById: Map<number, EarningForDescription>,
): string {
  return `Odbiór ${String(plan.hours)}h z #${plan.earningId} (${earningsById.get(plan.earningId)?.subject ?? "brak danych"})`;
}

export function hasMatchingTimeEntry(
  existing: Array<{
    hours: number;
    activityId: number;
    spentOn: string;
    comments: string | null;
  }>,
  plan: TimeEntryPlan,
  activityId: number,
  comments: string,
): boolean {
  return existing.some(
    (te) =>
      te.activityId === activityId &&
      te.spentOn === plan.spentOn &&
      te.comments === comments &&
      Math.abs(te.hours - plan.hours) < EPSILON,
  );
}
