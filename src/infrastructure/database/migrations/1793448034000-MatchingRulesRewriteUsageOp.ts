import { MigrationInterface, QueryRunner } from 'typeorm';

export class MatchingRulesRewriteUsageOp1793448034000 implements MigrationInterface {
  name = 'MatchingRulesRewriteUsageOp1793448034000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE ai_usage_logs
        DROP CONSTRAINT IF EXISTS ai_usage_logs_operation_check;
      ALTER TABLE ai_usage_logs
        ADD CONSTRAINT ai_usage_logs_operation_check
        CHECK (operation IN (
          'PROGRAM_MATCHING',
          'EXERCISE_FITTING',
          'INJURY_REWRITE',
          'PROGRAM_HINTS_REWRITE',
          'MATCHING_RULES_REWRITE'
        ));
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DELETE FROM ai_usage_logs WHERE operation = 'MATCHING_RULES_REWRITE';
      ALTER TABLE ai_usage_logs
        DROP CONSTRAINT IF EXISTS ai_usage_logs_operation_check;
      ALTER TABLE ai_usage_logs
        ADD CONSTRAINT ai_usage_logs_operation_check
        CHECK (operation IN (
          'PROGRAM_MATCHING',
          'EXERCISE_FITTING',
          'INJURY_REWRITE',
          'PROGRAM_HINTS_REWRITE'
        ));
    `);
  }
}
