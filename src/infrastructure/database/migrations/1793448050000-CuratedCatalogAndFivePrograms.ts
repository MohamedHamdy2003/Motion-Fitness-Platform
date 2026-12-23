import { MigrationInterface, QueryRunner } from 'typeorm';
import { syncCuratedCatalogExpansion } from '../seeds/curated-catalog-expansion';
import {
  hardDeleteLegacyPrograms,
  insertCuratedPrograms,
} from '../seeds/program-catalog';

export class CuratedCatalogAndFivePrograms1793448050000 implements MigrationInterface {
  name = 'CuratedCatalogAndFivePrograms1793448050000';

  async up(q: QueryRunner): Promise<void> {
    // 0. Allow editing exercises in place (no exercise versioning or archive workflow)
    //    and auto-publish any existing draft exercise revisions.
    await q.query(`
      DROP TRIGGER IF EXISTS immutable_exercise ON exercise_revisions;
      UPDATE exercise_revisions
      SET status = 'PUBLISHED'
      WHERE status = 'DRAFT' AND deleted_at IS NULL;
    `);

    // 1. Add curated gym exercises, USDA foods/ingredients, healthy-fat exchange group, and athletic meals
    //    without modifying any of the existing 34 exercises or uploaded videos.
    await syncCuratedCatalogExpansion(q);

    // 2. Hard-delete all legacy programs (including any mock user enrollments & dependent rows).
    await hardDeleteLegacyPrograms(q);

    // 3. Seed and publish the 5 curated 12-week (3-month) evidence-based programs.
    await insertCuratedPrograms(q);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TRIGGER IF EXISTS immutable_exercise ON exercise_revisions;
      CREATE TRIGGER immutable_exercise
        BEFORE UPDATE OR DELETE ON exercise_revisions
        FOR EACH ROW EXECUTE FUNCTION protect_published_content();
    `);
  }
}
