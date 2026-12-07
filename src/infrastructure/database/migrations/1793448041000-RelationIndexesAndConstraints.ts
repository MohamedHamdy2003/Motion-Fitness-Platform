import { MigrationInterface, QueryRunner } from 'typeorm';

export class RelationIndexesAndConstraints1793448041000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE INDEX IF NOT EXISTS meal_slots_default_meal_version_idx
        ON meal_slots (default_meal_version_id);

      CREATE INDEX IF NOT EXISTS scheduled_meals_selected_meal_idx
        ON scheduled_meals (selected_meal_version_id);
      CREATE INDEX IF NOT EXISTS scheduled_meals_original_meal_idx
        ON scheduled_meals (original_meal_version_id);
      CREATE INDEX IF NOT EXISTS scheduled_meals_meal_slot_idx
        ON scheduled_meals (meal_slot_id);

      CREATE INDEX IF NOT EXISTS scheduled_meal_items_orig_member_idx
        ON scheduled_meal_items (original_exchange_member_id);
      CREATE INDEX IF NOT EXISTS scheduled_meal_items_sel_member_idx
        ON scheduled_meal_items (selected_exchange_member_id);

      CREATE INDEX IF NOT EXISTS meal_item_substitutions_from_member_idx
        ON meal_item_substitutions (from_member_id);
      CREATE INDEX IF NOT EXISTS meal_item_substitutions_to_member_idx
        ON meal_item_substitutions (to_member_id);

      CREATE INDEX IF NOT EXISTS meal_substitutions_from_meal_idx
        ON meal_substitutions (from_meal_version_id);
      CREATE INDEX IF NOT EXISTS meal_substitutions_to_meal_idx
        ON meal_substitutions (to_meal_version_id);

      CREATE INDEX IF NOT EXISTS scheduled_days_plan_day_idx
        ON scheduled_days (plan_day_id);
      CREATE INDEX IF NOT EXISTS scheduled_days_nutrition_template_day_idx
        ON scheduled_days (nutrition_template_day_id);
      CREATE INDEX IF NOT EXISTS nutrition_days_template_day_idx
        ON nutrition_days (template_day_id);
      CREATE INDEX IF NOT EXISTS completed_training_months_plan_idx
        ON completed_training_months (monthly_plan_id);

      CREATE INDEX IF NOT EXISTS workout_set_logs_exercise_idx
        ON workout_set_logs (workout_exercise_id);
      CREATE INDEX IF NOT EXISTS workout_manual_completions_exercise_idx
        ON workout_manual_completions (workout_exercise_id);

      CREATE INDEX IF NOT EXISTS daily_steps_active_date_user_idx
        ON daily_steps (local_date, user_id)
        WHERE steps > 0 OR manually_completed;

      CREATE INDEX IF NOT EXISTS user_disliked_foods_food_idx
        ON user_disliked_foods (food_id);

      CREATE INDEX IF NOT EXISTS media_assets_thumbnail_idx
        ON media_assets (thumbnail_media_id)
        WHERE thumbnail_media_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS jobs_user_idx
        ON jobs (user_id)
        WHERE user_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS domain_events_user_idx
        ON domain_events (user_id)
        WHERE user_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS ai_rewrite_runs_user_idx
        ON ai_rewrite_runs (user_id)
        WHERE user_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS auth_challenges_user_idx
        ON auth_challenges (user_id)
        WHERE user_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS verification_tokens_user_idx
        ON verification_tokens (user_id);
      CREATE INDEX IF NOT EXISTS program_hint_versions_approved_by_idx
        ON program_hint_versions (approved_by)
        WHERE approved_by IS NOT NULL;

      ALTER TABLE scheduled_days
        DROP CONSTRAINT IF EXISTS scheduled_days_exemption_fitting_run_id_fkey,
        DROP CONSTRAINT IF EXISTS scheduled_days_completion_fitting_run_id_fkey,
        ADD CONSTRAINT scheduled_days_exemption_fitting_run_id_fkey
          FOREIGN KEY (exemption_fitting_run_id) REFERENCES daily_fitting_runs(id) ON DELETE SET NULL,
        ADD CONSTRAINT scheduled_days_completion_fitting_run_id_fkey
          FOREIGN KEY (completion_fitting_run_id) REFERENCES daily_fitting_runs(id) ON DELETE SET NULL;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE scheduled_days
        DROP CONSTRAINT IF EXISTS scheduled_days_exemption_fitting_run_id_fkey,
        DROP CONSTRAINT IF EXISTS scheduled_days_completion_fitting_run_id_fkey,
        ADD CONSTRAINT scheduled_days_exemption_fitting_run_id_fkey
          FOREIGN KEY (exemption_fitting_run_id) REFERENCES daily_fitting_runs(id),
        ADD CONSTRAINT scheduled_days_completion_fitting_run_id_fkey
          FOREIGN KEY (completion_fitting_run_id) REFERENCES daily_fitting_runs(id);

      DROP INDEX IF EXISTS
        program_hint_versions_approved_by_idx,
        verification_tokens_user_idx,
        auth_challenges_user_idx,
        ai_rewrite_runs_user_idx,
        domain_events_user_idx,
        jobs_user_idx,
        media_assets_thumbnail_idx,
        user_disliked_foods_food_idx,
        daily_steps_active_date_user_idx,
        workout_manual_completions_exercise_idx,
        workout_set_logs_exercise_idx,
        completed_training_months_plan_idx,
        nutrition_days_template_day_idx,
        scheduled_days_nutrition_template_day_idx,
        scheduled_days_plan_day_idx,
        meal_substitutions_to_meal_idx,
        meal_substitutions_from_meal_idx,
        meal_item_substitutions_to_member_idx,
        meal_item_substitutions_from_member_idx,
        scheduled_meal_items_sel_member_idx,
        scheduled_meal_items_orig_member_idx,
        scheduled_meals_meal_slot_idx,
        scheduled_meals_original_meal_idx,
        scheduled_meals_selected_meal_idx,
        meal_slots_default_meal_version_idx;
    `);
  }
}
