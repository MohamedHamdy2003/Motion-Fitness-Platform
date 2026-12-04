import { MigrationInterface, QueryRunner } from 'typeorm';

export class GymOnlyProgramsDropRequiredEquipment1793448035000 implements MigrationInterface {
  name = 'GymOnlyProgramsDropRequiredEquipment1793448035000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE program_versions
        DROP COLUMN IF EXISTS required_equipment;

      ALTER TABLE program_versions DISABLE TRIGGER immutable_program_version;

      UPDATE program_versions pv
      SET description = updates.description,
          intended_audience = updates.intended_audience
      FROM (
        VALUES
          (
            'fat-loss-foundation-3d',
            'A structured 3-day full-body gym fat loss program emphasizing joint-friendly machine, cable, and free-weight movements, steady calorie expenditure, and controlled progressions.',
            'Beginners and returning gym trainees seeking sustainable fat loss with joint-friendly gym exercises across 3 weekly training days'
          ),
          (
            'fat-loss-athletic-circuit-3d',
            'Higher-intensity 3-day gym resistance training program designed to preserve lean muscle tissue while reducing body fat through heavy compound dumbbell, bench, and cable lifts.',
            'Intermediate and experienced gym trainees or moderate-BMI athletes looking to cut fat while maintaining strength on a 3-day gym schedule'
          ),
          (
            'lean-start-fat-loss-2d',
            'Time-efficient 2-day full-body gym fat loss program covering all major movement patterns twice weekly with free weights and cables, paired with a consistent 7-day nutrition plan.',
            'Busy gym trainees with 2 available training days per week focused on steady weight reduction'
          ),
          (
            'fat-loss-intensive-4d',
            'Four-day upper/lower gym metabolic split maximizing weekly work output and recovery while supporting consistent fat loss with structured gym strength sessions.',
            'Gym trainees training 4 days per week with a primary goal of losing weight while staying strong and athletic'
          ),
          (
            'fat-loss-conditioning-5d',
            'Five-day high-frequency gym conditioning and resistance program with managed daily volume for consistent daily energy expenditure.',
            'Active gym trainees who prefer 5 shorter, focused gym workouts per week for weight loss'
          ),
          (
            'muscle-foundation-full-body-3d',
            'Foundational 3-day full-body gym hypertrophy and strength program training every major muscle group three times per week with compound free-weight and cable lifts plus protein-rich meals.',
            'Beginner and early-intermediate gym lifters looking to build muscle and foundational strength 3 days a week'
          ),
          (
            'muscle-density-volume-3d',
            'High-volume 3-day gym hypertrophy specialization program for experienced lifters seeking maximum muscular hypertrophy within a 3-day weekly gym schedule.',
            'Intermediate and advanced gym lifters training 3 days per week who need higher set volume for muscle growth'
          ),
          (
            'muscle-hypertrophy-upper-lower-4d',
            'Classic 4-day Upper/Lower gym hypertrophy program balancing mechanical tension and metabolic volume across two upper-body and two lower-body gym sessions per week.',
            'Gym lifters committing to 4 training days per week focused on building muscle mass and strength'
          ),
          (
            'muscle-power-push-pull-legs-5d',
            'High-volume 5-day hybrid gym Push/Pull/Legs + Upper/Lower split designed for dedicated muscle growth and progressive gym strength.',
            'Dedicated gym lifters with 5 training days per week aiming for maximum hypertrophy'
          ),
          (
            'fit-toned-sculpt-3d',
            'Balanced 3-day full-body gym toning, posture, and core definition program combining moderate gym resistance training with core stability.',
            'Gym trainees of all fitness levels seeking improved muscle tone, core stability, and balanced daily energy on a 3-day gym schedule'
          ),
          (
            'fit-toned-athletic-4d',
            'Four-day gym functional fitness and toning program pairing upper/lower gym sculpting with core endurance.',
            'Gym trainees training 4 days per week for body recomposition, toning, and athletic definition'
          ),
          (
            'endurance-stamina-builder-3d',
            'Three-day high-repetition gym muscular endurance and stamina program with short rest periods to elevate cardiovascular and muscular work capacity.',
            'Gym athletes of any level training 3 days per week to boost stamina, work capacity, and muscular endurance'
          ),
          (
            'athletic-performance-6d',
            'Six-day Push/Pull/Legs twice-weekly gym training schedule with structured nutrition for high-frequency gym athletes.',
            'Committed gym athletes training 6 days per week for muscle development and conditioning'
          )
      ) AS updates(slug, description, intended_audience)
      JOIN programs p ON p.slug = updates.slug
      WHERE pv.program_id = p.id;

      ALTER TABLE program_versions ENABLE TRIGGER immutable_program_version;

      ALTER TABLE workout_exercises DISABLE TRIGGER immutable_workout_exercise;
      ALTER TABLE workout_revisions DISABLE TRIGGER immutable_workout_revision;

      WITH
        band_rev AS (
          SELECT er.id
          FROM exercise_revisions er
          JOIN exercises e ON e.id = er.exercise_id
          WHERE e.slug = 'resistance-band-row'
        ),
        lat_rev AS (
          SELECT er.id
          FROM exercise_revisions er
          JOIN exercises e ON e.id = er.exercise_id
          WHERE e.slug = 'lat-pulldown' AND er.status = 'PUBLISHED'
          ORDER BY er.version DESC
          LIMIT 1
        ),
        row_rev AS (
          SELECT er.id
          FROM exercise_revisions er
          JOIN exercises e ON e.id = er.exercise_id
          WHERE e.slug = 'one-arm-dumbbell-row' AND er.status = 'PUBLISHED'
          ORDER BY er.version DESC
          LIMIT 1
        ),
        plank_rev AS (
          SELECT er.id
          FROM exercise_revisions er
          JOIN exercises e ON e.id = er.exercise_id
          WHERE e.slug = 'front-plank' AND er.status = 'PUBLISHED'
          ORDER BY er.version DESC
          LIMIT 1
        )
      UPDATE workout_exercises we
      SET exercise_revision_id = CASE
        WHEN (SELECT id FROM lat_rev) IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM workout_exercises other
            WHERE other.workout_revision_id = we.workout_revision_id
              AND other.exercise_revision_id = (SELECT id FROM lat_rev)
          )
        THEN (SELECT id FROM lat_rev)
        WHEN (SELECT id FROM row_rev) IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM workout_exercises other
            WHERE other.workout_revision_id = we.workout_revision_id
              AND other.exercise_revision_id = (SELECT id FROM row_rev)
          )
        THEN (SELECT id FROM row_rev)
        ELSE COALESCE((SELECT id FROM plank_rev), we.exercise_revision_id)
      END
      WHERE we.exercise_revision_id IN (SELECT id FROM band_rev);

      UPDATE workout_revisions
      SET description = 'Dumbbell press, cable lat pulldown, triceps, and posterior chain stability.'
      WHERE description = 'Floor press, band row, triceps, and posterior chain stability.';

      ALTER TABLE workout_revisions ENABLE TRIGGER immutable_workout_revision;
      ALTER TABLE workout_exercises ENABLE TRIGGER immutable_workout_exercise;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE program_versions
        ADD COLUMN IF NOT EXISTS required_equipment text[] NOT NULL DEFAULT '{}';
    `);
  }
}
