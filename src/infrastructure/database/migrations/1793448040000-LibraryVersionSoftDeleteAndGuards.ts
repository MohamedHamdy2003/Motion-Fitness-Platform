import { MigrationInterface, QueryRunner } from 'typeorm';

export class LibraryVersionSoftDeleteAndGuards1793448040000 implements MigrationInterface {
  name = 'LibraryVersionSoftDeleteAndGuards1793448040000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE exercises ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE exercise_revisions ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE foods ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE food_versions ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE food_exchange_groups ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE food_exchange_group_versions ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE meals ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE meal_versions ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

      CREATE INDEX IF NOT EXISTS idx_exercises_not_deleted
        ON exercises (id) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_exercise_revisions_not_deleted
        ON exercise_revisions (exercise_id, version DESC) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_foods_not_deleted
        ON foods (id) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_food_versions_not_deleted
        ON food_versions (food_id, version DESC) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_food_exchange_groups_not_deleted
        ON food_exchange_groups (id) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_food_exchange_group_versions_not_deleted
        ON food_exchange_group_versions (group_id, version DESC) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_meals_not_deleted
        ON meals (id) WHERE deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_meal_versions_not_deleted
        ON meal_versions (meal_id, version DESC) WHERE deleted_at IS NULL;

      CREATE OR REPLACE VIEW available_food_references AS
      SELECT r.*
      FROM food_reference_items r
      WHERE NOT EXISTS (
        SELECT 1 FROM ingredients i WHERE i.id = r.id AND i.archived
      )
      AND (
        NOT EXISTS (SELECT 1 FROM foods f WHERE f.id = r.id)
        OR EXISTS (
          SELECT 1
          FROM foods f
          JOIN food_versions v ON v.food_id = f.id
          WHERE f.id = r.id
            AND NOT f.archived
            AND f.deleted_at IS NULL
            AND v.deleted_at IS NULL
            AND v.status = 'PUBLISHED'
        )
      );

