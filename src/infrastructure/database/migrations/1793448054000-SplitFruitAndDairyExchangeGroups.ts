import { MigrationInterface, QueryRunner } from 'typeorm';
import { syncSixCanonicalFoodExchangeGroups } from '../../../modules/content/food-exchange-groups';

export class SplitFruitAndDairyExchangeGroups1793448054000 implements MigrationInterface {
  name = 'SplitFruitAndDairyExchangeGroups1793448054000';

  async up(q: QueryRunner): Promise<void> {
    await syncSixCanonicalFoodExchangeGroups(q);
  }

  async down(q: QueryRunner): Promise<void> {
    // Restore previous display titles for base exchange groups without breaking meal item FKs.
    await q.query(`
      UPDATE food_exchange_group_versions gv
      SET title = CASE g.slug
        WHEN 'protein-options' THEN 'Protein Exchange Options'
        WHEN 'carbohydrate-options' THEN 'Carbohydrate & Fruit Options'
        ELSE gv.title
      END
      FROM food_exchange_groups g
      WHERE gv.group_id = g.id
        AND g.slug IN ('protein-options', 'carbohydrate-options')
        AND gv.deleted_at IS NULL;
    `);
  }
}
