import { MigrationInterface, QueryRunner } from 'typeorm';

export class VerifyAllIngredientsAndPublishDraftFoods1793448044000 implements MigrationInterface {
  name = 'VerifyAllIngredientsAndPublishDraftFoods1793448044000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE ingredients
        ALTER COLUMN verification_status SET DEFAULT 'VERIFIED';

      UPDATE ingredients
      SET verification_status = 'VERIFIED'
      WHERE verification_status <> 'VERIFIED';

      UPDATE food_versions fv
      SET status = 'PUBLISHED'
      FROM foods f
      WHERE fv.food_id = f.id
        AND fv.status = 'DRAFT'
        AND fv.deleted_at IS NULL
        AND NOT f.archived
        AND f.deleted_at IS NULL;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE ingredients
        ALTER COLUMN verification_status SET DEFAULT 'UNKNOWN';
    `);
  }
}
