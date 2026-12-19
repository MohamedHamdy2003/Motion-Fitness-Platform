import { MigrationInterface, QueryRunner } from 'typeorm';

type ProgramMetadataUpdate = {
  slug: string;
  oldTitle: string;
  oldDescription: string;
  title: string;
  description: string;
  oldHintText?: string;
  hintText?: string;
};

const PROGRAM_UPDATES: ProgramMetadataUpdate[] = [
  {
    slug: 'fat-loss-foundation-3d',
    oldTitle: 'Fat Loss Foundation — Joint-Friendly 3-Day Metabolic Plan',
    oldDescription:
      'A structured 3-day full-body gym fat loss program emphasizing joint-friendly machine, cable, and free-weight movements, steady calorie expenditure, and controlled progressions.',
    title: 'Lean Start',
    description:
      'A 3-day full-body gym program built for beginners and returning trainees. Focuses on joint-friendly machine, cable, and dumbbell movements to burn calories steadily while building strength and consistency.',
  },
  {
    slug: 'fat-loss-athletic-circuit-3d',
    oldTitle: 'Athletic Fat Loss & Lean Muscle Preservation (3-Day)',
    oldDescription:
      'Higher-intensity 3-day gym resistance training program designed to preserve lean muscle tissue while reducing body fat through heavy compound dumbbell, bench, and cable lifts.',
    title: 'Shred Circuit',
    description:
      'A higher-intensity 3-day gym resistance program designed to cut body fat while preserving lean muscle. Combines compound barbell, dumbbell, and cable lifts with structured conditioning.',
    oldHintText:
      'Prefer this over Fat Loss Foundation when the gym trainee has intermediate/advanced experience or wants heavier resistance work to retain muscle while cutting.',
    hintText:
      'Prefer this over Lean Start when the gym trainee has intermediate/advanced experience or wants heavier resistance work to retain muscle while cutting.',
  },
  {
    slug: 'lean-start-fat-loss-2d',
    oldTitle: '2-Day Essential Fat Loss Starter',
    oldDescription:
      'Time-efficient 2-day full-body gym fat loss program covering all major movement patterns twice weekly with free weights and cables, paired with a consistent 7-day nutrition plan.',
    title: 'Express Burn',
    description:
      'A time-efficient 2-day full-body gym program for busy schedules. Covers every major muscle group twice a week with accessible strength movements and a balanced 7-day nutrition plan.',
  },
  {
    slug: 'fat-loss-intensive-4d',
    oldTitle: '4-Day Metabolic Fat Loss & Upper/Lower Split',
    oldDescription:
      'Four-day upper/lower gym metabolic split maximizing weekly work output and recovery while supporting consistent fat loss with structured gym strength sessions.',
    title: 'Metabolic Split',
    description:
      'A 4-day upper/lower gym program built to maximize weekly calorie expenditure without sacrificing recovery. Pairs focused strength work with brisk rest intervals for steady fat loss.',
  },
  {
    slug: 'fat-loss-conditioning-5d',
    oldTitle: '5-Day High-Frequency Fat Loss & Core Conditioning',
    oldDescription:
      'Five-day high-frequency gym conditioning and resistance program with managed daily volume for consistent daily energy expenditure.',
    title: 'Ignite 5',
    description:
      'A 5-day high-frequency gym conditioning and resistance plan with managed daily volume. Keeps daily energy burn high across focused push, pull, lower-body, and core sessions.',
  },
  {
    slug: 'muscle-foundation-full-body-3d',
    oldTitle: '3-Day Full-Body Strength & Muscle Foundation',
    oldDescription:
      'Foundational 3-day full-body gym hypertrophy and strength program training every major muscle group three times per week with compound free-weight and cable lifts plus protein-rich meals.',
    title: 'Iron Base',
    description:
      'A foundational 3-day full-body gym program for building strength and lean muscle. Trains every major muscle group three times per week with compound lifts and protein-focused nutrition.',
  },
  {
    slug: 'muscle-density-volume-3d',
    oldTitle: '3-Day High-Volume Hypertrophy & Muscular Density',
    oldDescription:
      'High-volume 3-day gym hypertrophy specialization program for experienced lifters seeking maximum muscular hypertrophy within a 3-day weekly gym schedule.',
    title: 'Hypertrophy Prime',
    description:
      'A high-volume 3-day gym hypertrophy program tailored for experienced lifters. Maximizes muscular density and progressive overload within a focused three-session weekly schedule.',
    oldHintText:
      'Choose this over the beginner 3-day muscle foundation when the gym lifter is ADVANCED (or INTERMEDIATE with significant muscle-gain ambition).',
    hintText:
      'Choose this over Iron Base when the gym lifter is ADVANCED (or INTERMEDIATE with significant muscle-gain ambition).',
  },
  {
    slug: 'muscle-hypertrophy-upper-lower-4d',
    oldTitle: '4-Day Upper / Lower Strength & Hypertrophy Split',
    oldDescription:
      'Classic 4-day Upper/Lower gym hypertrophy program balancing mechanical tension and metabolic volume across two upper-body and two lower-body gym sessions per week.',
    title: 'Power Build',
    description:
      'A classic 4-day upper/lower gym split balancing heavy mechanical tension with hypertrophy volume. Alternates two upper-body and two lower-body sessions each week for steady muscle growth.',
  },
  {
    slug: 'muscle-power-push-pull-legs-5d',
    oldTitle: '5-Day Push / Pull / Legs / Upper / Lower Hypertrophy',
    oldDescription:
      'High-volume 5-day hybrid gym Push/Pull/Legs + Upper/Lower split designed for dedicated muscle growth and progressive gym strength.',
    title: 'Titan Split',
    description:
      'A 5-day hybrid Push/Pull/Legs and Upper/Lower gym program built for dedicated lifters. Delivers high weekly training volume and structured progression for serious strength and size gains.',
  },
  {
    slug: 'fit-toned-sculpt-3d',
    oldTitle: '3-Day Total Body Sculpt, Core & Toning',
    oldDescription:
      'Balanced 3-day full-body gym toning, posture, and core definition program combining moderate gym resistance training with core stability.',
    title: 'Total Sculpt',
    description:
      'A balanced 3-day full-body gym program focused on toning, posture, and core definition. Pairs moderate resistance training with stability work for a lean, athletic look.',
  },
  {
    slug: 'fit-toned-athletic-4d',
    oldTitle: '4-Day Functional Toning & Athletic Definition',
    oldDescription:
      'Four-day gym functional fitness and toning program pairing upper/lower gym sculpting with core endurance.',
    title: 'Core Tone',
    description:
      'A 4-day upper/lower gym sculpting and functional fitness program. Blends targeted resistance training with core endurance to improve muscle definition and everyday athleticism.',
  },
  {
    slug: 'endurance-stamina-builder-3d',
    oldTitle: '3-Day Muscular Endurance & Work Capacity Builder',
    oldDescription:
      'Three-day high-repetition gym muscular endurance and stamina program with short rest periods to elevate cardiovascular and muscular work capacity.',
    title: 'Stamina Flow',
    description:
      'A 3-day muscular endurance and work-capacity gym program. Uses higher-repetition sets and short rest periods to elevate stamina, cardiovascular conditioning, and fatigue resistance.',
  },
  {
    slug: 'athletic-performance-6d',
    oldTitle: '6-Day High-Frequency Hypertrophy & Conditioning Split',
    oldDescription:
      'Six-day Push/Pull/Legs twice-weekly gym training schedule with structured nutrition for high-frequency gym athletes.',
    title: 'Apex 6',
    description:
      'A 6-day twice-weekly Push/Pull/Legs gym program for advanced, high-frequency athletes. Combines structured hypertrophy volume, conditioning, and daily nutrition to push peak performance.',
  },
];

