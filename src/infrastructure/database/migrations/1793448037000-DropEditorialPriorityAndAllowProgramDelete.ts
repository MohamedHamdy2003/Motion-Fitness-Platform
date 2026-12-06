import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropEditorialPriorityAndAllowProgramDelete1793448037000 implements MigrationInterface {
  name = 'DropEditorialPriorityAndAllowProgramDelete1793448037000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE program_versions
        DROP COLUMN IF EXISTS editorial_priority;

      CREATE OR REPLACE FUNCTION protect_published_program_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN
          IF current_setting('motion.allow_program_delete', true) = 'on' AND (
            TG_OP = 'DELETE' OR (
              TG_OP = 'UPDATE'
              AND NEW.approved_hint_version_id IS NULL
              AND (to_jsonb(NEW) - 'approved_hint_version_id') = (to_jsonb(OLD) - 'approved_hint_version_id')
            )
          ) THEN
            RETURN COALESCE(NEW, OLD);
          END IF;
          RAISE EXCEPTION 'Published program version is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_nutrition_plan_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN
          IF TG_OP = 'DELETE' AND current_setting('motion.allow_program_delete', true) = 'on' THEN
            RETURN OLD;
          END IF;
          RAISE EXCEPTION 'Published nutrition plan version is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_workout_revision() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN
          IF TG_OP = 'DELETE' AND current_setting('motion.allow_program_delete', true) = 'on' THEN
            RETURN OLD;
          END IF;
          RAISE EXCEPTION 'Published workout revision is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_program_children() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE target_id uuid; kind_id uuid;
      BEGIN
        IF TG_OP = 'DELETE' AND current_setting('motion.allow_program_delete', true) = 'on' THEN
          RETURN OLD;
        END IF;
        IF TG_TABLE_NAME='nutrition_template_days' THEN
          kind_id := CASE WHEN TG_OP='DELETE' THEN OLD.nutrition_plan_version_id ELSE NEW.nutrition_plan_version_id END;
          IF EXISTS(SELECT 1 FROM nutrition_plan_versions WHERE id=kind_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published nutrition plan structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='meal_slots' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.template_day_id ELSE NEW.template_day_id END;
          SELECT nutrition_plan_version_id INTO kind_id FROM nutrition_template_days WHERE id=target_id;
          IF EXISTS(SELECT 1 FROM nutrition_plan_versions WHERE id=kind_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published nutrition plan structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='workout_exercises' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.workout_revision_id ELSE NEW.workout_revision_id END;
          IF EXISTS(SELECT 1 FROM workout_revisions WHERE id=target_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published workout structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='monthly_plans' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.program_version_id ELSE NEW.program_version_id END;
          IF EXISTS(SELECT 1 FROM program_versions WHERE id=target_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published program structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='plan_weeks' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.monthly_plan_id ELSE NEW.monthly_plan_id END;
          IF EXISTS(SELECT 1 FROM monthly_plans mp JOIN program_versions pv ON pv.id=mp.program_version_id WHERE mp.id=target_id AND pv.status='PUBLISHED') THEN RAISE EXCEPTION 'Published program structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='plan_days' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.week_id ELSE NEW.week_id END;
          IF EXISTS(SELECT 1 FROM plan_weeks w JOIN monthly_plans mp ON mp.id=w.monthly_plan_id JOIN program_versions pv ON pv.id=mp.program_version_id WHERE w.id=target_id AND pv.status='PUBLISHED') THEN RAISE EXCEPTION 'Published program structure is immutable'; END IF;
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_program_eligibility() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        old_version uuid;
        new_version uuid;
        version_status text;
      BEGIN
        IF TG_OP = 'DELETE' AND current_setting('motion.allow_program_delete', true) = 'on' THEN
          RETURN OLD;
        END IF;
        IF TG_OP <> 'INSERT' THEN old_version := OLD.program_version_id; END IF;
        IF TG_OP <> 'DELETE' THEN new_version := NEW.program_version_id; END IF;
        FOR version_status IN
          SELECT status FROM program_versions
          WHERE id IN (old_version, new_version)
          ORDER BY id FOR SHARE
        LOOP
          IF version_status = 'PUBLISHED' THEN
            RAISE EXCEPTION 'Published program eligibility is immutable' USING ERRCODE = '23514';
          END IF;
        END LOOP;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END $$;

      CREATE OR REPLACE FUNCTION protect_approved_program_hint() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP='DELETE' THEN
          IF current_setting('motion.allow_program_delete', true) = 'on' THEN
            RETURN OLD;
          END IF;
          IF OLD.status='APPROVED' THEN RAISE EXCEPTION 'Approved program hint is immutable'; END IF;
          RETURN OLD;
        END IF;

        IF TG_OP='UPDATE' AND OLD.status='APPROVED' THEN
          IF OLD.approved_by IS NOT NULL AND NEW.approved_by IS NULL
             AND (to_jsonb(NEW) - 'approved_by') = (to_jsonb(OLD) - 'approved_by')
             AND NOT EXISTS (SELECT 1 FROM users WHERE id=OLD.approved_by) THEN
            RETURN NEW;
          END IF;
          RAISE EXCEPTION 'Approved program hint is immutable';
        END IF;

        IF NEW.status='APPROVED' AND NEW.approved_by IS NULL THEN
          RAISE EXCEPTION 'A program hint requires an approver at approval';
        END IF;
        RETURN NEW;
      END $$;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE FUNCTION protect_published_program_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN RAISE EXCEPTION 'Published program version is immutable'; END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_nutrition_plan_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN RAISE EXCEPTION 'Published nutrition plan version is immutable'; END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_workout_revision() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN RAISE EXCEPTION 'Published workout revision is immutable'; END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_program_children() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE target_id uuid; kind_id uuid;
      BEGIN
        IF TG_TABLE_NAME='nutrition_template_days' THEN
          kind_id := CASE WHEN TG_OP='DELETE' THEN OLD.nutrition_plan_version_id ELSE NEW.nutrition_plan_version_id END;
          IF EXISTS(SELECT 1 FROM nutrition_plan_versions WHERE id=kind_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published nutrition plan structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='meal_slots' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.template_day_id ELSE NEW.template_day_id END;
          SELECT nutrition_plan_version_id INTO kind_id FROM nutrition_template_days WHERE id=target_id;
          IF EXISTS(SELECT 1 FROM nutrition_plan_versions WHERE id=kind_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published nutrition plan structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='workout_exercises' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.workout_revision_id ELSE NEW.workout_revision_id END;
          IF EXISTS(SELECT 1 FROM workout_revisions WHERE id=target_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published workout structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='monthly_plans' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.program_version_id ELSE NEW.program_version_id END;
          IF EXISTS(SELECT 1 FROM program_versions WHERE id=target_id AND status='PUBLISHED') THEN RAISE EXCEPTION 'Published program structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='plan_weeks' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.monthly_plan_id ELSE NEW.monthly_plan_id END;
          IF EXISTS(SELECT 1 FROM monthly_plans mp JOIN program_versions pv ON pv.id=mp.program_version_id WHERE mp.id=target_id AND pv.status='PUBLISHED') THEN RAISE EXCEPTION 'Published program structure is immutable'; END IF;
        ELSIF TG_TABLE_NAME='plan_days' THEN
          target_id := CASE WHEN TG_OP='DELETE' THEN OLD.week_id ELSE NEW.week_id END;
          IF EXISTS(SELECT 1 FROM plan_weeks w JOIN monthly_plans mp ON mp.id=w.monthly_plan_id JOIN program_versions pv ON pv.id=mp.program_version_id WHERE w.id=target_id AND pv.status='PUBLISHED') THEN RAISE EXCEPTION 'Published program structure is immutable'; END IF;
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_program_eligibility() RETURNS trigger
      LANGUAGE plpgsql AS $$
      DECLARE
        old_version uuid;
        new_version uuid;
        version_status text;
      BEGIN
        IF TG_OP <> 'INSERT' THEN old_version := OLD.program_version_id; END IF;
        IF TG_OP <> 'DELETE' THEN new_version := NEW.program_version_id; END IF;
        FOR version_status IN
          SELECT status FROM program_versions
          WHERE id IN (old_version, new_version)
          ORDER BY id FOR SHARE
        LOOP
          IF version_status = 'PUBLISHED' THEN
            RAISE EXCEPTION 'Published program eligibility is immutable' USING ERRCODE = '23514';
          END IF;
        END LOOP;
        IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
        RETURN NEW;
      END $$;

      CREATE OR REPLACE FUNCTION protect_approved_program_hint() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP='DELETE' THEN
          IF OLD.status='APPROVED' THEN RAISE EXCEPTION 'Approved program hint is immutable'; END IF;
          RETURN OLD;
        END IF;

        IF TG_OP='UPDATE' AND OLD.status='APPROVED' THEN
          IF OLD.approved_by IS NOT NULL AND NEW.approved_by IS NULL
             AND (to_jsonb(NEW) - 'approved_by') = (to_jsonb(OLD) - 'approved_by')
             AND NOT EXISTS (SELECT 1 FROM users WHERE id=OLD.approved_by) THEN
            RETURN NEW;
          END IF;
          RAISE EXCEPTION 'Approved program hint is immutable';
        END IF;

        IF NEW.status='APPROVED' AND NEW.approved_by IS NULL THEN
          RAISE EXCEPTION 'A program hint requires an approver at approval';
        END IF;
        RETURN NEW;
      END $$;

      ALTER TABLE program_versions
        ADD COLUMN IF NOT EXISTS editorial_priority integer NOT NULL DEFAULT 0;
    `);
  }
}