      CREATE OR REPLACE FUNCTION protect_published_content() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status = 'PUBLISHED' THEN
          IF current_setting('motion.allow_content_delete', true) = 'on' AND (
            TG_OP = 'DELETE' OR (
              TG_OP = 'UPDATE'
              AND OLD.deleted_at IS NULL
              AND NEW.deleted_at IS NOT NULL
              AND (to_jsonb(NEW) - 'deleted_at') = (to_jsonb(OLD) - 'deleted_at')
            )
          ) THEN
            RETURN COALESCE(NEW, OLD);
          END IF;
          RAISE EXCEPTION 'Published content is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_ingredients() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'DELETE' AND current_setting('motion.allow_content_delete', true) = 'on' THEN
          RETURN OLD;
        END IF;
        IF EXISTS (
          SELECT 1 FROM food_versions
          WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.food_version_id ELSE NEW.food_version_id END
            AND status = 'PUBLISHED'
        ) OR (
          TG_OP = 'UPDATE' AND EXISTS (
            SELECT 1 FROM food_versions WHERE id = OLD.food_version_id AND status = 'PUBLISHED'
          )
        ) THEN
          RAISE EXCEPTION 'Published recipe is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_nutrition_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status = 'PUBLISHED' THEN
          IF current_setting('motion.allow_content_delete', true) = 'on' AND (
            TG_OP = 'DELETE' OR (
              TG_OP = 'UPDATE'
              AND OLD.deleted_at IS NULL
              AND NEW.deleted_at IS NOT NULL
              AND (to_jsonb(NEW) - 'deleted_at') = (to_jsonb(OLD) - 'deleted_at')
            )
          ) THEN
            RETURN COALESCE(NEW, OLD);
          END IF;
          RAISE EXCEPTION 'Published nutrition version is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_food_exchange_members() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE target_id uuid;
      BEGIN
        IF TG_OP = 'DELETE' AND current_setting('motion.allow_content_delete', true) = 'on' THEN
          RETURN OLD;
        END IF;
        target_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.group_version_id ELSE NEW.group_version_id END;
        IF EXISTS (
          SELECT 1 FROM food_exchange_group_versions WHERE id = target_id AND status = 'PUBLISHED'
        ) OR (
          TG_OP = 'UPDATE' AND EXISTS (
            SELECT 1 FROM food_exchange_group_versions WHERE id = OLD.group_version_id AND status = 'PUBLISHED'
          )
        ) THEN
          RAISE EXCEPTION 'Published food section is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_meal_items() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE target_id uuid;
      BEGIN
        IF TG_OP = 'DELETE' AND current_setting('motion.allow_content_delete', true) = 'on' THEN
          RETURN OLD;
        END IF;
        target_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.meal_version_id ELSE NEW.meal_version_id END;
        IF EXISTS (
          SELECT 1 FROM meal_versions WHERE id = target_id AND status = 'PUBLISHED'
        ) OR (
          TG_OP = 'UPDATE' AND EXISTS (
            SELECT 1 FROM meal_versions WHERE id = OLD.meal_version_id AND status = 'PUBLISHED'
          )
        ) THEN
          RAISE EXCEPTION 'Published meal is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE OR REPLACE FUNCTION protect_published_content() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status = 'PUBLISHED' THEN RAISE EXCEPTION 'Published content is immutable'; END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_ingredients() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM food_versions
          WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.food_version_id ELSE NEW.food_version_id END
            AND status = 'PUBLISHED'
        ) OR (
          TG_OP = 'UPDATE' AND EXISTS (
            SELECT 1 FROM food_versions WHERE id = OLD.food_version_id AND status = 'PUBLISHED'
          )
        ) THEN
          RAISE EXCEPTION 'Published recipe is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_nutrition_version() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status = 'PUBLISHED' THEN RAISE EXCEPTION 'Published nutrition version is immutable'; END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_food_exchange_members() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE target_id uuid;
      BEGIN
        target_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.group_version_id ELSE NEW.group_version_id END;
        IF EXISTS (
          SELECT 1 FROM food_exchange_group_versions WHERE id = target_id AND status = 'PUBLISHED'
        ) OR (
          TG_OP = 'UPDATE' AND EXISTS (
            SELECT 1 FROM food_exchange_group_versions WHERE id = OLD.group_version_id AND status = 'PUBLISHED'
          )
        ) THEN
          RAISE EXCEPTION 'Published food section is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE FUNCTION protect_published_meal_items() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE target_id uuid;
      BEGIN
        target_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.meal_version_id ELSE NEW.meal_version_id END;
        IF EXISTS (
          SELECT 1 FROM meal_versions WHERE id = target_id AND status = 'PUBLISHED'
        ) OR (
          TG_OP = 'UPDATE' AND EXISTS (
            SELECT 1 FROM meal_versions WHERE id = OLD.meal_version_id AND status = 'PUBLISHED'
          )
        ) THEN
          RAISE EXCEPTION 'Published meal is immutable';
        END IF;
        RETURN COALESCE(NEW, OLD);
      END $$;

      CREATE OR REPLACE VIEW available_food_references AS
      SELECT r.*
      FROM food_reference_items r
      WHERE NOT EXISTS (
        SELECT 1 FROM ingredients i WHERE i.id = r.id AND i.archived
      )
      AND (
        NOT EXISTS (SELECT 1 FROM foods f WHERE f.id = r.id)
        OR EXISTS (
          SELECT 1
          FROM foods f
          JOIN food_versions v ON v.food_id = f.id
          WHERE f.id = r.id
            AND NOT f.archived
            AND v.status = 'PUBLISHED'
        )
      );

      DROP INDEX IF EXISTS idx_meal_versions_not_deleted;
      DROP INDEX IF EXISTS idx_meals_not_deleted;
      DROP INDEX IF EXISTS idx_food_exchange_group_versions_not_deleted;
      DROP INDEX IF EXISTS idx_food_exchange_groups_not_deleted;
      DROP INDEX IF EXISTS idx_food_versions_not_deleted;
      DROP INDEX IF EXISTS idx_foods_not_deleted;
      DROP INDEX IF EXISTS idx_exercise_revisions_not_deleted;
      DROP INDEX IF EXISTS idx_exercises_not_deleted;

      ALTER TABLE meal_versions DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE meals DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE food_exchange_group_versions DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE food_exchange_groups DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE food_versions DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE foods DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE exercise_revisions DROP COLUMN IF EXISTS deleted_at;
      ALTER TABLE exercises DROP COLUMN IF EXISTS deleted_at;
    `);
  }
}
