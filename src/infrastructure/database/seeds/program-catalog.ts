import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DataSource, EntityManager } from 'typeorm';
import {
  MealTypeCode,
  syncCanonicalMealSectionsAndMeals,
} from '../../../modules/content/meal-sections';
import { query } from '../query';
import { syncCuratedCatalogExpansion } from './curated-catalog-expansion';
import { importLibrary } from './import-library';
import { seedContent, seedLookups } from './seed-runner';

function stableUuid(value: string): string {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type ExerciseRole =
  'PRIMARY' | 'SECONDARY' | 'ISOLATION' | 'TIMED_CORE' | 'REPS_CORE';

export interface ExercisePrescriptionTemplate {
  readonly slug: string;
  readonly role: ExerciseRole;
  readonly baseSets: number;
  readonly repsMin?: number;
  readonly repsMax?: number;
  readonly durationSeconds?: number;
  readonly restSeconds: number;
}

export interface WorkoutSessionTemplate {
  readonly title: string;
  readonly focusSummary: string;
  readonly exercises: readonly ExercisePrescriptionTemplate[];
}

export interface DayMealPlanSlot {
  readonly mealType: MealTypeCode;
  readonly localTime: string | null;
  readonly mealSlug: string;
}

export interface ProgramCatalogSpec {
  readonly slug: string;
  readonly title: string;
  readonly primaryGoal:
    'FAT_LOSS' | 'STRENGTH_HYPERTROPHY' | 'GET_FIT_TONED' | 'IMPROVE_ENDURANCE';
  readonly supportedGoals: readonly string[];
  readonly idealLevel: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  readonly supportedLevels: readonly string[];
  readonly trainingDaysPerWeek: 2 | 3 | 4 | 5 | 6;
  readonly description: string;
  readonly intendedAudience: string;
  readonly hintText: string;
  readonly suitabilityNotes: readonly string[];
  readonly monthTitles: readonly [string, string, string];
  readonly trainingDayIndexes: readonly number[]; // 0-based indices inside a 7-day week
  readonly sessions: readonly WorkoutSessionTemplate[];
  readonly nutritionRotation: {
    readonly breakfasts: readonly string[];
    readonly lunches: readonly string[];
    readonly dinners: readonly string[];
    readonly snacks: readonly string[];
    readonly preWorkouts: readonly string[];
    readonly postWorkouts: readonly string[];
    readonly morningSnackOnTrainingDays: boolean;
    readonly restDaySnackMode:
      'AFTERNOON' | 'MORNING_AND_EVENING' | 'MORNING_AND_AFTERNOON';
  };
}

const ALL_GOALS = [
  'FAT_LOSS',
  'STRENGTH_HYPERTROPHY',
  'GET_FIT_TONED',
  'IMPROVE_ENDURANCE',
] as const;

const ALL_LEVELS = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;

export const PROGRAM_CATALOG_SPECS: readonly ProgramCatalogSpec[] = [
  // =========================================================================
  // 1. 2 DAYS / WEEK — VELOCITY BURN (Metabolic Full-Body Fat Loss)
  // =========================================================================
  {
    slug: 'velocity-burn-2d',
    title: 'Velocity Burn',
    primaryGoal: 'FAT_LOSS',
    supportedGoals: [...ALL_GOALS],
    idealLevel: 'BEGINNER',
    supportedLevels: [...ALL_LEVELS],
    trainingDaysPerWeek: 2,
    description:
      'High-efficiency 12-week metabolic full-body program pairing compound gym lifts with lean, high-satiety nutrition to accelerate fat loss on 2 days per week.',
    intendedAudience:
      'Busy professionals and gym beginners training 2 days per week who want sustainable fat loss, muscle preservation, and joint-friendly structure.',
    hintText:
      'Choose Velocity Burn for trainees committed to 2 gym sessions per week. Uses full-body A/B compound splits with progressive 3-month periodization and high-satiety deficit-friendly meals.',
    suitabilityNotes: [
      '2 full-body gym workouts per week (Monday & Thursday structure)',
      'Joint-friendly goblet squat, dumbbell hinge, machine press, and cable pulls',
      'High-satiety lean protein meals with workout-linked pre/post nutrition',
      'Full 12-week progression from metabolic base to intensification and week-12 deload',
    ],
    monthTitles: [
      'Month 1: Metabolic Foundation',
      'Month 2: Density & Lean Strength',
      'Month 3: Shred Peak & Deload',
    ],
    trainingDayIndexes: [0, 3],
    sessions: [
      {
        title: 'Full-Body Metabolic A — Push & Quads',
        focusSummary:
          'Knee-dominant lower-body strength paired with horizontal pressing, vertical pulling, unilateral stability, and anti-extension core.',
        exercises: [
          {
            slug: 'goblet-squat',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'machine-chest-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'lat-pulldown',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'reverse-lunge',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'cable-lateral-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'front-plank',
            role: 'TIMED_CORE',
            baseSets: 3,
            durationSeconds: 45,
            restSeconds: 45,
          },
        ],
      },
      {
        title: 'Full-Body Metabolic B — Hinge & Pull',
        focusSummary:
          'Posterior-chain hip hinge, incline pressing, chest-supported rowing, glute drive, rear-delt health, and deep trunk control.',
        exercises: [
          {
            slug: 'dumbbell-romanian-deadlift',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'incline-dumbbell-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'chest-supported-machine-row',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'glute-bridge',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'cable-face-pull',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 15,
            repsMax: 18,
            restSeconds: 60,
          },
          {
            slug: 'dead-bug',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 16,
            restSeconds: 45,
          },
        ],
      },
    ],
    nutritionRotation: {
      breakfasts: [
        'egg-white-avocado-toast',
        'cottage-cheese-berry-toast',
        'egg-sweet-potato-spinach',
        'oats-yogurt-banana',
      ],
      lunches: [
        'chicken-quinoa-greens-salad',
        'tuna-lentil-spinach-bowl',
        'turkey-basmati-avocado-bowl',
        'chicken-rice-broccoli',
      ],
      dinners: [
        'turkey-sweet-potato-broccoli-dinner',
        'salmon-potato-greens-plate',
        'salmon-quinoa-carrots',
        'tofu-black-bean-rice-bowl',
      ],
      snacks: [
        'cottage-cheese-berries-almonds-snack',
        'egg-carrot-snack',
        'apple-peanut-butter-yogurt-snack',
        'greek-yogurt-banana-snack',
      ],
      preWorkouts: [
        'wheat-toast-honey-egg-whites-pre-workout',
        'sweet-potato-egg-pre-workout',
        'dates-banana-whey-pre-workout',
      ],
      postWorkouts: [
        'turkey-basmati-post-workout-bowl',
        'chicken-potato-post-workout',
        'tuna-rice-post-workout',
      ],
      morningSnackOnTrainingDays: false,
      restDaySnackMode: 'AFTERNOON',
    },
  },

  // =========================================================================
  // 2. 3 DAYS / WEEK — SCULPT PROTOCOL (Full-Body Toning & Recomposition)
  // =========================================================================
  {
    slug: 'sculpt-protocol-3d',
    title: 'Sculpt Protocol',
    primaryGoal: 'GET_FIT_TONED',
    supportedGoals: [...ALL_GOALS],
    idealLevel: 'BEGINNER',
    supportedLevels: [...ALL_LEVELS],
    trainingDaysPerWeek: 3,
    description:
      'Evidence-based 12-week 3-day full-body sculpting program maximizing muscle protein synthesis frequency with balanced strength, shaping, and structured nutrition.',
    intendedAudience:
      'Beginners and intermediates training 3 days per week seeking lean muscle tone, body recomposition, stronger glutes and core, and steady fat loss.',
    hintText:
      'Choose Sculpt Protocol for trainees training 3 days per week. Uses a science-backed Full-Body A/B/C split stimulating every major muscle 3 times weekly with balanced ISSN meal timing.',
    suitabilityNotes: [
      '3 non-consecutive full-body sessions per week (A/B/C rotation)',
      'Stimulates muscle protein synthesis every 48 to 72 hours across all major groups',
      'Balances compound strength with glute, shoulder, arm, and core shaping',
      'Includes 12-week accumulation, intensification, peak, and deload structure',
    ],
    monthTitles: [
      'Month 1: Structural Base',
      'Month 2: Tone & Progressive Overload',
      'Month 3: Definition Peak & Deload',
    ],
    trainingDayIndexes: [0, 2, 4],
    sessions: [
      {
        title: 'Full-Body Sculpt A — Quads, Chest & Back',
        focusSummary:
          'Foundational squat, upper-chest dumbbell press, vertical lat pull, posterior hinge, constant-tension side delts, and weighted trunk flexion.',
        exercises: [
          {
            slug: 'barbell-back-squat',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'incline-dumbbell-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 90,
          },
          {
            slug: 'lat-pulldown',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'dumbbell-romanian-deadlift',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'cable-lateral-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'cable-crunch',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
        ],
      },
      {
        title: 'Full-Body Sculpt B — Glutes, Row & Arms',
        focusSummary:
          'Heavy barbell hip thrust, stabilized horizontal pressing and rowing, Bulgarian split squat unilateral shaping, long-head triceps, and lateral core stability.',
        exercises: [
          {
            slug: 'barbell-hip-thrust',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 12,
            restSeconds: 120,
          },
          {
            slug: 'machine-chest-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'chest-supported-machine-row',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'bulgarian-split-squat',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'overhead-cable-triceps-extension',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'side-plank',
            role: 'TIMED_CORE',
            baseSets: 3,
            durationSeconds: 40,
            restSeconds: 45,
          },
        ],
      },
      {
        title: 'Full-Body Sculpt C — Legs, Upper & Arms',
        focusSummary:
          'High-output leg press and hamstring curl paired with assisted pull-ups, overhead pressing, cable chest fly, stretch-mediated biceps, and calves.',
        exercises: [
          {
            slug: 'leg-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 105,
          },
          {
            slug: 'seated-leg-curl',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'assisted-pull-up',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 90,
          },
          {
            slug: 'dumbbell-overhead-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 90,
          },
          {
            slug: 'cable-chest-fly',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'incline-dumbbell-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 60,
          },
          {
            slug: 'standing-calf-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
        ],
      },
    ],
    nutritionRotation: {
      breakfasts: [
        'oats-yogurt-banana',
        'oats-yogurt-banana',
        'egg-white-avocado-toast',
        'protein-berry-oats-bowl',
        'cottage-cheese-berry-toast',
        'egg-sweet-potato-spinach',
        'protein-berry-oats-bowl',
      ],
      lunches: [
        'chicken-rice-broccoli',
        'turkey-basmati-avocado-bowl',
        'chicken-quinoa-greens-salad',
        'lean-beef-potato-broccoli-plate',
        'tuna-lentil-spinach-bowl',
      ],
      dinners: [
        'salmon-quinoa-carrots',
        'turkey-sweet-potato-broccoli-dinner',
        'salmon-potato-greens-plate',
        'beef-basmati-spinach-skillet',
        'tofu-black-bean-rice-bowl',
      ],
      snacks: [
        'cottage-cheese-berries-almonds-snack',
        'apple-peanut-butter-yogurt-snack',
        'greek-yogurt-banana-snack',
        'egg-carrot-snack',
      ],
      preWorkouts: [
        'dates-banana-whey-pre-workout',
        'oats-banana-pre-workout',
        'wheat-toast-honey-egg-whites-pre-workout',
      ],
      postWorkouts: [
        'whey-banana-honey-recovery-shake',
        'turkey-basmati-post-workout-bowl',
        'chicken-potato-post-workout',
      ],
      morningSnackOnTrainingDays: false,
      restDaySnackMode: 'AFTERNOON',
    },
  },

  // =========================================================================
  // 3. 4 DAYS / WEEK — AESTHETIC BLUEPRINT (Upper / Lower Hypertrophy)
  // =========================================================================
  {
    slug: 'aesthetic-blueprint-4d',
    title: 'Aesthetic Blueprint',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: [...ALL_GOALS],
    idealLevel: 'INTERMEDIATE',
    supportedLevels: [...ALL_LEVELS],
    trainingDaysPerWeek: 4,
    description:
      'Gold-standard 12-week 4-day Upper/Lower hypertrophy program hitting every muscle twice weekly across optimal 12–16 weekly sets with peri-workout nutrition.',
    intendedAudience:
      'Intermediate lifters and dedicated beginners training 4 days per week who want balanced upper and lower hypertrophy, measurable strength gains, and sculpted symmetry.',
    hintText:
      'Choose Aesthetic Blueprint for trainees training 4 days per week. Built on the evidence-based Upper/Lower 2x/week frequency model with full compound + isolation coverage and 5 daily meals.',
    suitabilityNotes: [
      'Classic 4-day Upper A / Lower A / Upper B / Lower B architecture',
      'Optimal 2x/week muscle frequency with 12–16 working sets per major muscle group',
      'Pairs heavy barbell strength lifts with stretch-mediated cable and machine isolations',
      '5 daily meals including pre/post training fuel and evening slow-digesting protein on rest days',
    ],
    monthTitles: [
      'Month 1: Hypertrophy Accumulation',
      'Month 2: Tension Intensification',
      'Month 3: Aesthetic Peak & Deload',
    ],
    trainingDayIndexes: [0, 1, 3, 4],
    sessions: [
      {
        title: 'Upper A — Heavy Press & Back Thickness',
        focusSummary:
          'Primary barbell bench press and chest-supported rowing anchored with vertical shoulder pressing, lat pulldown, medial delts, and stretch-loaded arms.',
        exercises: [
          {
            slug: 'barbell-bench-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 150,
          },
          {
            slug: 'chest-supported-machine-row',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'dumbbell-overhead-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 105,
          },
          {
            slug: 'lat-pulldown',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'cable-lateral-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'overhead-cable-triceps-extension',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'incline-dumbbell-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
        ],
      },
      {
        title: 'Lower A — Quad Dominant & Core',
        focusSummary:
          'Barbell back squat strength followed by hip-hinge balance, high-volume leg press, seated hamstring curls, standing calves, and hanging core.',
        exercises: [
          {
            slug: 'barbell-back-squat',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 150,
          },
          {
            slug: 'dumbbell-romanian-deadlift',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'leg-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 105,
          },
          {
            slug: 'seated-leg-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'standing-calf-raise',
            role: 'ISOLATION',
            baseSets: 4,
            repsMin: 10,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'hanging-knee-raise',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 10,
            repsMax: 15,
            restSeconds: 60,
          },
        ],
      },
      {
        title: 'Upper B — Upper Chest, Width & Arms',
        focusSummary:
          'Incline barbell pressing and assisted pull-ups for upper-torso V-taper, paired with cable flyes, horizontal cable rows, rear delts, and arm finishers.',
        exercises: [
          {
            slug: 'incline-barbell-bench-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 135,
          },
          {
            slug: 'assisted-pull-up',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'cable-chest-fly',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'seated-cable-row',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'reverse-pec-deck-fly',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'cable-triceps-pushdown',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 60,
          },
          {
            slug: 'hammer-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 60,
          },
        ],
      },
      {
        title: 'Lower B — Posterior Chain & Unilateral',
        focusSummary:
          'Heavy barbell Romanian deadlifts and Bulgarian split squats backed by quad isolation, lying hamstring curls, hip thrust glutes, soleus calves, and weighted abs.',
        exercises: [
          {
            slug: 'barbell-romanian-deadlift',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 150,
          },
          {
            slug: 'bulgarian-split-squat',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 105,
          },
          {
            slug: 'leg-extension',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'lying-leg-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'barbell-hip-thrust',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 12,
            restSeconds: 105,
          },
          {
            slug: 'seated-calf-raise',
            role: 'ISOLATION',
            baseSets: 4,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'cable-crunch',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
        ],
      },
    ],
    nutritionRotation: {
      breakfasts: [
        'protein-berry-oats-bowl',
        'egg-white-avocado-toast',
        'oats-yogurt-banana',
        'cottage-cheese-berry-toast',
      ],
      lunches: [
        'turkey-basmati-avocado-bowl',
        'lean-beef-potato-broccoli-plate',
        'chicken-rice-broccoli',
        'chicken-quinoa-greens-salad',
      ],
      dinners: [
        'beef-basmati-spinach-skillet',
        'salmon-potato-greens-plate',
        'turkey-sweet-potato-broccoli-dinner',
        'salmon-quinoa-carrots',
      ],
      snacks: [
        'cottage-cheese-berries-almonds-snack',
        'apple-peanut-butter-yogurt-snack',
        'greek-yogurt-banana-snack',
        'whey-oats-peanut-butter-snack',
      ],
      preWorkouts: [
        'dates-banana-whey-pre-workout',
        'wheat-toast-honey-egg-whites-pre-workout',
        'oats-banana-pre-workout',
      ],
      postWorkouts: [
        'whey-banana-honey-recovery-shake',
        'turkey-basmati-post-workout-bowl',
        'chicken-potato-post-workout',
      ],
      morningSnackOnTrainingDays: false,
      restDaySnackMode: 'MORNING_AND_EVENING',
    },
  },

  // =========================================================================
  // 4. 5 DAYS / WEEK — IRON SOVEREIGN (PPL + Upper/Lower Hybrid Hypertrophy)
  // =========================================================================
  {
    slug: 'iron-sovereign-5d',
    title: 'Iron Sovereign',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: [...ALL_GOALS],
    idealLevel: 'ADVANCED',
    supportedLevels: [...ALL_LEVELS],
    trainingDaysPerWeek: 5,
    description:
      'High-volume 12-week 5-day Push/Pull/Legs + Upper/Lower hybrid program engineered for maximal muscle mass, compound strength, and high-calorie clean fueling.',
    intendedAudience:
      'Experienced intermediate and advanced lifters training 5 days per week aiming for serious hypertrophy, maximum weekly volume, and full physique development.',
    hintText:
      'Choose Iron Sovereign for trainees training 5 days per week. Combines dedicated Push, Pull, and Legs days with Upper and Lower hybrid sessions for 15–18 weekly working sets and 6 training-day meals.',
    suitabilityNotes: [
      '5-day PPL + Upper/Lower hybrid split with built-in mid-week and Sunday recovery',
      'Targets every muscle group twice weekly with high mechanical tension and stretch overload',
      'Features barbell, machine hack squat, incline press, and targeted arm specialization',
      '6 high-protein meals on training days (including pre/post workout fuel) and 5 on rest days',
    ],
    monthTitles: [
      'Month 1: Volume Accumulation',
      'Month 2: Heavy Overload Block',
      'Month 3: Strength Peak & Deload',
    ],
    trainingDayIndexes: [0, 1, 2, 4, 5],
    sessions: [
      {
        title: 'Push — Chest, Shoulders & Triceps',
        focusSummary:
          'Heavy barbell bench press, incline dumbbell hypertrophy, overhead machine press, cable chest isolation, lateral delts, and dual-head triceps work.',
        exercises: [
          {
            slug: 'barbell-bench-press',
            role: 'PRIMARY',
            baseSets: 4,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 150,
          },
          {
            slug: 'incline-dumbbell-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'machine-shoulder-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 105,
          },
          {
            slug: 'cable-chest-fly',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'cable-lateral-raise',
            role: 'ISOLATION',
            baseSets: 4,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'overhead-cable-triceps-extension',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'cable-triceps-pushdown',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
        ],
      },
      {
        title: 'Pull — Back Thickness, Width & Biceps',
        focusSummary:
          'Barbell bent-over row and lat pulldown foundation complemented by chest-supported rows, straight-arm lat isolation, rear delts, and full biceps development.',
        exercises: [
          {
            slug: 'barbell-bent-over-row',
            role: 'PRIMARY',
            baseSets: 4,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 150,
          },
          {
            slug: 'lat-pulldown',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 105,
          },
          {
            slug: 'chest-supported-machine-row',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'straight-arm-cable-pulldown',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'reverse-pec-deck-fly',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'barbell-biceps-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 75,
          },
          {
            slug: 'incline-dumbbell-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 60,
          },
        ],
      },
      {
        title: 'Legs — Quad Overload & Calves',
        focusSummary:
          'Barbell back squat and machine hack squat quad focus balanced with dumbbell hinges, quad/hamstring isolations, standing calves, and hanging core.',
        exercises: [
          {
            slug: 'barbell-back-squat',
            role: 'PRIMARY',
            baseSets: 4,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 180,
          },
          {
            slug: 'hack-squat',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'dumbbell-romanian-deadlift',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 105,
          },
          {
            slug: 'leg-extension',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'seated-leg-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'standing-calf-raise',
            role: 'ISOLATION',
            baseSets: 4,
            repsMin: 10,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'hanging-knee-raise',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 10,
            repsMax: 15,
            restSeconds: 60,
          },
        ],
      },
      {
        title: 'Upper Hybrid — Incline, Pull & Arms',
        focusSummary:
          'Second weekly upper stimulus emphasizing upper chest, vertical pulling, cable rowing, standing shoulder press, external rotation, and arm thickness.',
        exercises: [
          {
            slug: 'incline-barbell-bench-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 150,
          },
          {
            slug: 'assisted-pull-up',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'seated-cable-row',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'dumbbell-overhead-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 105,
          },
          {
            slug: 'cable-face-pull',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 15,
            repsMax: 18,
            restSeconds: 60,
          },
          {
            slug: 'dumbbell-lateral-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'hammer-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 60,
          },
          {
            slug: 'dumbbell-overhead-triceps-extension',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 60,
          },
        ],
      },
      {
        title: 'Lower Hybrid — Posterior Chain & Glutes',
        focusSummary:
          'Heavy barbell Romanian deadlifts and barbell hip thrusts followed by unilateral split squats, leg press volume, lying curls, soleus calves, and cable abs.',
        exercises: [
          {
            slug: 'barbell-romanian-deadlift',
            role: 'PRIMARY',
            baseSets: 4,
            repsMin: 6,
            repsMax: 8,
            restSeconds: 150,
          },
          {
            slug: 'barbell-hip-thrust',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'bulgarian-split-squat',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 105,
          },
          {
            slug: 'leg-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 105,
          },
          {
            slug: 'lying-leg-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'seated-calf-raise',
            role: 'ISOLATION',
            baseSets: 4,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'cable-crunch',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
        ],
      },
    ],
    nutritionRotation: {
      breakfasts: [
        'protein-berry-oats-bowl',
        'oats-yogurt-banana',
        'egg-white-avocado-toast',
        'cottage-cheese-berry-toast',
      ],
      lunches: [
        'lean-beef-potato-broccoli-plate',
        'turkey-basmati-avocado-bowl',
        'chicken-rice-broccoli',
        'tuna-lentil-spinach-bowl',
      ],
      dinners: [
        'beef-basmati-spinach-skillet',
        'salmon-potato-greens-plate',
        'turkey-sweet-potato-broccoli-dinner',
        'salmon-quinoa-carrots',
      ],
      snacks: [
        'whey-oats-peanut-butter-snack',
        'cottage-cheese-berries-almonds-snack',
        'apple-peanut-butter-yogurt-snack',
        'greek-yogurt-banana-snack',
      ],
      preWorkouts: [
        'dates-banana-whey-pre-workout',
        'wheat-toast-honey-egg-whites-pre-workout',
        'oats-banana-pre-workout',
      ],
      postWorkouts: [
        'whey-banana-honey-recovery-shake',
        'turkey-basmati-post-workout-bowl',
        'chicken-potato-post-workout',
      ],
      morningSnackOnTrainingDays: true,
      restDaySnackMode: 'MORNING_AND_EVENING',
    },
  },

  // =========================================================================
  // 5. 6 DAYS / WEEK — APEX ENGINE (Hybrid Conditioning & Muscular Endurance)
  // =========================================================================
  {
    slug: 'apex-engine-6d',
    title: 'Apex Engine',
    primaryGoal: 'IMPROVE_ENDURANCE',
    supportedGoals: [...ALL_GOALS],
    idealLevel: 'INTERMEDIATE',
    supportedLevels: [...ALL_LEVELS],
    trainingDaysPerWeek: 6,
    description:
      'High-frequency 12-week 6-day hybrid strength and muscular endurance program separating strength and metabolic density days with glycogen-focused athletic fueling.',
    intendedAudience:
      'Committed athletes and high-frequency gym members training 6 days per week to build work capacity, muscular stamina, lean conditioning, and full-body resilience.',
    hintText:
      'Choose Apex Engine for trainees training 6 days per week. Separates strength, upper/lower stamina, and metabolic conditioning days to prevent interference while fueling high output with 6 meals/day.',
    suitabilityNotes: [
      '6-day structured split separating lower power, upper capacity, conditioning, and posterior endurance',
      'Minimizes central fatigue via smart rest intervals, unilateral work, and rotational core',
      'Builds cardiovascular work capacity while preserving and building lean muscle',
      'High-glycogen 6-meal athletic fueling on training days with pre/post workout nutrition',
    ],
    monthTitles: [
      'Month 1: Aerobic Base & Work Capacity',
      'Month 2: Threshold Density & Stamina',
      'Month 3: Hybrid Peak & Taper Deload',
    ],
    trainingDayIndexes: [0, 1, 2, 3, 4, 5],
    sessions: [
      {
        title: 'Lower Power & Leg Stamina',
        focusSummary:
          'Foundational barbell squats and walking lunges for unilateral leg durability, paired with hamstring curls, calves, and anti-rotation Pallof core.',
        exercises: [
          {
            slug: 'barbell-back-squat',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'dumbbell-walking-lunge',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 12,
            repsMax: 16,
            restSeconds: 75,
          },
          {
            slug: 'seated-leg-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'standing-calf-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 15,
            repsMax: 20,
            restSeconds: 45,
          },
          {
            slug: 'pallof-press',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 45,
          },
        ],
      },
      {
        title: 'Upper Push & Pressing Capacity',
        focusSummary:
          'Incline dumbbell pressing, high-rep bodyweight push-up stamina, overhead strength, constant-tension lateral raises, triceps, and endurance plank.',
        exercises: [
          {
            slug: 'incline-dumbbell-press',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'push-up',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 15,
            repsMax: 20,
            restSeconds: 60,
          },
          {
            slug: 'dumbbell-overhead-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'cable-lateral-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 15,
            repsMax: 18,
            restSeconds: 45,
          },
          {
            slug: 'cable-triceps-pushdown',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 45,
          },
          {
            slug: 'front-plank',
            role: 'TIMED_CORE',
            baseSets: 3,
            durationSeconds: 60,
            restSeconds: 45,
          },
        ],
      },
      {
        title: 'Upper Pull & Posture Engine',
        focusSummary:
          'Assisted pull-ups, cable and unilateral dumbbell rows for upper-back endurance, shoulder-health face pulls, grip-building hammer curls, and core bracing.',
        exercises: [
          {
            slug: 'assisted-pull-up',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'seated-cable-row',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'one-arm-dumbbell-row',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 60,
          },
          {
            slug: 'cable-face-pull',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 15,
            repsMax: 20,
            restSeconds: 45,
          },
          {
            slug: 'hammer-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 45,
          },
          {
            slug: 'dead-bug',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 14,
            repsMax: 18,
            restSeconds: 45,
          },
        ],
      },
      {
        title: 'Metabolic Conditioning & Athletic Core',
        focusSummary:
          'Low-joint-impact metabolic circuit driving cardiovascular work capacity, glute activation, lumbar stability, and deep rotational and lateral core endurance.',
        exercises: [
          {
            slug: 'bodyweight-squat',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 20,
            repsMax: 25,
            restSeconds: 45,
          },
          {
            slug: 'goblet-squat',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 15,
            repsMax: 18,
            restSeconds: 60,
          },
          {
            slug: 'push-up',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 12,
            repsMax: 18,
            restSeconds: 45,
          },
          {
            slug: 'glute-bridge',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 15,
            repsMax: 20,
            restSeconds: 45,
          },
          {
            slug: 'bird-dog',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 16,
            restSeconds: 40,
          },
          {
            slug: 'side-plank',
            role: 'TIMED_CORE',
            baseSets: 3,
            durationSeconds: 45,
            restSeconds: 40,
          },
          {
            slug: 'hanging-knee-raise',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 45,
          },
        ],
      },
      {
        title: 'Posterior Chain & Unilateral Endurance',
        focusSummary:
          'Barbell hip hinges, Bulgarian split squats, high-rep leg press, lying hamstring curls, soleus calves, and weighted cable trunk flexion.',
        exercises: [
          {
            slug: 'barbell-romanian-deadlift',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 8,
            repsMax: 10,
            restSeconds: 120,
          },
          {
            slug: 'bulgarian-split-squat',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 75,
          },
          {
            slug: 'leg-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'lying-leg-curl',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'seated-calf-raise',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 15,
            repsMax: 20,
            restSeconds: 45,
          },
          {
            slug: 'cable-crunch',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 15,
            repsMax: 18,
            restSeconds: 45,
          },
        ],
      },
      {
        title: 'Full-Body Athletic Engine & Stability',
        focusSummary:
          'High-stability machine hack squats, machine pressing, vertical and straight-arm lat work, dynamic walking lunges, and anti-rotation cable core.',
        exercises: [
          {
            slug: 'hack-squat',
            role: 'PRIMARY',
            baseSets: 3,
            repsMin: 10,
            repsMax: 12,
            restSeconds: 90,
          },
          {
            slug: 'machine-chest-press',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'lat-pulldown',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 75,
          },
          {
            slug: 'dumbbell-walking-lunge',
            role: 'SECONDARY',
            baseSets: 3,
            repsMin: 14,
            repsMax: 18,
            restSeconds: 60,
          },
          {
            slug: 'straight-arm-cable-pulldown',
            role: 'ISOLATION',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 60,
          },
          {
            slug: 'pallof-press',
            role: 'REPS_CORE',
            baseSets: 3,
            repsMin: 12,
            repsMax: 15,
            restSeconds: 45,
          },
        ],
      },
    ],
    nutritionRotation: {
      breakfasts: [
        'protein-berry-oats-bowl',
        'oats-yogurt-banana',
        'egg-white-avocado-toast',
        'egg-sweet-potato-spinach',
      ],
      lunches: [
        'turkey-basmati-avocado-bowl',
        'chicken-rice-broccoli',
        'lean-beef-potato-broccoli-plate',
        'tuna-lentil-spinach-bowl',
      ],
      dinners: [
        'salmon-potato-greens-plate',
        'turkey-sweet-potato-broccoli-dinner',
        'beef-basmati-spinach-skillet',
        'salmon-quinoa-carrots',
      ],
      snacks: [
        'greek-yogurt-banana-snack',
        'whey-oats-peanut-butter-snack',
        'apple-peanut-butter-yogurt-snack',
        'cottage-cheese-berries-almonds-snack',
      ],
      preWorkouts: [
        'dates-banana-whey-pre-workout',
        'oats-banana-pre-workout',
        'wheat-toast-honey-egg-whites-pre-workout',
      ],
      postWorkouts: [
        'whey-banana-honey-recovery-shake',
        'turkey-basmati-post-workout-bowl',
        'tuna-rice-post-workout',
      ],
      morningSnackOnTrainingDays: true,
      restDaySnackMode: 'MORNING_AND_AFTERNOON',
    },
  },
] as const;

export const CURATED_PROGRAM_SLUGS: readonly string[] =
  PROGRAM_CATALOG_SPECS.map((s) => s.slug);

export interface ResolvedPrescription {
  readonly setCount: number;
  readonly repsMin: number | null;
  readonly repsMax: number | null;
  readonly durationSeconds: number | null;
  readonly restSeconds: number;
}

/**
 * Applies authentic 12-week NSCA/ACSM 3-mesocycle periodization:
 * - Month 1 (Weeks 1-4): Accumulation base, +1 set on primary compounds in week 4
 * - Month 2 (Weeks 5-8): Intensification (tighter rep targets, higher mechanical tension, progressive sets)
 * - Month 3 (Weeks 9-11): Peak overreach volume & intensity
 * - Week 12 (monthIndex=2, weekIndex=3): Deload taper (~45% volume reduction, 4+ RIR)
 */
export function resolvePeriodizedPrescription(
  ex: ExercisePrescriptionTemplate,
  monthIndex: number,
  weekIndex: number,
): ResolvedPrescription {
  const isDeload = monthIndex === 2 && weekIndex === 3;
  let sets = ex.baseSets;

  if (isDeload) {
    sets = Math.max(2, Math.round(ex.baseSets * 0.6));
  } else if (monthIndex === 0) {
    if (weekIndex === 3 && ex.role === 'PRIMARY') {
      sets = Math.min(5, ex.baseSets + 1);
    }
  } else if (monthIndex === 1) {
    if (ex.role === 'PRIMARY' && weekIndex >= 1) {
      sets = Math.min(5, ex.baseSets + 1);
    } else if (ex.role === 'SECONDARY' && weekIndex >= 2) {
      sets = Math.min(4, ex.baseSets + 1);
    }
  } else {
    // Month 3 Peak (Weeks 9-11)
    if (ex.role === 'PRIMARY') {
      sets = Math.min(5, ex.baseSets + 1);
    } else if (ex.role === 'SECONDARY' && weekIndex >= 1) {
      sets = Math.min(4, ex.baseSets + 1);
    } else if (ex.role === 'ISOLATION' && weekIndex === 2) {
      sets = Math.min(4, ex.baseSets + 1);
    }
  }

  if (ex.role === 'TIMED_CORE') {
    const baseDur = ex.durationSeconds ?? 45;
    const bonus = isDeload
      ? 0
      : monthIndex === 0
        ? 0
        : monthIndex === 1
          ? 10
          : 15;
    return {
      setCount: sets,
      repsMin: null,
      repsMax: null,
      durationSeconds: baseDur + bonus,
      restSeconds: ex.restSeconds,
    };
  }

  let repsMin = ex.repsMin ?? 8;
  let repsMax = ex.repsMax ?? 12;
  let restSeconds = ex.restSeconds;

  if (!isDeload && ex.role === 'PRIMARY') {
    if (monthIndex === 1) {
      repsMin = Math.max(5, repsMin - 1);
      repsMax = Math.max(repsMin + 2, repsMax - 1);
      restSeconds = Math.min(180, restSeconds + 15);
    } else if (monthIndex === 2) {
      repsMin = Math.max(5, repsMin - 2);
      repsMax = Math.max(repsMin + 2, repsMax - 2);
      restSeconds = Math.min(180, restSeconds + 30);
    }
  }

  return {
    setCount: sets,
    repsMin,
    repsMax,
    durationSeconds: null,
    restSeconds,
  };
}

export function buildPeriodizedWorkoutMetadata(
  session: WorkoutSessionTemplate,
  monthIndex: number,
  weekIndex: number,
): { title: string; description: string } {
  const weekNum = monthIndex * 4 + weekIndex + 1;
  if (monthIndex === 2 && weekIndex === 3) {
    return {
      title: `${session.title} — Deload`,
      description: `${session.focusSummary} Week 12 Deload Protocol: working volume reduced ~40% with crisp form at 4+ RIR to clear accumulated fatigue and lock in 12-week gains.`,
    };
  }
  const phaseCue =
    monthIndex === 0
      ? `Week ${weekNum} (Accumulation Phase): prioritize full range of motion, 2-second controlled eccentrics, and finish sets with 2–3 reps in reserve (RIR).`
      : monthIndex === 1
        ? `Week ${weekNum} (Intensification Phase): apply double progression—increase load once you hit the top of the rep window at 1–2 RIR.`
        : `Week ${weekNum} (Peak Performance Phase): execute highest mechanical tension of the block at 1 RIR while maintaining strict tempo and full rest.`;
  return {
    title: session.title,
    description: `${session.focusSummary} ${phaseCue}`,
  };
}

/**
 * Generates authentic daily meals for a given day of the week:
 * - Training days include PRE_WORKOUT and POST_WORKOUT with localTime: null (no fixed clock time)
 * - Rest days swap peri-workout meals for structured SNACK timing
 * - BREAKFAST, LUNCH, DINNER appear at most once per day
 */
export function buildDayMealSlots(
  spec: ProgramCatalogSpec,
  isTrainingDay: boolean,
  dayIndex: number,
): DayMealPlanSlot[] {
  const rot = spec.nutritionRotation;
  const pick = (list: readonly string[], offset = 0) =>
    list[(dayIndex + offset) % list.length];

  const breakfast: DayMealPlanSlot = {
    mealType: 'BREAKFAST',
    localTime: '08:00',
    mealSlug: pick(rot.breakfasts),
  };
  const lunch: DayMealPlanSlot = {
    mealType: 'LUNCH',
    localTime: '13:00',
    mealSlug: pick(rot.lunches),
  };
  const dinner: DayMealPlanSlot = {
    mealType: 'DINNER',
    localTime: '20:30',
    mealSlug: pick(rot.dinners),
  };

  if (isTrainingDay) {
    const slots: DayMealPlanSlot[] = [breakfast];
    if (rot.morningSnackOnTrainingDays) {
      slots.push({
        mealType: 'SNACK',
        localTime: '11:00',
        mealSlug: pick(rot.snacks),
      });
    }
    slots.push(lunch);
    slots.push({
      mealType: 'PRE_WORKOUT',
      localTime: null,
      mealSlug: pick(rot.preWorkouts),
    });
    slots.push({
      mealType: 'POST_WORKOUT',
      localTime: null,
      mealSlug: pick(rot.postWorkouts),
    });
    slots.push(dinner);
    return slots;
  }

  // Rest day meal timing
  const slots: DayMealPlanSlot[] = [breakfast];
  if (
    rot.restDaySnackMode === 'MORNING_AND_EVENING' ||
    rot.restDaySnackMode === 'MORNING_AND_AFTERNOON'
  ) {
    slots.push({
      mealType: 'SNACK',
      localTime: '11:00',
      mealSlug: pick(rot.snacks, 0),
    });
  }
  slots.push(lunch);
  if (
    rot.restDaySnackMode === 'AFTERNOON' ||
    rot.restDaySnackMode === 'MORNING_AND_AFTERNOON'
  ) {
    slots.push({
      mealType: 'SNACK',
      localTime: '16:30',
      mealSlug: pick(rot.snacks, 1),
    });
  }
  slots.push(dinner);
  if (rot.restDaySnackMode === 'MORNING_AND_EVENING') {
    slots.push({
      mealType: 'SNACK',
      localTime: '22:00',
      mealSlug: pick(rot.snacks, 1),
    });
  }
  return slots;
}

/**
 * Hard-deletes any legacy programs not in CURATED_PROGRAM_SLUGS along with
 * their dependent mock enrollments, scheduled days, sessions, nutrition days,
 * meal slots, hints, workouts, and nutrition plans.
 */
export async function hardDeleteLegacyPrograms(
  runner:
    | EntityManager
    | { query: (sql: string, params?: unknown[]) => Promise<unknown> },
): Promise<{ deletedPrograms: number; deletedEnrollments: number }> {
  const exec = (sql: string, params?: unknown[]) =>
    query(runner as EntityManager, sql, params);

  const oldPrograms = await exec(
    `SELECT id FROM programs WHERE NOT (slug = ANY($1::text[]))`,
    [[...CURATED_PROGRAM_SLUGS]],
  );
  if (!oldPrograms.length) {
    return { deletedPrograms: 0, deletedEnrollments: 0 };
  }

  const oldProgramIds: string[] = oldPrograms.map((r: { id: string }) => r.id);
  const oldVersions = await exec(
    `SELECT id, nutrition_plan_version_id FROM program_versions WHERE program_id = ANY($1::uuid[])`,
    [oldProgramIds],
  );
  const oldPvIds: string[] = oldVersions.map((r: { id: string }) => r.id);
  const oldNpvIds: string[] = [
    ...new Set(
      oldVersions
        .map(
          (r: { nutrition_plan_version_id: string }) =>
            r.nutrition_plan_version_id,
        )
        .filter(Boolean),
    ),
  ];

  const oldNpRows = oldNpvIds.length
    ? await exec(
        `SELECT DISTINCT nutrition_plan_id FROM nutrition_plan_versions WHERE id = ANY($1::uuid[])`,
        [oldNpvIds],
      )
    : [];
  const oldNpIds: string[] = oldNpRows.map(
    (r: { nutrition_plan_id: string }) => r.nutrition_plan_id,
  );

  const oldWorkoutRows = oldPvIds.length
    ? await exec(
        `SELECT DISTINCT wr.id AS revision_id, wr.workout_id
         FROM plan_days pd
         JOIN plan_weeks pw ON pw.id = pd.week_id
         JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
         JOIN workout_revisions wr ON wr.id = pd.workout_revision_id
         WHERE mp.program_version_id = ANY($1::uuid[])`,
        [oldPvIds],
      )
    : [];
  const oldWrIds: string[] = oldWorkoutRows.map(
    (r: { revision_id: string }) => r.revision_id,
  );
  const oldWorkoutIds: string[] = [
    ...new Set(oldWorkoutRows.map((r: { workout_id: string }) => r.workout_id)),
  ];

  const oldEnrollments = oldPvIds.length
    ? await exec(
        `SELECT id, recommendation_run_id FROM program_enrollments WHERE program_version_id = ANY($1::uuid[])`,
        [oldPvIds],
      )
    : [];
  const oldEnrollmentIds: string[] = oldEnrollments.map(
    (r: { id: string }) => r.id,
  );
  const oldRunIds: string[] = oldEnrollments
    .map((r: { recommendation_run_id: string }) => r.recommendation_run_id)
    .filter(Boolean);

  await exec(`SET LOCAL motion.allow_program_delete = 'on'`);

  if (oldEnrollmentIds.length) {
    // Cascades scheduled_days, workout_sessions, set_logs, manual_completions, daily_fitting_runs,
    // completed_training_months, nutrition_days, scheduled_meals, scheduled_meal_items, substitutions;
    // sets user_check_ins.enrollment_id = NULL.
    await exec(`DELETE FROM program_enrollments WHERE id = ANY($1::uuid[])`, [
      oldEnrollmentIds,
    ]);
  }
  if (oldRunIds.length) {
    await exec(`DELETE FROM recommendation_runs WHERE id = ANY($1::uuid[])`, [
      oldRunIds,
    ]);
  }
  if (oldPvIds.length) {
    await exec(
      `DELETE FROM recommendation_runs
       WHERE decision->>'selectedProgramVersionId' = ANY($1::text[])
         AND NOT EXISTS (
           SELECT 1 FROM program_enrollments pe WHERE pe.recommendation_run_id = recommendation_runs.id
         )`,
      [oldPvIds],
    );
    await exec(
      `UPDATE program_versions SET approved_hint_version_id = NULL WHERE id = ANY($1::uuid[])`,
      [oldPvIds],
    );
    await exec(
      `DELETE FROM program_hint_versions WHERE program_version_id = ANY($1::uuid[])`,
      [oldPvIds],
    );
    await exec(
      `DELETE FROM program_version_supported_goals WHERE program_version_id = ANY($1::uuid[])`,
      [oldPvIds],
    );
    await exec(
      `DELETE FROM program_version_supported_levels WHERE program_version_id = ANY($1::uuid[])`,
      [oldPvIds],
    );
    await exec(
      `DELETE FROM plan_days
       WHERE week_id IN (
         SELECT pw.id FROM plan_weeks pw
         JOIN monthly_plans mp ON mp.id = pw.monthly_plan_id
         WHERE mp.program_version_id = ANY($1::uuid[])
       )`,
      [oldPvIds],
    );
    await exec(
      `DELETE FROM plan_weeks
       WHERE monthly_plan_id IN (
         SELECT id FROM monthly_plans WHERE program_version_id = ANY($1::uuid[])
       )`,
      [oldPvIds],
    );
    await exec(
      `DELETE FROM monthly_plans WHERE program_version_id = ANY($1::uuid[])`,
      [oldPvIds],
    );
  }
  if (oldNpvIds.length) {
    await exec(
      `DELETE FROM meal_slots
       WHERE template_day_id IN (
         SELECT id FROM nutrition_template_days WHERE nutrition_plan_version_id = ANY($1::uuid[])
       )`,
      [oldNpvIds],
    );
    await exec(
      `DELETE FROM nutrition_template_days WHERE nutrition_plan_version_id = ANY($1::uuid[])`,
      [oldNpvIds],
    );
  }
  if (oldPvIds.length) {
    await exec(`DELETE FROM program_versions WHERE id = ANY($1::uuid[])`, [
      oldPvIds,
    ]);
  }
  await exec(`DELETE FROM programs WHERE id = ANY($1::uuid[])`, [
    oldProgramIds,
  ]);
  if (oldNpvIds.length) {
    await exec(
      `DELETE FROM nutrition_plan_versions WHERE id = ANY($1::uuid[])`,
      [oldNpvIds],
    );
  }
  if (oldNpIds.length) {
    await exec(
      `DELETE FROM nutrition_plans
       WHERE id = ANY($1::uuid[])
         AND NOT EXISTS (SELECT 1 FROM nutrition_plan_versions npv WHERE npv.nutrition_plan_id = nutrition_plans.id)`,
      [oldNpIds],
    );
  }
  if (oldWrIds.length) {
    await exec(
      `DELETE FROM workout_exercises WHERE workout_revision_id = ANY($1::uuid[])`,
      [oldWrIds],
    );
    await exec(
      `DELETE FROM workout_revisions
       WHERE id = ANY($1::uuid[])
         AND NOT EXISTS (SELECT 1 FROM plan_days pd WHERE pd.workout_revision_id = workout_revisions.id)`,
      [oldWrIds],
    );
  }
  if (oldWorkoutIds.length) {
    await exec(
      `DELETE FROM workouts
       WHERE id = ANY($1::uuid[])
         AND NOT EXISTS (SELECT 1 FROM workout_revisions wr WHERE wr.workout_id = workouts.id)`,
      [oldWorkoutIds],
    );
  }

  return {
    deletedPrograms: oldProgramIds.length,
    deletedEnrollments: oldEnrollmentIds.length,
  };
}

/**
 * Inserts any missing programs from PROGRAM_CATALOG_SPECS (5 curated 12-week
 * programs) using already-published exercises and meals inside the supplied
 * transaction/runner.
 */
export async function insertCuratedPrograms(
  runner:
    | EntityManager
    | { query: (sql: string, params?: unknown[]) => Promise<unknown> },
): Promise<number> {
  const exec = (sql: string, params?: unknown[]) =>
    query(runner as EntityManager, sql, params);

  const exerciseRows = await exec(
    `SELECT e.slug, er.id AS revision_id
     FROM exercises e
     JOIN LATERAL (
       SELECT id FROM exercise_revisions
       WHERE exercise_id=e.id AND status='PUBLISHED' AND deleted_at IS NULL
       ORDER BY version DESC LIMIT 1
     ) er ON true
     WHERE e.deleted_at IS NULL AND NOT e.archived`,
  );
  const exerciseBySlug = new Map<string, string>(
    exerciseRows.map((r: { slug: string; revision_id: string }) => [
      r.slug,
      r.revision_id,
    ]),
  );

  const mealRows = await exec(
    `SELECT ml.slug, mv.id AS version_id
     FROM meals ml
     JOIN LATERAL (
       SELECT id FROM meal_versions
       WHERE meal_id=ml.id AND status='PUBLISHED' AND deleted_at IS NULL
       ORDER BY version DESC LIMIT 1
     ) mv ON true
     WHERE ml.deleted_at IS NULL AND NOT ml.archived`,
  );
  const mealBySlug = new Map<string, string>(
    mealRows.map((r: { slug: string; version_id: string }) => [
      r.slug,
      r.version_id,
    ]),
  );

  if (exerciseBySlug.size === 0 || mealBySlug.size === 0) {
    return 0;
  }

  const [approver] = await exec(
    `SELECT user_id FROM user_roles WHERE role_code='ADMIN' LIMIT 1`,
  );
  const isProd = process.env.NODE_ENV === 'production';

  let insertedPrograms = 0;

  for (const spec of PROGRAM_CATALOG_SPECS) {
    const [existing] = await exec(
      'SELECT id, archived, deleted_at FROM programs WHERE slug=$1',
      [spec.slug],
    );
    if (existing) {
      // Backfill approved hint if admin exists now but didn't exist when seeded
      if (approver && !existing.archived && !existing.deleted_at) {
        const [v1] = await exec(
          `SELECT pv.id, pv.approved_hint_version_id,
                  (SELECT count(*)::int FROM program_hint_versions h WHERE h.program_version_id = pv.id) AS hint_count
           FROM program_versions pv
           WHERE pv.program_id=$1 AND pv.version=1 AND pv.deleted_at IS NULL`,
          [existing.id],
        );
        if (v1 && !v1.approved_hint_version_id && Number(v1.hint_count) === 0) {
          const hintId = stableUuid(`motion-program-hint:${spec.slug}:v1`);
          await exec(`SET LOCAL motion.allow_hint_replace = 'on'`);
          await exec(
            `INSERT INTO program_hint_versions(id,program_version_id,version,original_text,structured_hints)
             VALUES($1,$2,1,$3,$4)`,
            [
              hintId,
              v1.id,
              spec.hintText,
              JSON.stringify({
                summary: spec.hintText,
                intendedAudience: spec.intendedAudience,
                suitabilityNotes: spec.suitabilityNotes,
              }),
            ],
          );
          await exec(
            `UPDATE program_hint_versions SET status='APPROVED', approved_by=$2, approved_at=now() WHERE id=$1`,
            [hintId, approver.user_id],
          );
          await exec(
            `UPDATE program_versions SET approved_hint_version_id=$2 WHERE id=$1`,
            [v1.id, hintId],
          );
        }
      }
      continue;
    }

    const missingExercise = spec.sessions
      .flatMap((s) => s.exercises.map((e) => e.slug))
      .find((slug) => !exerciseBySlug.has(slug));
    const allNeededMeals = [
      ...spec.nutritionRotation.breakfasts,
      ...spec.nutritionRotation.lunches,
      ...spec.nutritionRotation.dinners,
      ...spec.nutritionRotation.snacks,
      ...spec.nutritionRotation.preWorkouts,
      ...spec.nutritionRotation.postWorkouts,
    ];
    const missingMeal = allNeededMeals.find((slug) => !mealBySlug.has(slug));

    if (missingExercise || missingMeal) {
      if (isProd) {
        console.warn(
          `[seed-programs] Skipping program "${spec.slug}" because referenced ${missingExercise ? `exercise "${missingExercise}"` : `meal "${missingMeal}"`} is missing.`,
        );
        continue;
      }
      throw new Error(
        missingExercise
          ? `Missing published exercise revision for slug ${missingExercise}`
          : `Missing published meal for slug ${missingMeal}`,
      );
    }

    const programId = stableUuid(`motion-program:${spec.slug}`);
    const versionId = stableUuid(`motion-program-version:${spec.slug}:v1`);
    const nutritionPlanId = stableUuid(`motion-nutrition-plan:${spec.slug}`);
    const nutritionVersionId = stableUuid(
      `motion-nutrition-version:${spec.slug}:v1`,
    );
    const durationDays = spec.monthTitles.length * 28; // 84 days (3 months)

    await exec('INSERT INTO programs(id,slug) VALUES($1,$2)', [
      programId,
      spec.slug,
    ]);
    await exec('INSERT INTO nutrition_plans(id,slug) VALUES($1,$2)', [
      nutritionPlanId,
      `${spec.slug}-nutrition-v1`,
    ]);
    await exec(
      `INSERT INTO nutrition_plan_versions(id,nutrition_plan_id,version,duration_days)
       VALUES($1,$2,1,$3)`,
      [nutritionVersionId, nutritionPlanId, durationDays],
    );
    await exec(
      `INSERT INTO program_versions(
         id,program_id,version,title,primary_goal,ideal_level,
         training_days_per_week,description,
         intended_audience,nutrition_plan_version_id
       ) VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9)`,
      [
        versionId,
        programId,
        spec.title,
        spec.primaryGoal,
        spec.idealLevel,
        spec.trainingDaysPerWeek,
        spec.description,
        spec.intendedAudience,
        nutritionVersionId,
      ],
    );

    for (const goal of spec.supportedGoals) {
      await exec(
        `INSERT INTO program_version_supported_goals(program_version_id,primary_goal_code)
         VALUES($1,$2)`,
        [versionId, goal],
      );
    }
    for (const level of spec.supportedLevels) {
      await exec(
        `INSERT INTO program_version_supported_levels(program_version_id,fitness_level_code)
         VALUES($1,$2)`,
        [versionId, level],
      );
    }

    const trainingIndexMap = new Map<number, number>();
    spec.trainingDayIndexes.forEach((dayIdx, sessionIdx) => {
      trainingIndexMap.set(dayIdx, sessionIdx);
    });

    let ordinal = 0;
    const nutritionDayValues: string[] = [];
    const workoutValues: string[] = [];
    const workoutRevValues: string[] = [];
    const workoutExValues: string[] = [];
    const planDayValues: string[] = [];
    const mealSlotValues: string[] = [];
    const textParams: unknown[] = [];
    const pushText = (val: string) => {
      textParams.push(val);
      return `$${textParams.length}`;
    };

    for (
      let monthIndex = 0;
      monthIndex < spec.monthTitles.length;
      monthIndex++
    ) {
      const monthId = stableUuid(
        `motion-program-month:${spec.slug}:${monthIndex + 1}`,
      );
      await exec(
        `INSERT INTO monthly_plans(id,program_version_id,position,title)
         VALUES($1,$2,$3,$4)`,
        [monthId, versionId, monthIndex + 1, spec.monthTitles[monthIndex]],
      );

      for (let weekIndex = 0; weekIndex < 4; weekIndex++) {
        const weekId = stableUuid(
          `motion-program-week:${spec.slug}:${monthIndex + 1}:${weekIndex + 1}`,
        );
        await exec(
          `INSERT INTO plan_weeks(id,monthly_plan_id,position)
           VALUES($1,$2,$3)`,
          [weekId, monthId, weekIndex + 1],
        );

        for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
          ordinal++;
          const nutritionDayId = stableUuid(
            `motion-nutrition-day:${spec.slug}:${ordinal}`,
          );
          nutritionDayValues.push(
            `('${nutritionDayId}','${nutritionVersionId}',${ordinal})`,
          );

          const sessionIdx = trainingIndexMap.get(dayIndex);
          const isTraining = sessionIdx !== undefined;
          let workoutRevisionId: string | null = null;

          if (isTraining) {
            const session = spec.sessions[sessionIdx % spec.sessions.length];
            const meta = buildPeriodizedWorkoutMetadata(
              session,
              monthIndex,
              weekIndex,
            );
            const workoutId = stableUuid(
              `motion-workout:${spec.slug}:${ordinal}`,
            );
            workoutRevisionId = stableUuid(
              `motion-workout-rev:${spec.slug}:${ordinal}:v1`,
            );
            workoutValues.push(
              `('${workoutId}','${spec.slug}-day-${ordinal}')`,
            );
            workoutRevValues.push(
              `('${workoutRevisionId}','${workoutId}',1,${pushText(meta.title)},${pushText(meta.description)},'DRAFT')`,
            );

            for (let exPos = 0; exPos < session.exercises.length; exPos++) {
              const exTemplate = session.exercises[exPos];
              const exRevId = exerciseBySlug.get(exTemplate.slug)!;
              const rx = resolvePeriodizedPrescription(
                exTemplate,
                monthIndex,
                weekIndex,
              );
              const weId = stableUuid(
                `motion-workout-ex:${spec.slug}:${ordinal}:${exPos}`,
              );
              workoutExValues.push(
                `('${weId}','${workoutRevisionId}','${exRevId}',${exPos},${rx.setCount},${rx.repsMin ?? 'NULL'},${rx.repsMax ?? 'NULL'},${rx.durationSeconds ?? 'NULL'},${rx.restSeconds})`,
              );
            }
          }

          const planDayId = stableUuid(
            `motion-plan-day:${spec.slug}:${ordinal}`,
          );
          planDayValues.push(
            `('${planDayId}','${weekId}',${dayIndex + 1},'${isTraining ? 'TRAINING' : 'REST'}',${workoutRevisionId ? `'${workoutRevisionId}'` : 'NULL'},'${nutritionDayId}')`,
          );

          const daySlots = buildDayMealSlots(spec, isTraining, dayIndex);
          for (let slotPos = 0; slotPos < daySlots.length; slotPos++) {
            const slot = daySlots[slotPos];
            const mealVersionId = mealBySlug.get(slot.mealSlug)!;
            const msId = stableUuid(
              `motion-meal-slot:${spec.slug}:${ordinal}:${slotPos}`,
            );
            const timeSql =
              slot.localTime === null ? 'NULL' : `'${slot.localTime}'`;
            mealSlotValues.push(
              `('${msId}','${nutritionDayId}',${slotPos},'${slot.mealType}',${timeSql},'${mealVersionId}')`,
            );
          }
        }
      }
    }

    await exec(
      `INSERT INTO nutrition_template_days(id,nutrition_plan_version_id,day_position) VALUES ${nutritionDayValues.join(',')}`,
    );
    if (workoutValues.length) {
      await exec(
        `INSERT INTO workouts(id,slug) VALUES ${workoutValues.join(',')}`,
      );
      await exec(
        `INSERT INTO workout_revisions(id,workout_id,version,title,description,status) VALUES ${workoutRevValues.join(',')}`,
        textParams,
      );
      await exec(
        `INSERT INTO workout_exercises(id,workout_revision_id,exercise_revision_id,position,set_count,reps_min,reps_max,duration_seconds,rest_seconds) VALUES ${workoutExValues.join(',')}`,
      );
    }
    await exec(
      `INSERT INTO plan_days(id,week_id,position,kind,workout_revision_id,nutrition_template_day_id) VALUES ${planDayValues.join(',')}`,
    );
    await exec(
      `INSERT INTO meal_slots(id,template_day_id,position,meal_type,local_time,default_meal_version_id) VALUES ${mealSlotValues.join(',')}`,
    );

    if (approver) {
      const hintId = stableUuid(`motion-program-hint:${spec.slug}:v1`);
      await exec(
        `INSERT INTO program_hint_versions(id,program_version_id,version,original_text,structured_hints)
         VALUES($1,$2,1,$3,$4)`,
        [
          hintId,
          versionId,
          spec.hintText,
          JSON.stringify({
            summary: spec.hintText,
            intendedAudience: spec.intendedAudience,
            suitabilityNotes: spec.suitabilityNotes,
          }),
        ],
      );
      await exec(
        `UPDATE program_hint_versions SET status='APPROVED', approved_by=$2, approved_at=now() WHERE id=$1`,
        [hintId, approver.user_id],
      );
      await exec(
        `UPDATE program_versions SET approved_hint_version_id=$2 WHERE id=$1`,
        [versionId, hintId],
      );
    }

    await exec(
      `UPDATE workout_revisions SET status='PUBLISHED', revision=revision+1
       WHERE id IN (
         SELECT workout_revision_id FROM plan_days
         WHERE workout_revision_id IS NOT NULL
           AND week_id IN (
             SELECT w.id FROM plan_weeks w
             JOIN monthly_plans mp ON mp.id=w.monthly_plan_id
             WHERE mp.program_version_id=$1
           )
       )`,
      [versionId],
    );
    await exec(
      `UPDATE nutrition_plan_versions SET status='PUBLISHED', revision=revision+1 WHERE id=$1`,
      [nutritionVersionId],
    );
    await exec(
      `UPDATE program_versions SET status='PUBLISHED', revision=revision+1 WHERE id=$1`,
      [versionId],
    );

    insertedPrograms++;
  }

  return insertedPrograms;
}

export async function seedPublishedProgramsAndRuleset(
  db: DataSource,
  defaultModel?: string,
) {
  const model =
    defaultModel || process.env.AI_MODEL || 'google/gemini-3.5-flash-lite';

  const [counts] = await query(
    db,
    `SELECT (SELECT count(*)::int FROM exercise_revisions WHERE deleted_at IS NULL) AS ex_revs,
            (SELECT count(*)::int FROM food_versions WHERE deleted_at IS NULL) AS food_revs,
            (SELECT count(*)::int FROM meal_items) AS meal_items,
            (SELECT count(*)::int FROM workout_exercises) AS workout_ex,
            (SELECT count(*)::int FROM program_enrollments) AS enrollments`,
  );
  const [progCount] = await query(
    db,
    'SELECT count(*)::int AS count FROM programs WHERE deleted_at IS NULL',
  );
  if (
    process.env.NODE_ENV !== 'production' &&
    counts.enrollments === 0 &&
    (counts.ex_revs < 34 ||
      counts.food_revs < 17 ||
      counts.meal_items < 1 ||
      (progCount.count > 0 && counts.workout_ex === 0))
  ) {
    await query(
      db,
      `TRUNCATE content_seed_imports, exercises, foods, ingredients, food_reference_items, food_exchange_groups, meal_sections, meals, programs, nutrition_plans, workouts CASCADE`,
    );
  }

  const nutritionPath = resolve(__dirname, 'data/nutrition-library.v1.json');
  const exercisePath = resolve(__dirname, 'data/exercise-library.v2.json');
  const nutritionDataset = JSON.parse(readFileSync(nutritionPath, 'utf8')) as {
    ingredients?: Array<{ slug: string }>;
    foods?: Array<{ slug: string }>;
    foodSections?: Array<{ slug: string }>;
    meals?: Array<{ slug: string }>;
  };
  const exerciseDataset = JSON.parse(readFileSync(exercisePath, 'utf8')) as {
    exercises?: Array<{ slug: string }>;
  };
  const seededIngredientSlugs = (nutritionDataset.ingredients ?? []).map(
    (item) => item.slug,
  );
  const seededFoodSlugs = (nutritionDataset.foods ?? []).map(
    (item) => item.slug,
  );
  const seededFoodSectionSlugs = (nutritionDataset.foodSections ?? []).map(
    (item) => item.slug,
  );
  const seededMealSlugs = (nutritionDataset.meals ?? []).map(
    (item) => item.slug,
  );
  const seededExerciseSlugs = (exerciseDataset.exercises ?? []).map(
    (item) => item.slug,
  );

  await seedLookups(db);
  await seedContent(db);
  await importLibrary(db, nutritionPath);
  await importLibrary(db, exercisePath);

  return db.transaction(async (m) => {
    await query(m, 'SELECT pg_advisory_xact_lock(1793448099)');

    // Mark ONLY seeded base catalog entries as VERIFIED/PUBLISHED so admin drafts are never force-published.
    if (seededIngredientSlugs.length) {
      await query(
        m,
        `UPDATE ingredients SET verification_status='VERIFIED'
         WHERE verification_status='UNKNOWN' AND NOT archived AND slug = ANY($1::text[])`,
        [seededIngredientSlugs],
      );
    }
    if (seededFoodSlugs.length) {
      await query(
        m,
        `UPDATE food_versions fv SET status='PUBLISHED', revision=fv.revision+1
         FROM foods f
         WHERE fv.food_id = f.id
           AND fv.version = 1
           AND fv.status = 'DRAFT'
           AND fv.deleted_at IS NULL
           AND f.deleted_at IS NULL
           AND NOT f.archived
           AND f.slug = ANY($1::text[])`,
        [seededFoodSlugs],
      );
    }
    if (seededFoodSectionSlugs.length) {
      await query(
        m,
        `UPDATE food_exchange_group_versions gv SET status='PUBLISHED', revision=gv.revision+1
         FROM food_exchange_groups g
         WHERE gv.group_id = g.id
           AND gv.version = 1
           AND gv.status = 'DRAFT'
           AND gv.deleted_at IS NULL
           AND g.deleted_at IS NULL
           AND NOT g.archived
           AND g.slug = ANY($1::text[])`,
        [seededFoodSectionSlugs],
      );
    }
    // Reassign legacy main-meals while v1 meals are still DRAFT, before publishing them.
    await syncCanonicalMealSectionsAndMeals(m);

    if (seededMealSlugs.length) {
      await query(
        m,
        `UPDATE meal_versions mv SET status='PUBLISHED', revision=mv.revision+1
         FROM meals ml
         WHERE mv.meal_id = ml.id
           AND mv.version = 1
           AND mv.status = 'DRAFT'
           AND mv.deleted_at IS NULL
           AND ml.deleted_at IS NULL
           AND NOT ml.archived
           AND ml.slug = ANY($1::text[])`,
        [seededMealSlugs],
      );
    }
    if (seededExerciseSlugs.length) {
      await query(
        m,
        `UPDATE exercise_revisions er SET status='PUBLISHED', revision=er.revision+1
         FROM exercises e
         WHERE er.exercise_id = e.id
           AND er.version = 1
           AND er.status = 'DRAFT'
           AND er.deleted_at IS NULL
           AND e.deleted_at IS NULL
           AND NOT e.archived
           AND e.slug = ANY($1::text[])`,
        [seededExerciseSlugs],
      );
    }

    // Ensure curated exercises, USDA foods, exchange groups, meal sections, and meals are synced.
    await syncCuratedCatalogExpansion(m);

    const insertedPrograms = await insertCuratedPrograms(m);

    const [activeRuleset] = await query(
      m,
      'SELECT id,model FROM matching_rulesets WHERE active LIMIT 1',
    );
    let rulesetId = activeRuleset?.id ?? null;
    if (!activeRuleset) {
      rulesetId = stableUuid(`motion-gemini-ruleset:${model}:v1`);
      await query(
        m,
        `INSERT INTO matching_rulesets(
           id,status,active,instruction_version,instructions,model,
           policy_version,schema_version,evaluation_reference,published_at
         ) VALUES(
           $1,'PUBLISHED',true,'gemini-matching-v1',$2,$3,
           'matching-constraints-v1','matching-output-v1',
           'motion-expert-fixture-evaluation-v1',now()
         ) ON CONFLICT (id) DO NOTHING`,
        [
          rulesetId,
          'Compare all eligible candidate programs against the user profile and BMI context. When multiple candidates share the same primaryGoal, trainingDaysPerWeek, and supportedLevels, prefer candidates whose idealLevel, description, intendedAudience, and approvedHints best align with the user fitnessLevel, current weight vs target weight delta, and training focus.',
          model,
        ],
      );
    }

    return {
      insertedPrograms,
      totalCatalogPrograms: PROGRAM_CATALOG_SPECS.length,
      activeRulesetId: rulesetId,
      model: activeRuleset?.model ?? model,
    };
  });
}
