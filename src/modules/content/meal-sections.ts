import { EntityManager } from 'typeorm';
import { query } from '../../infrastructure/database/query';
import { CURATED_MEAL_PREPARATION_STEPS } from './food-categories';
import { resolveCanonicalExchangeGroupSlug } from './food-exchange-groups';

export const MAIN_MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'DINNER'] as const;
export const FLEXIBLE_MEAL_TYPES = [
  'SNACK',
  'PRE_WORKOUT',
  'POST_WORKOUT',
] as const;
export const TIMELESS_MEAL_TYPES = ['PRE_WORKOUT', 'POST_WORKOUT'] as const;
export const ALLOWED_MEAL_TYPES = [
  ...MAIN_MEAL_TYPES,
  ...FLEXIBLE_MEAL_TYPES,
] as const;

export const TIMELESS_MEAL_TYPE_SET = new Set<string>(TIMELESS_MEAL_TYPES);

export type MealTypeCode = (typeof ALLOWED_MEAL_TYPES)[number];

export interface CanonicalMealSection {
  readonly id: string;
  readonly slug: string;
  readonly mealType: MealTypeCode;
  readonly title: string;
  readonly displayOrder: number;
}

export const CANONICAL_MEAL_SECTIONS: readonly CanonicalMealSection[] = [
  {
    id: 'a085e3ca-bff7-5c93-9bdd-9969c03d9370',
    slug: 'breakfast',
    mealType: 'BREAKFAST',
    title: 'الإفطار (Breakfast)',
    displayOrder: 1,
  },
  {
    id: '4f35c8d1-2b4a-5e77-a9c1-8d0e6f5b1a02',
    slug: 'lunch',
    mealType: 'LUNCH',
    title: 'الغداء (Lunch)',
    displayOrder: 2,
  },
  {
    id: '7c91e4a2-6d3b-5f88-b2d4-9e1f7a6c2b03',
    slug: 'dinner',
    mealType: 'DINNER',
    title: 'العشاء (Dinner)',
    displayOrder: 3,
  },
  {
    id: '9a24f6b3-8e5c-5a99-a3e5-0f2a8b7d3c04',
    slug: 'snack',
    mealType: 'SNACK',
    title: 'وجبة خفيفة (Snack)',
    displayOrder: 4,
  },
  {
    id: 'b357a8c4-0f6d-5b11-a4f6-1a3b9c8e4d05',
    slug: 'pre-workout',
    mealType: 'PRE_WORKOUT',
    title: 'قبل التمرين (Pre-Workout)',
    displayOrder: 5,
  },
  {
    id: 'd689c0e5-2a7e-5c22-a5a7-2b4c0d9f5e06',
    slug: 'post-workout',
    mealType: 'POST_WORKOUT',
    title: 'بعد التمرين (Post-Workout)',
    displayOrder: 6,
  },
] as const;

/**
 * Legacy non-RFC-4122 UUIDs initially seeded by Migration #49 for snack,
 * pre-workout, and post-workout (variant nibble c/d/e instead of 8/9/a/b).
 * Repaired to strict RFC 4122 UUIDs by Migration #51 so Zod v4 `z.uuid()` accepts them.
 */
export const LEGACY_NON_RFC_MEAL_SECTION_IDS: readonly {
  readonly oldId: string;
  readonly newId: string;
  readonly slug: string;
  readonly title: string;
}[] = [
  {
    oldId: '9a24f6b3-8e5c-5a99-c3e5-0f2a8b7d3c04',
    newId: '9a24f6b3-8e5c-5a99-a3e5-0f2a8b7d3c04',
    slug: 'snack',
    title: 'وجبة خفيفة (Snack)',
  },
  {
    oldId: 'b357a8c4-0f6d-5b11-d4f6-1a3b9c8e4d05',
    newId: 'b357a8c4-0f6d-5b11-a4f6-1a3b9c8e4d05',
    slug: 'pre-workout',
    title: 'قبل التمرين (Pre-Workout)',
  },
  {
    oldId: 'd689c0e5-2a7e-5c22-e5a7-2b4c0d9f5e06',
    newId: 'd689c0e5-2a7e-5c22-a5a7-2b4c0d9f5e06',
    slug: 'post-workout',
    title: 'بعد التمرين (Post-Workout)',
  },
] as const;

export const LEGACY_MAIN_MEAL_REASSIGNMENTS: Readonly<
  Record<string, 'lunch' | 'dinner'>
> = {
  'chicken-rice-broccoli': 'lunch',
  'tuna-lentil-spinach-bowl': 'lunch',
  'salmon-quinoa-carrots': 'dinner',
  'tofu-black-bean-rice-bowl': 'dinner',
};

interface SeededSectionMeal {
  readonly id: string;
  readonly versionId: string;
  readonly slug: string;
  readonly sectionSlug: 'snack' | 'pre-workout' | 'post-workout';
  readonly title: string;
  readonly items: readonly {
    readonly foodSlug: string;
    readonly foodSectionSlug: string;
    readonly exchangeUnits: number;
    readonly position: number;
  }[];
}

