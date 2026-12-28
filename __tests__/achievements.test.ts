import { describe, expect, it } from 'vitest';
import { calculateAchievementProgress } from '../utils/achievements';
import { ACHIEVEMENTS } from '../data/catalog';

const byId = (result: ReturnType<typeof calculateAchievementProgress>, id: string) =>
  result.find((item) => item.id === id)!;

describe('Achievement progress', () => {
  it('starts locked with no discoveries', () => {
    const result = calculateAchievementProgress(ACHIEVEMENTS, []);
    expect(result.every((item) => !item.unlocked)).toBe(true);
  });

  it('unlocks First Steps after the first discovery', () => {
    const result = calculateAchievementProgress(ACHIEVEMENTS, [{ speciesId: 'sp:vulpes_vulpes' }]);
    expect(byId(result, 'first-steps').unlocked).toBe(true);
    expect(byId(result, 'first-steps').progress).toBe(1);
  });

  it('counts unique species rather than duplicate records', () => {
    const result = calculateAchievementProgress(ACHIEVEMENTS, [
      { speciesId: 'sp:vulpes_vulpes', categoryId: 'mammals' },
      { speciesId: 'sp:canis_lupus', categoryId: 'mammals' },
      { speciesId: 'sp:vulpes_vulpes', categoryId: 'mammals' },
    ]);
    expect(byId(result, 'keen-eye').progress).toBe(2);
    expect(byId(result, 'forest-friend').progress).toBe(2);
  });

  it('unlocks Forest Friend after five unique mammals', () => {
    const records = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ speciesId: `sp:m_${n}`, categoryId: 'mammals' }));
    const result = calculateAchievementProgress(ACHIEVEMENTS, records);
    expect(byId(result, 'forest-friend').unlocked).toBe(true);
    expect(byId(result, 'mycelium-hunter').unlocked).toBe(false);
  });

  it('counts records without a category toward the total only', () => {
    const result = calculateAchievementProgress(ACHIEVEMENTS, [{ speciesId: 'sp:a_b' }]);
    expect(byId(result, 'keen-eye').progress).toBe(1);
    expect(byId(result, 'forest-friend').progress).toBe(0);
  });
});
