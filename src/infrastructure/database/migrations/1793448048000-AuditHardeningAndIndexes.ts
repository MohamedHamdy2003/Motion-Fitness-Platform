import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  SEEDED_FAQ_ENTRIES,
  SEEDED_LEGAL_DOCUMENTS,
} from '../seeds/support-content';

export class AuditHardeningAndIndexes1793448048000 implements MigrationInterface {
  name = 'AuditHardeningAndIndexes1793448048000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      -- 1. Subscriptions out-of-order webhook protection & anti-abuse trial grants
      ALTER TABLE user_subscriptions
        ADD COLUMN IF NOT EXISTS last_event_occurred_at timestamptz;

      CREATE TABLE IF NOT EXISTS trial_grants (
        identity_hash text PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('EMAIL', 'GOOGLE', 'APPLE')),
        granted_at timestamptz NOT NULL DEFAULT now()
      );

      -- 2. Immutable enrollment initial_timezone for 7-day re-onboarding window
      ALTER TABLE program_enrollments
        ADD COLUMN IF NOT EXISTS initial_timezone text;

      UPDATE program_enrollments
      SET initial_timezone = timezone
      WHERE initial_timezone IS NULL;

      ALTER TABLE program_enrollments
        ALTER COLUMN initial_timezone SET NOT NULL;

      -- 3. Make scheduled_days (enrollment_id, plan_day_id) deferrable so future weekday swaps update atomically
      ALTER TABLE scheduled_days
        DROP CONSTRAINT IF EXISTS scheduled_days_enrollment_id_plan_day_id_key;

      ALTER TABLE scheduled_days
        ADD CONSTRAINT scheduled_days_enrollment_id_plan_day_id_key
        UNIQUE (enrollment_id, plan_day_id) DEFERRABLE INITIALLY DEFERRED;

      -- 4. Partial unique slug indexes for soft-deleted ingredients and meal sections
      ALTER TABLE ingredients DROP CONSTRAINT IF EXISTS ingredients_slug_key;
      CREATE UNIQUE INDEX IF NOT EXISTS ingredients_slug_active_idx
        ON ingredients (slug) WHERE NOT archived;

      ALTER TABLE meal_sections DROP CONSTRAINT IF EXISTS meal_sections_slug_key;
      CREATE UNIQUE INDEX IF NOT EXISTS meal_sections_slug_active_idx
        ON meal_sections (slug) WHERE NOT archived;

      -- 5. Allergens ghost-reference cleanup & active case-insensitive label uniqueness
      DELETE FROM ingredient_allergens ia
      USING ingredients i
      WHERE ia.ingredient_id = i.id AND i.archived;

      DELETE FROM allergens a
      WHERE NOT a.active
        AND NOT EXISTS (SELECT 1 FROM user_allergies ua WHERE ua.allergen_code = a.code)
        AND NOT EXISTS (SELECT 1 FROM ingredient_allergens ia WHERE ia.allergen_code = a.code);

      CREATE UNIQUE INDEX IF NOT EXISTS allergens_active_label_uniq
        ON allergens (lower(btrim(label))) WHERE active;

      -- 6. Clear stale ingredient descriptions & sync food_reference_items from latest published food_versions
      UPDATE food_reference_items
      SET description = NULL
      WHERE kind = 'INGREDIENT' AND description IS NOT NULL;

      UPDATE food_reference_items fri
      SET name = COALESCE(NULLIF(btrim(latest.content->>'title'), ''), fri.name),
          description = NULLIF(btrim(COALESCE(latest.content->>'description', '')), '')
      FROM (
        SELECT DISTINCT ON (fv.food_id)
               fv.food_id,
               fv.content
        FROM food_versions fv
        JOIN foods f ON f.id = fv.food_id
        WHERE fv.deleted_at IS NULL
          AND fv.status = 'PUBLISHED'
          AND f.deleted_at IS NULL
          AND NOT f.archived
        ORDER BY fv.food_id, fv.version DESC
      ) latest
      WHERE fri.id = latest.food_id
        AND fri.kind = 'FOOD';

      -- 7. Deduplicate any same-day check-ins and enforce one check-in per user/day
      DELETE FROM user_check_ins older
      USING user_check_ins newer
      WHERE older.user_id = newer.user_id
        AND older.local_date = newer.local_date
        AND (older.created_at < newer.created_at OR (older.created_at = newer.created_at AND older.id < newer.id));

      CREATE UNIQUE INDEX IF NOT EXISTS user_check_ins_user_date_uniq
        ON user_check_ins (user_id, local_date);

      -- 8. Targeted lookup and FK cascade performance indexes
      CREATE INDEX IF NOT EXISTS ingredient_allergens_allergen_idx
        ON ingredient_allergens (allergen_code);

      CREATE INDEX IF NOT EXISTS user_allergies_allergen_idx
        ON user_allergies (allergen_code);

      CREATE INDEX IF NOT EXISTS verification_tokens_session_idx
        ON verification_tokens (session_id) WHERE session_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS media_assets_pending_created_idx
        ON media_assets (created_at) WHERE status = 'PENDING';

      CREATE INDEX IF NOT EXISTS user_profiles_avatar_media_idx
        ON user_profiles (avatar_media_id) WHERE avatar_media_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS user_check_ins_enrollment_idx
        ON user_check_ins (enrollment_id) WHERE enrollment_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS scheduled_days_exemption_fit_idx
        ON scheduled_days (exemption_fitting_run_id) WHERE exemption_fitting_run_id IS NOT NULL;

      CREATE INDEX IF NOT EXISTS scheduled_days_completion_fit_idx
        ON scheduled_days (completion_fitting_run_id) WHERE completion_fitting_run_id IS NOT NULL;
    `);

    // 9. Refresh seeded store-compliant FAQ & Legal documents safely without violating one_active_legal_doc_per_locale
    for (const faq of SEEDED_FAQ_ENTRIES) {
      await q.query(
        `INSERT INTO faq_entries(id,category,question_ar,answer_ar,question_en,answer_en,display_order,active)
         VALUES($1,$2,$3,$4,$5,$6,$7,true)
         ON CONFLICT(id) DO UPDATE SET
           category = EXCLUDED.category,
           question_ar = EXCLUDED.question_ar,
           answer_ar = EXCLUDED.answer_ar,
           question_en = EXCLUDED.question_en,
           answer_en = EXCLUDED.answer_en,
           display_order = EXCLUDED.display_order`,
        [
          faq.id,
          faq.category,
          faq.questionAr,
          faq.answerAr,
          faq.questionEn,
          faq.answerEn,
          faq.displayOrder,
        ],
      );
    }

    for (const doc of SEEDED_LEGAL_DOCUMENTS) {
      await q.query(
        `INSERT INTO legal_documents(id,type,version,locale,title,content,active)
         SELECT $1,$2,$3,$4,$5,$6,
                NOT EXISTS (
                  SELECT 1 FROM legal_documents ld
                  WHERE ld.type=$2 AND ld.locale=$4 AND ld.active
                )
         ON CONFLICT(type,version,locale) DO UPDATE SET
           title = EXCLUDED.title,
           content = EXCLUDED.content`,
        [doc.id, doc.type, doc.version, doc.locale, doc.title, doc.content],
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP INDEX IF EXISTS scheduled_days_completion_fit_idx;
      DROP INDEX IF EXISTS scheduled_days_exemption_fit_idx;
      DROP INDEX IF EXISTS user_check_ins_enrollment_idx;
      DROP INDEX IF EXISTS user_profiles_avatar_media_idx;
      DROP INDEX IF EXISTS media_assets_pending_created_idx;
      DROP INDEX IF EXISTS verification_tokens_session_idx;
      DROP INDEX IF EXISTS user_allergies_allergen_idx;
      DROP INDEX IF EXISTS ingredient_allergens_allergen_idx;
      DROP INDEX IF EXISTS user_check_ins_user_date_uniq;
      DROP INDEX IF EXISTS allergens_active_label_uniq;
      DROP INDEX IF EXISTS meal_sections_slug_active_idx;
      DROP INDEX IF EXISTS ingredients_slug_active_idx;

      ALTER TABLE scheduled_days
        DROP CONSTRAINT IF EXISTS scheduled_days_enrollment_id_plan_day_id_key;
      ALTER TABLE scheduled_days
        ADD CONSTRAINT scheduled_days_enrollment_id_plan_day_id_key
        UNIQUE (enrollment_id, plan_day_id);

      ALTER TABLE program_enrollments DROP COLUMN IF EXISTS initial_timezone;
      DROP TABLE IF EXISTS trial_grants;
      ALTER TABLE user_subscriptions DROP COLUMN IF EXISTS last_event_occurred_at;
    `);
  }
}