export const EXTRA_SEEDED_MEALS: readonly SeededSectionMeal[] = [
  {
    id: '11a8d2f0-4c9a-5d33-a101-3c5e1a2b4c01',
    versionId: '11a8d2f0-4c9a-5d33-a101-3c5e1a2b4c11',
    slug: 'greek-yogurt-banana-snack',
    sectionSlug: 'snack',
    title: 'Greek yogurt with banana',
    items: [
      {
        foodSlug: 'plain-nonfat-greek-yogurt',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
        position: 0,
      },
      {
        foodSlug: 'banana-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
        position: 1,
      },
    ],
  },
  {
    id: '22b9e3a1-5d0b-5e44-a202-4d6f2b3c5d02',
    versionId: '22b9e3a1-5d0b-5e44-a202-4d6f2b3c5d12',
    slug: 'egg-carrot-snack',
    sectionSlug: 'snack',
    title: 'Hard-boiled eggs and carrots',
    items: [
      {
        foodSlug: 'hard-boiled-egg',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
        position: 0,
      },
      {
        foodSlug: 'carrots-cooked',
        foodSectionSlug: 'vegetable-options',
        exchangeUnits: 1,
        position: 1,
      },
    ],
  },
  {
    id: '33c0f4b2-6e1c-5f55-a303-5e7a3c4d6e03',
    versionId: '33c0f4b2-6e1c-5f55-a303-5e7a3c4d6e13',
    slug: 'oats-banana-pre-workout',
    sectionSlug: 'pre-workout',
    title: 'Oats and banana energy bowl',
    items: [
      {
        foodSlug: 'rolled-oats-dry',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
        position: 0,
      },
      {
        foodSlug: 'banana-raw',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
        position: 1,
      },
    ],
  },
  {
    id: '44d1a5c3-7f2d-5a66-a404-6f8b4d5e7f04',
    versionId: '44d1a5c3-7f2d-5a66-a404-6f8b4d5e7f14',
    slug: 'sweet-potato-egg-pre-workout',
    sectionSlug: 'pre-workout',
    title: 'Sweet potato and boiled egg',
    items: [
      {
        foodSlug: 'sweet-potato-baked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
        position: 0,
      },
      {
        foodSlug: 'hard-boiled-egg',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
        position: 1,
      },
    ],
  },
  {
    id: '55e2b6d4-8a3e-5b77-a505-7a9c5e6f8a05',
    versionId: '55e2b6d4-8a3e-5b77-a505-7a9c5e6f8a15',
    slug: 'chicken-potato-post-workout',
    sectionSlug: 'post-workout',
    title: 'Roasted chicken and baked potato',
    items: [
      {
        foodSlug: 'chicken-breast-roasted',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
        position: 0,
      },
      {
        foodSlug: 'potato-baked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
        position: 1,
      },
    ],
  },
  {
    id: '66f3c7e5-9b4f-5c88-a606-8b0d6f7a9b06',
    versionId: '66f3c7e5-9b4f-5c88-a606-8b0d6f7a9b16',
    slug: 'tuna-rice-post-workout',
    sectionSlug: 'post-workout',
    title: 'Tuna and brown rice recovery bowl',
    items: [
      {
        foodSlug: 'canned-light-tuna',
        foodSectionSlug: 'protein-options',
        exchangeUnits: 1,
        position: 0,
      },
      {
        foodSlug: 'brown-rice-cooked',
        foodSectionSlug: 'carbohydrate-options',
        exchangeUnits: 1,
        position: 1,
      },
    ],
  },
] as const;

export const MAIN_MEAL_TYPE_SET = new Set<string>(MAIN_MEAL_TYPES);

/**
 * Ensures the 6 canonical meal sections exist, reassigns legacy `main-meals`
 * rows into `lunch`/`dinner`, and seeds published meals for `snack`,
 * `pre-workout`, and `post-workout` when the base foods/exchange groups exist.
 */
