import { MigrationInterface, QueryRunner } from 'typeorm';

export class DirectLibraryAndHybridProgramEdits1793448052000 implements MigrationInterface {
  name = 'DirectLibraryAndHybridProgramEdits1793448052000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      -- 1. Allow direct in-place edits on library items (foods, food exchange groups, meals)
      --    just like exercises and ingredients.
      DROP TRIGGER IF EXISTS immutable_food ON food_versions;
      DROP TRIGGER IF EXISTS immutable_recipe ON food_ingredients;
      DROP TRIGGER IF EXISTS immutable_food_exchange_group ON food_exchange_group_versions;
      DROP TRIGGER IF EXISTS immutable_food_exchange_member ON food_exchange_members;
      DROP TRIGGER IF EXISTS immutable_meal_version ON meal_versions;
      DROP TRIGGER IF EXISTS immutable_meal_item ON meal_items;

      UPDATE food_versions
      SET status = 'PUBLISHED'
      WHERE status = 'DRAFT' AND deleted_at IS NULL;

      UPDATE food_exchange_group_versions
      SET status = 'PUBLISHED'
      WHERE status = 'DRAFT' AND deleted_at IS NULL;

      UPDATE meal_versions
      SET status = 'PUBLISHED'
      WHERE status = 'DRAFT' AND deleted_at IS NULL;

      -- 2. Add soft-removal support on food_exchange_members, workout_exercises, and meal_slots
      --    so removing items in-place preserves historical trainee logs & FKs cleanly.
      ALTER TABLE food_exchange_members
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE food_exchange_members
        DROP CONSTRAINT IF EXISTS food_exchange_members_group_version_id_food_version_id_key;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_food_exchange_members_active_unique
        ON food_exchange_members (group_version_id, food_version_id)
        WHERE deleted_at IS NULL;

      ALTER TABLE workout_exercises
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE workout_exercises
        DROP CONSTRAINT IF EXISTS workout_exercises_workout_revision_id_position_key;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_workout_exercises_active_pos
        ON workout_exercises (workout_revision_id, position)
        WHERE deleted_at IS NULL;

      ALTER TABLE meal_slots
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE meal_slots
        DROP CONSTRAINT IF EXISTS meal_slots_template_day_id_position_key;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_slots_active_pos
        ON meal_slots (template_day_id, position)
        WHERE deleted_at IS NULL;

      -- 3. Allow validated hybrid in-place updates on published programs when the
      --    transaction explicitly sets LOCAL motion.allow_program_in_place_edit = 'on'.
      CREATE OR REPLACE FUNCTION protect_published_program_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN
          IF current_setting('motion.allow_program_in_place_edit', true) = 'on'
             AND TG_OP = 'UPDATE' THEN
            RETURN NEW;
          END IF;
          IF current_setting('motion.allow_program_delete', true) = 'on' AND (
            TG_OP = 'DELETE' OR (
              TG_OP = 'UPDATE'
              AND NEW.approved_hint_version_id IS NULL
              AND (to_jsonb(NEW) - 'approved_hint_version_id') = (to_jsonb(OLD) - 'approved_hint_version_id')
            ) OR (
              TG_OP = 'UPDATE'
              AND OLD.deleted_at IS NULL
              AND NEW.deleted_at IS NOT NULL
              AND (to_jsonb(NEW) - 'deleted_at') = (to_jsonb(OLD) - 'deleted_at')
            )
          ) THEN
            RETURN COALESCE(NEW, OLD);
          END IF;
          IF current_setting('motion.allow_hint_replace', true) = 'on'
             AND TG_OP = 'UPDATE'
             AND (to_jsonb(NEW) - 'approved_hint_version_id') = (to_jsonb(OLD) - 'approved_hint_version_id') THEN
            RETURN NEW;
          END IF;
          RAISE EXCEPTION 'Published program version is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_nutrition_plan_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN
          IF current_setting('motion.allow_program_in_place_edit', true) = 'on'
             AND TG_OP = 'UPDATE' THEN
            RETURN NEW;
          END IF;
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
          IF current_setting('motion.allow_program_in_place_edit', true) = 'on' THEN
            RETURN COALESCE(NEW, OLD);
          END IF;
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
        IF current_setting('motion.allow_program_in_place_edit', true) = 'on' THEN
          RETURN COALESCE(NEW, OLD);
        END IF;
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
        IF current_setting('motion.allow_program_in_place_edit', true) = 'on' THEN
          IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
          RETURN NEW;
        END IF;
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
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE FUNCTION protect_published_program_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='PUBLISHED' THEN
          IF current_setting('motion.allow_program_delete', true) = 'on' AND (
            TG_OP = 'DELETE' OR (
              TG_OP = 'UPDATE'
              AND NEW.approved_hint_version_id IS NULL
              AND (to_jsonb(NEW) - 'approved_hint_version_id') = (to_jsonb(OLD) - 'approved_hint_version_id')
            ) OR (
              TG_OP = 'UPDATE'
              AND OLD.deleted_at IS NULL
              AND NEW.deleted_at IS NOT NULL
              AND (to_jsonb(NEW) - 'deleted_at') = (to_jsonb(OLD) - 'deleted_at')
            )
          ) THEN
            RETURN COALESCE(NEW, OLD);
          END IF;
          IF current_setting('motion.allow_hint_replace', true) = 'on'
             AND TG_OP = 'UPDATE'
             AND (to_jsonb(NEW) - 'approved_hint_version_id') = (to_jsonb(OLD) - 'approved_hint_version_id') THEN
            RETURN NEW;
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

