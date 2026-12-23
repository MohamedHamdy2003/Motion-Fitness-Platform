import { describe, expect, it } from 'vitest';
import {
  MAIN_MEAL_TYPE_SET,
  TIMELESS_MEAL_TYPE_SET,
} from '../../src/modules/content/meal-sections';
import {
  CURATED_ADDITIONAL_EXERCISES,
  CURATED_ADDITIONAL_FOODS,
  CURATED_ADDITIONAL_MEALS,
} from '../../src/infrastructure/database/seeds/curated-catalog-expansion';
import {
  buildDayMealSlots,
  PROGRAM_CATALOG_SPECS,
  resolvePeriodizedPrescription,
} from '../../src/infrastructure/database/seeds/program-catalog';

describe('curated 5-program 12-week catalog metadata & periodization', () => {
  it('defines exactly 5 luxury-named 3-month programs covering 2, 3, 4, 5, and 6 days/week with zero NO_MATCH gaps', () => {
    expect(PROGRAM_CATALOG_SPECS).toHaveLength(5);
    expect(
      PROGRAM_CATALOG_SPECS.map((p) => p.trainingDaysPerWeek).sort(),
    ).toEqual([2, 3, 4, 5, 6]);

    const allGoals = [
      'FAT_LOSS',
      'STRENGTH_HYPERTROPHY',
      'GET_FIT_TONED',
      'IMPROVE_ENDURANCE',
    ];
    const allLevels = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

    const titles = new Set<string>();
    for (const program of PROGRAM_CATALOG_SPECS) {
      const words = program.title.trim().split(/\s+/);
      expect(words.length).toBeGreaterThanOrEqual(2);
      expect(words.length).toBeLessThanOrEqual(3);
      expect(program.title.length).toBeLessThanOrEqual(24);
      expect(program.title).not.toMatch(/[—–()/,&]/);
      expect(titles.has(program.title)).toBe(false);
      titles.add(program.title);

      expect(program.monthTitles).toHaveLength(3);
      expect(program.trainingDayIndexes).toHaveLength(
        program.trainingDaysPerWeek,
      );
      expect(program.sessions).toHaveLength(program.trainingDaysPerWeek);

      for (const goal of allGoals) {
        expect(program.supportedGoals).toContain(goal);
      }
      for (const level of allLevels) {
        expect(program.supportedLevels).toContain(level);
      }

      expect(program.description.trim().length).toBeGreaterThanOrEqual(80);
      expect(program.description.trim().length).toBeLessThanOrEqual(240);
      expect(program.description).not.toContain('\n');
    }
  });

  it('keeps PRE_WORKOUT and POST_WORKOUT timeless (localTime: null) and prevents duplicate main meals per day', () => {
    for (const program of PROGRAM_CATALOG_SPECS) {
      for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
        const isTraining = program.trainingDayIndexes.includes(dayIndex);
        const slots = buildDayMealSlots(program, isTraining, dayIndex);
        expect(slots.length).toBeGreaterThanOrEqual(4);
        expect(slots.length).toBeLessThanOrEqual(10);

        const seenMain = new Set<string>();
        for (const slot of slots) {
          if (MAIN_MEAL_TYPE_SET.has(slot.mealType)) {
            expect(seenMain.has(slot.mealType)).toBe(false);
            seenMain.add(slot.mealType);
          }
          if (TIMELESS_MEAL_TYPE_SET.has(slot.mealType)) {
            expect(slot.localTime).toBeNull();
          } else {
            expect(slot.localTime).toMatch(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
          }
        }

        if (isTraining) {
          expect(slots.some((s) => s.mealType === 'PRE_WORKOUT')).toBe(true);
          expect(slots.some((s) => s.mealType === 'POST_WORKOUT')).toBe(true);
        } else {
          expect(slots.some((s) => s.mealType === 'PRE_WORKOUT')).toBe(false);
          expect(slots.some((s) => s.mealType === 'POST_WORKOUT')).toBe(false);
        }
      }
    }
  });

  it('progresses primary lifts across months 1-3 and tapers volume in week-12 deload', () => {
    const squat = PROGRAM_CATALOG_SPECS[2].sessions[1].exercises[0]; // barbell-back-squat PRIMARY
    const w1 = resolvePeriodizedPrescription(squat, 0, 0);
    const w6 = resolvePeriodizedPrescription(squat, 1, 1);
    const w10 = resolvePeriodizedPrescription(squat, 2, 1);
    const w12Deload = resolvePeriodizedPrescription(squat, 2, 3);

    expect(w6.setCount).toBeGreaterThanOrEqual(w1.setCount);
    expect(w10.setCount).toBeGreaterThanOrEqual(w1.setCount);
    expect(w12Deload.setCount).toBeLessThan(w10.setCount);
    expect(w12Deload.setCount).toBeGreaterThanOrEqual(2);
  });

  it('ships valid curated expansion datasets for exercises, USDA foods, and athletic meals', () => {
    expect(CURATED_ADDITIONAL_EXERCISES.length).toBe(16);
    expect(CURATED_ADDITIONAL_FOODS.length).toBe(16);
    expect(CURATED_ADDITIONAL_MEALS.length).toBe(16);
  });
});