export async function syncCanonicalMealSectionsAndMeals(
  runner:
    | EntityManager
    | { query: (sql: string, params?: unknown[]) => Promise<unknown> },
): Promise<void> {
  const exec = (sql: string, params?: unknown[]) =>
    query(runner as EntityManager, sql, params);

  const sectionIdBySlug = new Map<string, string>();
  for (const section of CANONICAL_MEAL_SECTIONS) {
    const [existingBySlug] = await exec(
      `SELECT id FROM meal_sections WHERE slug = $1 LIMIT 1`,
      [section.slug],
    );
    if (existingBySlug) {
      await exec(
        `UPDATE meal_sections SET title = $2, archived = false WHERE id = $1`,
        [existingBySlug.id, section.title],
      );
      sectionIdBySlug.set(section.slug, existingBySlug.id);
    } else {
      await exec(
        `INSERT INTO meal_sections(id, slug, title, archived)
         VALUES($1, $2, $3, false)
         ON CONFLICT (id) DO UPDATE
           SET slug = EXCLUDED.slug,
               title = EXCLUDED.title,
               archived = false`,
        [section.id, section.slug, section.title],
      );
      sectionIdBySlug.set(section.slug, section.id);
    }
  }

  const lunchId = sectionIdBySlug.get('lunch')!;
  const dinnerId = sectionIdBySlug.get('dinner')!;

  const [legacyMain] = await exec(
    `SELECT id FROM meal_sections WHERE slug = 'main-meals' LIMIT 1`,
  );
  if (legacyMain) {
    for (const [mealSlug, targetSlug] of Object.entries(
      LEGACY_MAIN_MEAL_REASSIGNMENTS,
    )) {
      const targetId = targetSlug === 'dinner' ? dinnerId : lunchId;
      await exec(
        `UPDATE meal_versions mv
         SET section_id = $1
         FROM meals m
         WHERE mv.meal_id = m.id
           AND m.slug = $2
           AND mv.section_id = $3`,
        [targetId, mealSlug, legacyMain.id],
      );
    }
    await exec(
      `UPDATE meal_versions SET section_id = $1 WHERE section_id = $2`,
      [lunchId, legacyMain.id],
    );
    const [remaining] = await exec(
      `SELECT count(*)::integer AS count FROM meal_versions WHERE section_id = $1`,
      [legacyMain.id],
    );
    if (Number(remaining?.count || 0) === 0) {
      await exec(`DELETE FROM meal_sections WHERE id = $1`, [legacyMain.id]);
    } else {
      await exec(`UPDATE meal_sections SET archived = true WHERE id = $1`, [
        legacyMain.id,
      ]);
    }
  }

  const [prepCol] = await exec(
    `SELECT 1 AS ok
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'meal_versions'
       AND column_name = 'preparation_steps'
     LIMIT 1`,
  );
  const hasPrepSteps = Boolean(prepCol?.ok);

  // Seed extra meals idempotently only when prerequisite foods/exchange members exist.
  for (const meal of EXTRA_SEEDED_MEALS) {
    const [existingMeal] = await exec(
      `SELECT id FROM meals WHERE slug = $1 AND deleted_at IS NULL LIMIT 1`,
      [meal.slug],
    );
    if (existingMeal) continue;

    const sectionId = sectionIdBySlug.get(meal.sectionSlug);
    if (!sectionId) continue;

    const resolvedItems: {
      memberId: string;
      exchangeUnits: number;
      position: number;
    }[] = [];
    let ready = true;
    for (const item of meal.items) {
      const preferredGroupSlug = resolveCanonicalExchangeGroupSlug(
        item.foodSlug,
        item.foodSectionSlug,
      );
      const [member] = await exec(
        `SELECT fem.id
         FROM food_exchange_members fem
         JOIN food_exchange_group_versions gv ON gv.id = fem.group_version_id
         JOIN food_exchange_groups g ON g.id = gv.group_id
         JOIN food_versions fv ON fv.id = fem.food_version_id
         JOIN foods f ON f.id = fv.food_id
         WHERE f.slug = $1
           AND g.slug IN ($2, $3)
           AND (to_jsonb(fem)->>'deleted_at') IS NULL
           AND f.deleted_at IS NULL
           AND g.deleted_at IS NULL
           AND fv.deleted_at IS NULL
           AND gv.deleted_at IS NULL
         ORDER BY (g.slug = $2) DESC, gv.version DESC, fv.version DESC
         LIMIT 1`,
        [item.foodSlug, preferredGroupSlug, item.foodSectionSlug],
      );
      if (!member?.id) {
        ready = false;
        break;
      }
      resolvedItems.push({
        memberId: member.id,
        exchangeUnits: item.exchangeUnits,
        position: item.position,
      });
    }
    if (!ready) continue;

    await exec(
      `INSERT INTO meals(id, slug) VALUES($1, $2) ON CONFLICT (id) DO NOTHING`,
      [meal.id, meal.slug],
    );
    if (hasPrepSteps) {
      const steps = [...(CURATED_MEAL_PREPARATION_STEPS[meal.slug] ?? [])];
      await exec(
        `INSERT INTO meal_versions(id, meal_id, version, section_id, title, preparation_steps, status, availability_status)
         VALUES($1, $2, 1, $3, $4, $5, 'DRAFT', 'AVAILABLE')
         ON CONFLICT (id) DO NOTHING`,
        [meal.versionId, meal.id, sectionId, meal.title, steps],
      );
    } else {
      await exec(
        `INSERT INTO meal_versions(id, meal_id, version, section_id, title, status, availability_status)
         VALUES($1, $2, 1, $3, $4, 'DRAFT', 'AVAILABLE')
         ON CONFLICT (id) DO NOTHING`,
        [meal.versionId, meal.id, sectionId, meal.title],
      );
    }
    for (const item of resolvedItems) {
      await exec(
        `INSERT INTO meal_items(meal_version_id, default_exchange_member_id, exchange_units, position)
         VALUES($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [meal.versionId, item.memberId, item.exchangeUnits, item.position],
      );
    }
    await exec(
      `UPDATE meal_versions SET status = 'PUBLISHED' WHERE id = $1 AND status = 'DRAFT'`,
      [meal.versionId],
    );
  }
}
