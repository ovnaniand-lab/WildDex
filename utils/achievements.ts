import type { Achievement, DiscoveryRecord, SpeciesCategoryId } from '../data/types';

export interface AchievementProgress extends Achievement {
  progress: number;
  goal: number;
}

type RecordLike = Pick<DiscoveryRecord, 'speciesId' | 'categoryId'>;

const ACHIEVEMENT_RULES: Record<
  string,
  { goal: number; category?: SpeciesCategoryId }
> = {
  'first-steps': { goal: 1 },
  'keen-eye': { goal: 10 },
  'forest-friend': { goal: 5, category: 'mammals' },
  'mycelium-hunter': { goal: 3, category: 'fungi' },
};

/** Count of distinct species per category id. */
export function countByCategory(records: RecordLike[]): Map<string, number> {
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  for (const record of records) {
    if (seen.has(record.speciesId)) continue;
    seen.add(record.speciesId);
    if (!record.categoryId) continue;
    counts.set(record.categoryId, (counts.get(record.categoryId) ?? 0) + 1);
  }
  return counts;
}

export function calculateAchievementProgress(
  achievements: Achievement[],
  records: RecordLike[],
): AchievementProgress[] {
  const totalSpecies = new Set(records.map((record) => record.speciesId)).size;
  const categoryCounts = countByCategory(records);

  return achievements.map((achievement) => {
    const rule = ACHIEVEMENT_RULES[achievement.id];

    if (!rule) {
      return {
        ...achievement,
        progress: achievement.unlocked ? 1 : 0,
        goal: 1,
      };
    }

    const count = rule.category
      ? categoryCounts.get(rule.category) ?? 0
      : totalSpecies;

    return {
      ...achievement,
      unlocked: count >= rule.goal,
      progress: count,
      goal: rule.goal,
    };
  });
}
