import { MigrationInterface, QueryRunner } from 'typeorm';
import { LEGACY_NON_RFC_MEAL_SECTION_IDS } from '../../../modules/content/meal-sections';

export class FixMealSectionUuids1793448051000 implements MigrationInterface {
  name = 'FixMealSectionUuids1793448051000';

  async up(q: QueryRunner): Promise<void> {
    const existingRows = (await q.query(
      `SELECT id FROM meal_sections WHERE id = ANY($1::uuid[])`,
      [LEGACY_NON_RFC_MEAL_SECTION_IDS.map((item) => item.oldId)],
    )) as { id: string }[];
    if (!existingRows.length) return;

    const existingSet = new Set(existingRows.map((row) => row.id));
    await q.query(
      `ALTER TABLE meal_versions DISABLE TRIGGER immutable_meal_version`,
    );
    try {
      for (const entry of LEGACY_NON_RFC_MEAL_SECTION_IDS) {
        if (!existingSet.has(entry.oldId)) continue;

        // Temporarily archive the legacy row so the partial unique index
        // meal_sections_slug_active_idx (slug WHERE NOT archived) frees up.
        await q.query(
          `UPDATE meal_sections SET archived = true WHERE id = $1`,
          [entry.oldId],
        );

        await q.query(
          `INSERT INTO meal_sections(id, slug, title, archived)
           VALUES($1, $2, $3, false)
           ON CONFLICT (id) DO UPDATE
             SET slug = EXCLUDED.slug,
                 title = EXCLUDED.title,
                 archived = false`,
          [entry.newId, entry.slug, entry.title],
        );

        await q.query(
          `UPDATE meal_versions SET section_id = $1 WHERE section_id = $2`,
          [entry.newId, entry.oldId],
        );

        await q.query(`DELETE FROM meal_sections WHERE id = $1`, [entry.oldId]);
      }
    } finally {
      await q.query(
        `ALTER TABLE meal_versions ENABLE TRIGGER immutable_meal_version`,
      );
    }
  }

  async down(): Promise<void> {
    // Non-RFC-4122 UUIDs break strict Zod v4 validation; never downgrade back to broken IDs.
  }
}
