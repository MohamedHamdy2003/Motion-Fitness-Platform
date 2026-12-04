import { MigrationInterface, QueryRunner } from 'typeorm';

export class QueryIndexTuning1793448033000 implements MigrationInterface {
  name = 'QueryIndexTuning1793448033000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      -- Missing hot-path & cleanup indexes
      CREATE INDEX IF NOT EXISTS users_created_id_idx
        ON users (created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS notifications_read_at_idx
        ON notifications (read_at)
        WHERE read_at IS NOT NULL;
      CREATE INDEX IF NOT EXISTS account_deletions_expires_idx
        ON account_deletions (expires_at);
      CREATE INDEX IF NOT EXISTS exercise_revisions_media_idx
        ON exercise_revisions (media_id)
        WHERE media_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS food_versions_media_idx
        ON food_versions (media_id)
        WHERE media_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS user_profiles_onboarded_idx
        ON user_profiles (user_id)
        WHERE onboarded_at IS NOT NULL;

      -- Drop exact duplicate & redundant indexes to reduce write overhead
      DROP INDEX IF EXISTS
        weight_logs_user_date_idx,
        program_version_months_idx,
        nutrition_day_version_idx,
        injuries_user,
        exercise_revisions_latest_idx,
        food_versions_latest_idx,
        food_exchange_group_versions_latest_idx,
        meal_versions_latest_idx,
        program_versions_latest_idx;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX IF EXISTS
        users_created_id_idx,
        notifications_read_at_idx,
        account_deletions_expires_idx,
        exercise_revisions_media_idx,
        food_versions_media_idx,
        user_profiles_onboarded_idx;

      CREATE INDEX IF NOT EXISTS weight_logs_user_date_idx
        ON weight_logs (user_id, local_date DESC);
      CREATE INDEX IF NOT EXISTS program_version_months_idx
        ON program_months (program_version_id, position);
      CREATE INDEX IF NOT EXISTS nutrition_day_version_idx
        ON nutrition_template_days (nutrition_plan_version_id, day_position);
      CREATE INDEX IF NOT EXISTS injuries_user
        ON user_injuries (user_id);
      CREATE INDEX IF NOT EXISTS exercise_revisions_latest_idx
        ON exercise_revisions (exercise_id, version DESC);
      CREATE INDEX IF NOT EXISTS food_versions_latest_idx
        ON food_versions (food_id, version DESC);
      CREATE INDEX IF NOT EXISTS food_exchange_group_versions_latest_idx
        ON food_exchange_group_versions (group_id, version DESC);
      CREATE INDEX IF NOT EXISTS meal_versions_latest_idx
        ON meal_versions (meal_id, version DESC);
      CREATE INDEX IF NOT EXISTS program_versions_latest_idx
        ON program_versions (program_id, version DESC);
    `);
  }
}