export class RenameProgramTitlesAndDescriptions1793448046000 implements MigrationInterface {
  name = 'RenameProgramTitlesAndDescriptions1793448046000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      'ALTER TABLE program_versions DISABLE TRIGGER immutable_program_version',
    );
    await q.query(
      'ALTER TABLE program_hint_versions DISABLE TRIGGER immutable_program_hint',
    );
    try {
      for (const item of PROGRAM_UPDATES) {
        await q.query(
          `UPDATE program_versions pv
           SET title = $2,
               description = $3
           FROM programs p
           WHERE pv.program_id = p.id
             AND p.slug = $1`,
          [item.slug, item.title, item.description],
        );

        if (item.hintText && item.oldHintText) {
          await q.query(
            `UPDATE program_hint_versions phv
             SET original_text = $2,
                 structured_hints = jsonb_set(phv.structured_hints, '{summary}', to_jsonb($2::text), true)
             FROM program_versions pv
             JOIN programs p ON p.id = pv.program_id
             WHERE phv.program_version_id = pv.id
               AND p.slug = $1
               AND phv.original_text = $3`,
            [item.slug, item.hintText, item.oldHintText],
          );
        }
      }
    } finally {
      await q.query(
        'ALTER TABLE program_hint_versions ENABLE TRIGGER immutable_program_hint',
      );
      await q.query(
        'ALTER TABLE program_versions ENABLE TRIGGER immutable_program_version',
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(
      'ALTER TABLE program_versions DISABLE TRIGGER immutable_program_version',
    );
    await q.query(
      'ALTER TABLE program_hint_versions DISABLE TRIGGER immutable_program_hint',
    );
    try {
      for (const item of PROGRAM_UPDATES) {
        await q.query(
          `UPDATE program_versions pv
           SET title = $2,
               description = $3
           FROM programs p
           WHERE pv.program_id = p.id
             AND p.slug = $1
             AND pv.title = $4`,
          [item.slug, item.oldTitle, item.oldDescription, item.title],
        );

        if (item.hintText && item.oldHintText) {
          await q.query(
            `UPDATE program_hint_versions phv
             SET original_text = $2,
                 structured_hints = jsonb_set(phv.structured_hints, '{summary}', to_jsonb($2::text), true)
             FROM program_versions pv
             JOIN programs p ON p.id = pv.program_id
             WHERE phv.program_version_id = pv.id
               AND p.slug = $1
               AND phv.original_text = $3`,
            [item.slug, item.oldHintText, item.hintText],
          );
        }
      }
    } finally {
      await q.query(
        'ALTER TABLE program_hint_versions ENABLE TRIGGER immutable_program_hint',
      );
      await q.query(
        'ALTER TABLE program_versions ENABLE TRIGGER immutable_program_version',
      );
    }
  }
}
