import { MigrationInterface, QueryRunner } from 'typeorm';
import { FOOD_CATEGORY_CODES } from '../../../modules/content/food-categories';

export class DynamicFoodExchangeSections1793448055000 implements MigrationInterface {
  name = 'DynamicFoodExchangeSections1793448055000';

  async up(q: QueryRunner): Promise<void> {
    // Allow foods to belong to any dynamic food exchange group without being restricted
    // to a hardcoded 8-value category enum. Existing foods keep their category values.
    await q.query(`
      ALTER TABLE foods
        DROP CONSTRAINT IF EXISTS foods_category_check;
      ALTER TABLE foods
        ALTER COLUMN category DROP NOT NULL;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    const allowedCategoriesSql = FOOD_CATEGORY_CODES.map((c) => `'${c}'`).join(
      ', ',
    );
    await q.query(`
      UPDATE foods
      SET category = 'CARBOHYDRATES'
      WHERE category IS NULL
         OR category NOT IN (${allowedCategoriesSql});

      ALTER TABLE foods
        ALTER COLUMN category SET NOT NULL;

      ALTER TABLE foods
        DROP CONSTRAINT IF EXISTS foods_category_check;

      ALTER TABLE foods
        ADD CONSTRAINT foods_category_check
        CHECK (category IN (${allowedCategoriesSql}));
    `);
  }
}
