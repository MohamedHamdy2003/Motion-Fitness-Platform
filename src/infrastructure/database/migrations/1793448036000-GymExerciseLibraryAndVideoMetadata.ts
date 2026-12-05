import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MigrationInterface, QueryRunner } from 'typeorm';

function stableUuid(value: string): string {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const DELETED_HOME_SLUGS = [
  'resistance-band-row',
  'dumbbell-floor-press',
  'incline-push-up',
] as const;

const HOME_TO_GYM_REPLACEMENTS: Array<[string, string]> = [
  ['dumbbell-floor-press', 'incline-dumbbell-press'],
  ['incline-push-up', 'machine-chest-press'],
  ['resistance-band-row', 'seated-cable-row'],
];

export class GymExerciseLibraryAndVideoMetadata1793448036000 implements MigrationInterface {
  name = 'GymExerciseLibraryAndVideoMetadata1793448036000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE media_assets
        ADD COLUMN IF NOT EXISTS title text,
        ADD COLUMN IF NOT EXISTS description text,
        ADD COLUMN IF NOT EXISTS muscle_groups text[] NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS equipment text[] NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS duration_seconds numeric(6,2),
        ADD COLUMN IF NOT EXISTS width integer,
        ADD COLUMN IF NOT EXISTS height integer,
        ADD COLUMN IF NOT EXISTS thumbnail_media_id uuid REFERENCES media_assets(id) ON DELETE SET NULL;

      ALTER TABLE media_assets
        DROP CONSTRAINT IF EXISTS media_assets_title_check,
        ADD CONSTRAINT media_assets_title_check
          CHECK (title IS NULL OR length(trim(title)) BETWEEN 1 AND 160),
        DROP CONSTRAINT IF EXISTS media_assets_description_check,
        ADD CONSTRAINT media_assets_description_check
          CHECK (description IS NULL OR length(trim(description)) <= 2000),
        DROP CONSTRAINT IF EXISTS media_assets_duration_check,
        ADD CONSTRAINT media_assets_duration_check
          CHECK (duration_seconds IS NULL OR duration_seconds > 0),
        DROP CONSTRAINT IF EXISTS media_assets_width_check,
        ADD CONSTRAINT media_assets_width_check
          CHECK (width IS NULL OR width > 0),
        DROP CONSTRAINT IF EXISTS media_assets_height_check,
        ADD CONSTRAINT media_assets_height_check
          CHECK (height IS NULL OR height > 0);

      CREATE INDEX IF NOT EXISTS media_assets_video_library_idx
        ON media_assets (created_at DESC, id)
        WHERE library_asset AND NOT library_archived AND mime = 'video/mp4';
    `);

    const [{ count }] = (await q.query(
      `SELECT count(*)::int AS count FROM exercises`,
    )) as [{ count: number }];
    if (count === 0) return;

    const datasetPath = resolve(
      __dirname,
      '../seeds/data/exercise-library.v2.json',
    );
    const raw = readFileSync(datasetPath, 'utf8');
    const digest = createHash('sha256').update(raw).digest('hex');
    const dataset = JSON.parse(raw) as {
      datasetId: string;
      version: number;
      exercises: Array<{
        id: string;
        slug: string;
        content: Record<string, unknown>;
      }>;
    };

    await q.query(`
      ALTER TABLE exercise_revisions DISABLE TRIGGER immutable_exercise;
      ALTER TABLE workout_exercises DISABLE TRIGGER immutable_workout_exercise;
    `);

    try {
      for (const item of dataset.exercises) {
        const [row] = (await q.query(
          `INSERT INTO exercises(id, slug, archived)
           VALUES ($1, $2, false)
           ON CONFLICT (slug) DO UPDATE SET archived = false
           RETURNING id`,
          [item.id, item.slug],
        )) as [{ id: string }];

        const existingRevs = (await q.query(
          `SELECT id FROM exercise_revisions WHERE exercise_id = $1`,
          [row.id],
        )) as Array<{ id: string }>;

        if (existingRevs.length > 0) {
          await q.query(
            `UPDATE exercise_revisions
             SET content = jsonb_set(
               $2::jsonb,
               '{mediaId}',
               CASE WHEN media_id IS NULL THEN 'null'::jsonb ELSE to_jsonb(media_id::text) END
             )
             WHERE exercise_id = $1`,
            [row.id, JSON.stringify(item.content)],
          );
        } else {
          const revId = stableUuid(`motion-exercise-rev:${item.slug}:v1`);
          await q.query(
            `INSERT INTO exercise_revisions(id, exercise_id, version, revision, status, content, media_id)
             VALUES ($1, $2, 1, 1, 'PUBLISHED', $3::jsonb, NULL)
             ON CONFLICT (exercise_id, version) DO NOTHING`,
            [revId, row.id, JSON.stringify(item.content)],
          );
        }
      }

      for (const [oldSlug, replacementSlug] of HOME_TO_GYM_REPLACEMENTS) {
        await q.query(
          `WITH
            old_revs AS (
              SELECT er.id
              FROM exercise_revisions er
              JOIN exercises e ON e.id = er.exercise_id
              WHERE e.slug = $1
            ),
            replacement_rev AS (
              SELECT er.id
              FROM exercise_revisions er
              JOIN exercises e ON e.id = er.exercise_id
              WHERE e.slug = $2 AND er.status = 'PUBLISHED'
              ORDER BY er.version DESC
              LIMIT 1
            )
          UPDATE workout_exercises we
          SET exercise_revision_id = (SELECT id FROM replacement_rev)
          WHERE we.exercise_revision_id IN (SELECT id FROM old_revs)
            AND (SELECT id FROM replacement_rev) IS NOT NULL`,
          [oldSlug, replacementSlug],
        );
      }

      await q.query(
        `DELETE FROM exercise_revisions
         WHERE exercise_id IN (
           SELECT id FROM exercises WHERE slug = ANY($1::text[])
         )`,
        [DELETED_HOME_SLUGS],
      );

      await q.query(`DELETE FROM exercises WHERE slug = ANY($1::text[])`, [
        DELETED_HOME_SLUGS,
      ]);

      await q.query(
        `INSERT INTO content_seed_imports(dataset_id, version, digest)
         VALUES ($1, $2, $3)
         ON CONFLICT (dataset_id, version) DO UPDATE SET digest = EXCLUDED.digest`,
        [dataset.datasetId, dataset.version, digest],
      );
    } finally {
      await q.query(`
        ALTER TABLE workout_exercises ENABLE TRIGGER immutable_workout_exercise;
        ALTER TABLE exercise_revisions ENABLE TRIGGER immutable_exercise;
      `);
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX IF EXISTS media_assets_video_library_idx;
      ALTER TABLE media_assets
        DROP CONSTRAINT IF EXISTS media_assets_title_check,
        DROP CONSTRAINT IF EXISTS media_assets_description_check,
        DROP CONSTRAINT IF EXISTS media_assets_duration_check,
        DROP CONSTRAINT IF EXISTS media_assets_width_check,
        DROP CONSTRAINT IF EXISTS media_assets_height_check,
        DROP COLUMN IF EXISTS thumbnail_media_id,
        DROP COLUMN IF EXISTS height,
        DROP COLUMN IF EXISTS width,
        DROP COLUMN IF EXISTS duration_seconds,
        DROP COLUMN IF EXISTS equipment,
        DROP COLUMN IF EXISTS muscle_groups,
        DROP COLUMN IF EXISTS description,
        DROP COLUMN IF EXISTS title;
    `);
  }
}
