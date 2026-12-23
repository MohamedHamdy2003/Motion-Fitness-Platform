import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  CURATED_FOOD_CATALOG,
  CURATED_MEAL_PREPARATION_STEPS,
  FOOD_CATEGORY_CODES,
  inferFoodCategoryFromLegacy,
} from '../../../modules/content/food-categories';

export class UnifiedFoodLibraryAndMealPrep1793448053000 implements MigrationInterface {
  name = 'UnifiedFoodLibraryAndMealPrep1793448053000';

  async up(q: QueryRunner): Promise<void> {
    // 1. Create direct food_allergens join table + category/dietary_tags on foods
    //    + preparation_steps & optional media_id on meal_versions.
    await q.query(`
      CREATE TABLE IF NOT EXISTS food_allergens (
        food_id uuid NOT NULL REFERENCES foods(id) ON DELETE CASCADE,
        allergen_code text NOT NULL REFERENCES allergens(code),
        PRIMARY KEY (food_id, allergen_code)
      );
      CREATE INDEX IF NOT EXISTS idx_food_allergens_code
        ON food_allergens (allergen_code);

      ALTER TABLE foods
        ADD COLUMN IF NOT EXISTS category text,
        ADD COLUMN IF NOT EXISTS dietary_tags text[] NOT NULL DEFAULT '{}'::text[];

      ALTER TABLE meal_versions
        ADD COLUMN IF NOT EXISTS preparation_steps text[] NOT NULL DEFAULT '{}'::text[],
        ADD COLUMN IF NOT EXISTS media_id uuid REFERENCES media_assets(id);

      CREATE INDEX IF NOT EXISTS idx_meal_versions_media_id
        ON meal_versions (media_id)
        WHERE media_id IS NOT NULL;
    `);

    // 2. Migrate allergen links from each food's latest active version -> food_allergens.
    await q.query(`
      INSERT INTO food_allergens (food_id, allergen_code)
      SELECT DISTINCT fv.food_id, ia.allergen_code
      FROM (
        SELECT DISTINCT ON (food_id) id, food_id
        FROM food_versions
        WHERE deleted_at IS NULL
        ORDER BY food_id, version DESC
      ) fv
      JOIN food_ingredients fi ON fi.food_version_id = fv.id
      JOIN ingredient_allergens ia ON ia.ingredient_id = fi.ingredient_id
      ON CONFLICT DO NOTHING;
    `);

    // 3. Copy dietary_tags from linked ingredients onto foods.
    await q.query(`
      UPDATE foods f
      SET dietary_tags = COALESCE(sub.tags, '{}'::text[])
      FROM (
        SELECT fv.food_id,
               ARRAY(
                 SELECT DISTINCT tag
                 FROM food_ingredients fi
                 JOIN ingredients i ON i.id = fi.ingredient_id
                 CROSS JOIN LATERAL unnest(i.dietary_tags) AS tag
                 WHERE fi.food_version_id = fv.id
                 ORDER BY tag
               ) AS tags
        FROM (
          SELECT DISTINCT ON (food_id) id, food_id
          FROM food_versions
          WHERE deleted_at IS NULL
          ORDER BY food_id, version DESC
        ) fv
      ) sub
      WHERE f.id = sub.food_id
        AND cardinality(f.dietary_tags) = 0;
    `);

    // 4. Preserve user disliked-food preferences by mapping legacy ingredient IDs -> latest active food IDs.
    await q.query(`
      WITH latest_versions AS (
        SELECT DISTINCT ON (fv.food_id) fv.id, fv.food_id
        FROM food_versions fv
        JOIN foods f ON f.id = fv.food_id
        WHERE fv.deleted_at IS NULL
          AND f.deleted_at IS NULL
          AND NOT f.archived
        ORDER BY fv.food_id, fv.version DESC
      ),
      mapped AS (
        SELECT DISTINCT udf.user_id, udf.food_id AS ingredient_id, lv.food_id AS target_food_id
        FROM user_disliked_foods udf
        JOIN food_reference_items fri ON fri.id = udf.food_id AND fri.kind = 'INGREDIENT'
        JOIN food_ingredients fi ON fi.ingredient_id = udf.food_id
        JOIN latest_versions lv ON lv.id = fi.food_version_id
      ),
      inserted AS (
        INSERT INTO user_disliked_foods (user_id, food_id)
        SELECT DISTINCT user_id, target_food_id
        FROM mapped
        ON CONFLICT (user_id, food_id) DO NOTHING
      )
      DELETE FROM user_disliked_foods udf
      USING mapped m
      WHERE udf.user_id = m.user_id
        AND udf.food_id = m.ingredient_id;
    `);

    // 5. Assign canonical categories, purify food names, and strip deprecated fields
    //    (description, preparation, preparationState, prepMinutes, mediaId, ingredients) from foods.
    const foodRows = (await q.query(`
      SELECT f.id,
             f.slug,
             f.category,
             f.dietary_tags,
             fv.id AS version_id,
             fv.content
      FROM foods f
      LEFT JOIN LATERAL (
        SELECT id, content
        FROM food_versions
        WHERE food_id = f.id AND deleted_at IS NULL
        ORDER BY version DESC
        LIMIT 1
      ) fv ON true
    `)) as Array<{
      id: string;
      slug: string;
      category: string | null;
      dietary_tags: string[] | null;
      version_id: string | null;
      content: Record<string, unknown> | null;
    }>;

    for (const row of foodRows) {
      const curated = CURATED_FOOD_CATALOG[row.slug];
      const existingContent = (row.content ?? {}) as Record<string, unknown>;
      const category =
        curated?.category ??
        row.category ??
        inferFoodCategoryFromLegacy({
          slug: row.slug,
          title:
            typeof existingContent.title === 'string'
              ? existingContent.title
              : row.slug,
          dietaryTags: row.dietary_tags ?? [],
          proteinG100g:
            typeof existingContent.proteinG100g === 'number'
              ? existingContent.proteinG100g
              : null,
          carbohydrateG100g:
            typeof existingContent.carbohydrateG100g === 'number'
              ? existingContent.carbohydrateG100g
              : null,
          fatG100g:
            typeof existingContent.fatG100g === 'number'
              ? existingContent.fatG100g
              : null,
        });

      const cleanTitle =
        curated?.title ??
        (typeof existingContent.title === 'string' &&
        existingContent.title.trim()
          ? existingContent.title.trim()
          : row.slug);

      await q.query(`UPDATE foods SET category = $2 WHERE id = $1`, [
        row.id,
        category,
      ]);

      await q.query(
        `UPDATE food_reference_items SET name = $2, description = NULL WHERE id = $1`,
        [row.id, cleanTitle],
      );

      // Clean every active food_version snapshot for this food
      const versions = (await q.query(
        `SELECT id, content FROM food_versions WHERE food_id = $1 AND deleted_at IS NULL`,
        [row.id],
      )) as Array<{ id: string; content: Record<string, unknown> | null }>;

      for (const ver of versions) {
        const c = (ver.content ?? {}) as Record<string, unknown>;
        const cleanedContent = {
          title:
            curated?.title ??
            (typeof c.title === 'string' ? c.title : cleanTitle),
          category,
          energyKcal100g: c.energyKcal100g ?? null,
          proteinG100g: c.proteinG100g ?? null,
          carbohydrateG100g: c.carbohydrateG100g ?? null,
          fatG100g: c.fatG100g ?? null,
          fiberG100g: c.fiberG100g ?? null,
          nutrientSource: c.nutrientSource ?? {
            title: 'Motion Nutrition Library',
            reference: 'https://motionkw.tech/library/foods',
            licenseNotes: 'Motion-authored food nutrition reference.',
          },
        };
        await q.query(
          `UPDATE food_versions SET content = $2::jsonb, media_id = NULL WHERE id = $1`,
          [ver.id, JSON.stringify(cleanedContent)],
        );
      }
    }

    // 6. Enforce category integrity constraint & index on foods.
    const allowedCategoriesSql = FOOD_CATEGORY_CODES.map((c) => `'${c}'`).join(
      ', ',
    );
    await q.query(`
      ALTER TABLE foods
        ALTER COLUMN category SET NOT NULL;

      ALTER TABLE foods
        DROP CONSTRAINT IF EXISTS foods_category_check;

      ALTER TABLE foods
        ADD CONSTRAINT foods_category_check
        CHECK (category IN (${allowedCategoriesSql}));

      CREATE INDEX IF NOT EXISTS idx_foods_category
        ON foods (category)
        WHERE deleted_at IS NULL;
    `);

    // 7. Populate realistic step-by-step preparation instructions on all 28 curated meals.
    for (const [slug, steps] of Object.entries(
      CURATED_MEAL_PREPARATION_STEPS,
    )) {
      await q.query(
        `UPDATE meal_versions mv
         SET preparation_steps = $2::text[]
         FROM meals m
         WHERE mv.meal_id = m.id
           AND m.slug = $1
           AND mv.deleted_at IS NULL
           AND cardinality(mv.preparation_steps) = 0`,
        [slug, [...steps]],
      );
    }

    // 8. Update available_food_references view so public /references/foods exposes ONLY
    //    active published foods (eliminating duplicate INGREDIENT + FOOD entries).
    await q.query(`
      CREATE OR REPLACE VIEW available_food_references AS
      SELECT r.*
      FROM food_reference_items r
      JOIN foods f ON f.id = r.id
      WHERE r.kind = 'FOOD'
        AND NOT f.archived
        AND f.deleted_at IS NULL
        AND EXISTS (
          SELECT 1
          FROM food_versions v
          WHERE v.food_id = f.id
            AND v.deleted_at IS NULL
            AND v.status = 'PUBLISHED'
        );
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE VIEW available_food_references AS
      SELECT r.*
      FROM food_reference_items r
      WHERE NOT EXISTS (
        SELECT 1 FROM ingredients i WHERE i.id = r.id AND i.archived
      )
      AND (
        NOT EXISTS (SELECT 1 FROM foods f WHERE f.id = r.id)
        OR EXISTS (
          SELECT 1
          FROM foods f
          JOIN food_versions v ON v.food_id = f.id
          WHERE f.id = r.id
            AND NOT f.archived
            AND f.deleted_at IS NULL
            AND v.deleted_at IS NULL
            AND v.status = 'PUBLISHED'
        )
      );

      DROP INDEX IF EXISTS idx_meal_versions_media_id;
      ALTER TABLE meal_versions
        DROP COLUMN IF EXISTS media_id,
        DROP COLUMN IF EXISTS preparation_steps;

      DROP INDEX IF EXISTS idx_foods_category;
      ALTER TABLE foods
        DROP CONSTRAINT IF EXISTS foods_category_check,
        DROP COLUMN IF EXISTS dietary_tags,
        DROP COLUMN IF EXISTS category;

      DROP TABLE IF EXISTS food_allergens;
    `);
  }
}