      DROP INDEX IF EXISTS idx_meal_slots_active_pos;
      ALTER TABLE meal_slots DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE meal_slots ADD CONSTRAINT meal_slots_template_day_id_position_key UNIQUE (template_day_id, position);

      DROP INDEX IF EXISTS idx_workout_exercises_active_pos;
      ALTER TABLE workout_exercises DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE workout_exercises ADD CONSTRAINT workout_exercises_workout_revision_id_position_key UNIQUE (workout_revision_id, position);

      DROP INDEX IF EXISTS idx_food_exchange_members_active_unique;
      ALTER TABLE food_exchange_members DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE food_exchange_members ADD CONSTRAINT food_exchange_members_group_version_id_food_version_id_key UNIQUE (group_version_id, food_version_id);

      DROP TRIGGER IF EXISTS immutable_food ON food_versions;
      CREATE TRIGGER immutable_food BEFORE UPDATE OR DELETE ON food_versions FOR EACH ROW EXECUTE FUNCTION protect_published_content();
      DROP TRIGGER IF EXISTS immutable_recipe ON food_ingredients;
      CREATE TRIGGER immutable_recipe BEFORE INSERT OR UPDATE OR DELETE ON food_ingredients FOR EACH ROW EXECUTE FUNCTION protect_published_ingredients();
      DROP TRIGGER IF EXISTS immutable_food_exchange_group ON food_exchange_group_versions;
      CREATE TRIGGER immutable_food_exchange_group BEFORE UPDATE OR DELETE ON food_exchange_group_versions FOR EACH ROW EXECUTE FUNCTION protect_published_nutrition_version();
      DROP TRIGGER IF EXISTS immutable_food_exchange_member ON food_exchange_members;
      CREATE TRIGGER immutable_food_exchange_member BEFORE INSERT OR UPDATE OR DELETE ON food_exchange_members FOR EACH ROW EXECUTE FUNCTION protect_published_food_exchange_members();
      DROP TRIGGER IF EXISTS immutable_meal_version ON meal_versions;
      CREATE TRIGGER immutable_meal_version BEFORE UPDATE OR DELETE ON meal_versions FOR EACH ROW EXECUTE FUNCTION protect_published_nutrition_version();
      DROP TRIGGER IF EXISTS immutable_meal_item ON meal_items;
      CREATE TRIGGER immutable_meal_item BEFORE INSERT OR UPDATE OR DELETE ON meal_items FOR EACH ROW EXECUTE FUNCTION protect_published_meal_items();
    `);
  }
}
