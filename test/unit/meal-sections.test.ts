import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ALLOWED_MEAL_TYPES,
  CANONICAL_MEAL_SECTIONS,
  EXTRA_SEEDED_MEALS,
  FLEXIBLE_MEAL_TYPES,
  MAIN_MEAL_TYPES,
} from '../../src/modules/content/meal-sections';
import { programAggregate } from '../../src/modules/content/program.dto';

const MEAL_VERSION_ID = '11111111-1111-4111-8111-111111111111';

function buildProgramWithMeals(
  meals: { mealType: string; localTime: string; mealVersionId: string }[],
) {
  const restDay = { kind: 'REST' as const, meals };
  const trainingDay = {
    kind: 'TRAINING' as const,
    meals,
    workout: {
      title: 'Push',
      description: 'Push session',
      exercises: [
        {
          exerciseRevisionId: '22222222-2222-4222-8222-222222222222',
          prescription: {
            mode: 'REPS' as const,
            setCount: 3,
            repsMin: 8,
            repsMax: 12,
            restSeconds: 90,
          },
        },
      ],
    },
  };
  return {
    slug: 'test-program',
    title: 'Test Program',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: ['STRENGTH_HYPERTROPHY'],
    idealLevel: 'BEGINNER',
    supportedLevels: ['BEGINNER'],
    trainingDaysPerWeek: 2 as const,
    description: 'Program description',
    intendedAudience: null,
    months: [
      {
        title: 'Month 1',
        weeks: Array.from({ length: 4 }, () => ({
          days: [
            trainingDay,
            restDay,
            trainingDay,
            restDay,
            restDay,
            restDay,
            restDay,
          ],
        })),
      },
    ],
  };
}

describe('canonical meal sections and program mealType rules', () => {
  it('defines the 6 canonical meal sections matching allowed meal types', () => {
    expect(CANONICAL_MEAL_SECTIONS.map((s) => s.mealType)).toEqual([
      ...ALLOWED_MEAL_TYPES,
    ]);
    expect(MAIN_MEAL_TYPES).toEqual(['BREAKFAST', 'LUNCH', 'DINNER']);
    expect(FLEXIBLE_MEAL_TYPES).toEqual([
      'SNACK',
      'PRE_WORKOUT',
      'POST_WORKOUT',
    ]);
    expect(new Set(EXTRA_SEEDED_MEALS.map((m) => m.sectionSlug))).toEqual(
      new Set(['snack', 'pre-workout', 'post-workout']),
    );
    expect(EXTRA_SEEDED_MEALS.length).toBe(6);
  });

  it('uses strict RFC 4122 UUIDs for all canonical meal sections and seeded meals', () => {
    for (const section of CANONICAL_MEAL_SECTIONS) {
      expect(z.uuid().safeParse(section.id).success, section.slug).toBe(true);
    }
    for (const meal of EXTRA_SEEDED_MEALS) {
      expect(z.uuid().safeParse(meal.id).success, meal.slug).toBe(true);
      expect(z.uuid().safeParse(meal.versionId).success, meal.slug).toBe(true);
    }
  });

  it('rejects duplicate BREAKFAST, LUNCH, or DINNER on the same day', () => {
    for (const mainType of MAIN_MEAL_TYPES) {
      const result = programAggregate.safeParse(
        buildProgramWithMeals([
          {
            mealType: mainType,
            localTime: '08:00',
            mealVersionId: MEAL_VERSION_ID,
          },
          {
            mealType: mainType,
            localTime: '10:00',
            mealVersionId: MEAL_VERSION_ID,
          },
        ]),
      );
      expect(result.success).toBe(false);
    }
  });

  it('allows multiple SNACK, PRE_WORKOUT, and POST_WORKOUT up to 10 total meals/day', () => {
    const result = programAggregate.safeParse(
      buildProgramWithMeals([
        {
          mealType: 'BREAKFAST',
          localTime: '08:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'SNACK',
          localTime: '10:30',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'LUNCH',
          localTime: '13:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'PRE_WORKOUT',
          localTime: '16:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'POST_WORKOUT',
          localTime: '18:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'DINNER',
          localTime: '20:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'SNACK',
          localTime: '22:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'PRE_WORKOUT',
          localTime: '07:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'POST_WORKOUT',
          localTime: '09:00',
          mealVersionId: MEAL_VERSION_ID,
        },
        {
          mealType: 'SNACK',
          localTime: '15:00',
          mealVersionId: MEAL_VERSION_ID,
        },
      ]),
    );
    expect(result.success).toBe(true);
    if (result.success) {
      const meals = result.data.months[0].weeks[0].days[0].meals;
      expect(meals[0].localTime).toBe('08:00');
      expect(meals[3].localTime).toBeNull();
      expect(meals[4].localTime).toBeNull();
      expect(meals[7].localTime).toBeNull();
      expect(meals[8].localTime).toBeNull();
    }

    expect(
      programAggregate.safeParse(
        buildProgramWithMeals([
          {
            mealType: 'BREAKFAST',
            localTime: null as unknown as string,
            mealVersionId: MEAL_VERSION_ID,
          },
        ]),
      ).success,
    ).toBe(false);
  });

  it('rejects unknown mealType values and more than 10 meals/day', () => {
    expect(
      programAggregate.safeParse(
        buildProgramWithMeals([
          {
            mealType: 'BRUNCH',
            localTime: '10:00',
            mealVersionId: MEAL_VERSION_ID,
          },
        ]),
      ).success,
    ).toBe(false);

    expect(
      programAggregate.safeParse(
        buildProgramWithMeals(
          Array.from({ length: 11 }, (_, idx) => ({
            mealType: 'SNACK',
            localTime: `${String(8 + idx).padStart(2, '0')}:00`,
            mealVersionId: MEAL_VERSION_ID,
          })),
        ),
      ).success,
    ).toBe(false);
  });
});
