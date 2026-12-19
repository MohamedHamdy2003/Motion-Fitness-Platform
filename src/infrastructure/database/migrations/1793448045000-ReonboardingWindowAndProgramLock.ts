import { MigrationInterface, QueryRunner } from 'typeorm';

export class ReonboardingWindowAndProgramLock1793448045000 implements MigrationInterface {
  name = 'ReonboardingWindowAndProgramLock1793448045000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE user_profiles
        ADD COLUMN IF NOT EXISTS program_change_count integer NOT NULL DEFAULT 0 CHECK (program_change_count >= 0),
        ADD COLUMN IF NOT EXISTS program_change_used_at timestamptz;

      ALTER TABLE program_enrollments
        ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'INITIAL' CHECK (origin IN ('INITIAL', 'CORRECTION', 'POST_COMPLETION'));

      ALTER TABLE recommendation_runs
        ADD COLUMN IF NOT EXISTS trigger_reason text NOT NULL DEFAULT 'INITIAL' CHECK (trigger_reason IN ('INITIAL', 'CORRECTION', 'POST_COMPLETION'));

      -- Backfill existing users whose current active enrollment replaced an incomplete previous enrollment.
      UPDATE user_profiles up
      SET program_change_count = 1,
          program_change_used_at = COALESCE(up.program_change_used_at, replaced.created_at)
      FROM (
        SELECT e.user_id, e.created_at
        FROM program_enrollments e
        WHERE e.ended_at IS NULL
          AND EXISTS (
            SELECT 1
            FROM program_enrollments prev
            WHERE prev.user_id = e.user_id
              AND prev.ended_at IS NOT NULL
              AND prev.id <> e.id
              AND NOT (
                (SELECT count(*)::int FROM monthly_plans mp WHERE mp.program_version_id = prev.program_version_id) > 0
                AND (SELECT count(*)::int FROM completed_training_months cm WHERE cm.enrollment_id = prev.id)
                  >= (SELECT count(*)::int FROM monthly_plans mp WHERE mp.program_version_id = prev.program_version_id)
              )
          )
      ) replaced
      WHERE up.user_id = replaced.user_id
        AND up.program_change_count = 0;

      UPDATE program_enrollments e
      SET origin = 'CORRECTION'
      FROM user_profiles up
      WHERE e.user_id = up.user_id
        AND e.ended_at IS NULL
        AND up.program_change_count >= 1
        AND e.origin = 'INITIAL';
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE recommendation_runs DROP COLUMN IF EXISTS trigger_reason;
      ALTER TABLE program_enrollments DROP COLUMN IF EXISTS origin;
      ALTER TABLE user_profiles
        DROP COLUMN IF EXISTS program_change_used_at,
        DROP COLUMN IF EXISTS program_change_count;
    `);
  }
}
