import { MigrationInterface, QueryRunner } from 'typeorm';

export class ProgramSoftDeleteColumns1793448039000 implements MigrationInterface {
  name = 'ProgramSoftDeleteColumns1793448039000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE programs
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

      ALTER TABLE program_versions
        ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

      CREATE INDEX IF NOT EXISTS idx_programs_active_not_deleted
        ON programs (id)
        WHERE deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS idx_program_versions_program_not_deleted
        ON program_versions (program_id, version DESC)
        WHERE deleted_at IS NULL;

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

      DROP INDEX IF EXISTS idx_program_versions_program_not_deleted;
      DROP INDEX IF EXISTS idx_programs_active_not_deleted;

      ALTER TABLE program_versions
        DROP COLUMN IF EXISTS deleted_at;

      ALTER TABLE programs
        DROP COLUMN IF EXISTS deleted_at;
    `);
  }
}
