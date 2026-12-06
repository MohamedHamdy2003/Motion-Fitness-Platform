import { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowSingleProgramHintReplace1793448038000 implements MigrationInterface {
  name = 'AllowSingleProgramHintReplace1793448038000';

  async up(q: QueryRunner): Promise<void> {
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

      CREATE OR REPLACE FUNCTION protect_approved_program_hint() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP='DELETE' THEN
          IF current_setting('motion.allow_program_delete', true) = 'on'
             OR current_setting('motion.allow_hint_replace', true) = 'on' THEN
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
}
