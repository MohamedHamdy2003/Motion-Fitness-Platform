import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  EXTRA_SEEDED_MEALS,
  syncCanonicalMealSectionsAndMeals,
} from '../../../modules/content/meal-sections';

export class FixedMealSectionsAndMeals1793448049000 implements MigrationInterface {
  name = 'FixedMealSectionsAndMeals1793448049000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE meal_slots ALTER COLUMN local_time DROP NOT NULL;
      ALTER TABLE scheduled_meals ALTER COLUMN local_time DROP NOT NULL;
      UPDATE meal_slots SET local_time = NULL WHERE meal_type IN ('PRE_WORKOUT', 'POST_WORKOUT');
      UPDATE scheduled_meals SET local_time = NULL WHERE meal_type IN ('PRE_WORKOUT', 'POST_WORKOUT');
    `);

    // Allow reassigning legacy published meal_versions from main-meals into lunch/dinner safely.
    await q.query(
      `ALTER TABLE meal_versions DISABLE TRIGGER immutable_meal_version`,
    );
    try {
      await syncCanonicalMealSectionsAndMeals(q);
    } finally {
      await q.query(
        `ALTER TABLE meal_versions ENABLE TRIGGER immutable_meal_version`,
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    const extraSlugs = EXTRA_SEEDED_MEALS.map((m) => m.slug);
    await q.query(
      `DELETE FROM meals
       WHERE slug = ANY($1::text[])
         AND NOT EXISTS (
           SELECT 1
           FROM meal_versions mv
           JOIN meal_slots ms ON ms.default_meal_version_id = mv.id
           WHERE mv.meal_id = meals.id
         )`,
      [extraSlugs],
    );
    await q.query(`
      UPDATE meal_slots SET local_time = '16:30'::time WHERE local_time IS NULL;
      UPDATE scheduled_meals SET local_time = '16:30'::time WHERE local_time IS NULL;
      ALTER TABLE meal_slots ALTER COLUMN local_time SET NOT NULL;
      ALTER TABLE scheduled_meals ALTER COLUMN local_time SET NOT NULL;
    `);
  }
}
