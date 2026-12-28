const MILESTONES = [5, 10, 25, 50, 100, 250, 500, 1000];

/** The next goal above `found`, used as the denominator of progress bars. */
export function nextMilestone(found: number): number {
  const next = MILESTONES.find((milestone) => milestone > found);
  if (next !== undefined) return next;
  return Math.ceil((found + 1) / 500) * 500;
}
