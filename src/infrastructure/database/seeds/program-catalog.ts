import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import { query } from '../query';
import { importLibrary } from './import-library';
import { seedContent, seedLookups } from './seed-runner';

function stableUuid(value: string) {
  const hex = createHash('sha256').update(value).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

type ProgramSpec = {
  slug: string;
  title: string;
  primaryGoal:
    'FAT_LOSS' | 'STRENGTH_HYPERTROPHY' | 'GET_FIT_TONED' | 'IMPROVE_ENDURANCE';
  supportedGoals: string[];
  idealLevel: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  supportedLevels: string[];
  trainingDaysPerWeek: 2 | 3 | 4 | 5 | 6;
  description: string;
  intendedAudience: string;
  hintText: string;
  suitabilityNotes: string[];
  monthTitles: string[];
  workoutFocuses: Array<{
    title: string;
    description: string;
    exerciseSlugs: string[];
    setCount: number;
    repsMin: number;
    repsMax: number;
    restSeconds: number;
  }>;
  mealSlugs: {
    breakfast: string;
    lunch: string;
    dinner: string;
  };
};

export const PROGRAM_CATALOG_SPECS: ProgramSpec[] = [
  {
    slug: 'fat-loss-foundation-3d',
    title: 'Fat Loss Foundation — Joint-Friendly 3-Day Metabolic Plan',
    primaryGoal: 'FAT_LOSS',
    supportedGoals: ['FAT_LOSS', 'GET_FIT_TONED'],
    idealLevel: 'BEGINNER',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE'],
    trainingDaysPerWeek: 3,
    description:
      'A structured 3-day full-body gym fat loss program emphasizing joint-friendly machine, cable, and free-weight movements, steady calorie expenditure, and controlled progressions.',
    intendedAudience:
      'Beginners and returning gym trainees seeking sustainable fat loss with joint-friendly gym exercises across 3 weekly training days',
    hintText:
      'Ideal for gym trainees starting a fat-loss journey or with higher initial weight who prefer joint-friendly gym compound movements 3 days per week.',
    suitabilityNotes: [
      'Joint-friendly gym squat, hinge, bridge, and upper-body patterns',
      'Balanced recovery with 4 rest days per week',
      'Suitable for higher BMI or gradual gym conditioning progression',
    ],
    monthTitles: [
      'Month 1: Movement & Metabolic Base',
      'Month 2: Progressive Density',
    ],
    workoutFocuses: [
      {
        title: 'Full-Body Metabolic A',
        description:
          'Controlled gym leg press, machine chest press, seated cable row, and core stability.',
        exerciseSlugs: [
          'leg-press',
          'machine-chest-press',
          'seated-cable-row',
          'glute-bridge',
          'dead-bug',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Full-Body Metabolic B',
        description:
          'Goblet squat, posterior chain, machine shoulder press, and calves.',
        exerciseSlugs: [
          'goblet-squat',
          'dumbbell-romanian-deadlift',
          'machine-shoulder-press',
          'bird-dog',
          'standing-calf-raise',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 12,
        restSeconds: 45,
      },
      {
        title: 'Full-Body Metabolic C',
        description:
          'Unilateral leg work, incline dumbbell press, lat pulldown, and core bracing.',
        exerciseSlugs: [
          'reverse-lunge',
          'incline-dumbbell-press',
          'lat-pulldown',
          'seated-leg-curl',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 45,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'chicken-rice-broccoli',
      dinner: 'tuna-lentil-spinach-bowl',
    },
  },
  {
    slug: 'fat-loss-athletic-circuit-3d',
    title: 'Athletic Fat Loss & Lean Muscle Preservation (3-Day)',
    primaryGoal: 'FAT_LOSS',
    supportedGoals: ['FAT_LOSS', 'STRENGTH_HYPERTROPHY'],
    idealLevel: 'INTERMEDIATE',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 3,
    description:
      'Higher-intensity 3-day gym resistance training program designed to preserve lean muscle tissue while reducing body fat through heavy compound dumbbell, bench, and cable lifts.',
    intendedAudience:
      'Intermediate and experienced gym trainees or moderate-BMI athletes looking to cut fat while maintaining strength on a 3-day gym schedule',
    hintText:
      'Prefer this over Fat Loss Foundation when the gym trainee has intermediate/advanced experience or wants heavier resistance work to retain muscle while cutting.',
    suitabilityNotes: [
      'Higher mechanical tension to preserve lean mass during fat loss',
      'Combines gym dumbbell compound lifts with cable pulling',
      'Best for gym trainees comfortable with weighted squats, lunges, and progressive overload',
    ],
    monthTitles: [
      'Month 1: Strength-Preserving Cut',
      'Month 2: High-Density Conditioning',
    ],
    workoutFocuses: [
      {
        title: 'Athletic Strength Circuit A',
        description:
          'Barbell back squats, bench press, lat pulldowns, and cable crunches.',
        exerciseSlugs: [
          'barbell-back-squat',
          'barbell-bench-press',
          'lat-pulldown',
          'dumbbell-romanian-deadlift',
          'cable-crunch',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 60,
      },
      {
        title: 'Athletic Strength Circuit B',
        description: 'Unilateral lower body, overhead pressing, and rows.',
        exerciseSlugs: [
          'reverse-lunge',
          'dumbbell-overhead-press',
          'seated-cable-row',
          'barbell-biceps-curl',
          'side-plank',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 60,
      },
      {
        title: 'Athletic Strength Circuit C',
        description: 'Posterior chain focus with incline pressing and cables.',
        exerciseSlugs: [
          'barbell-hip-thrust',
          'incline-dumbbell-press',
          'lat-pulldown',
          'cable-triceps-pushdown',
          'dead-bug',
        ],
        setCount: 4,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 50,
      },
    ],
    mealSlugs: {
      breakfast: 'egg-sweet-potato-spinach',
      lunch: 'chicken-rice-broccoli',
      dinner: 'salmon-quinoa-carrots',
    },
  },
  {
    slug: 'lean-start-fat-loss-2d',
    title: '2-Day Essential Fat Loss Starter',
    primaryGoal: 'FAT_LOSS',
    supportedGoals: ['FAT_LOSS', 'GET_FIT_TONED'],
    idealLevel: 'BEGINNER',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 2,
    description:
      'Time-efficient 2-day full-body gym fat loss program covering all major movement patterns twice weekly with free weights and cables, paired with a consistent 7-day nutrition plan.',
    intendedAudience:
      'Busy gym trainees with 2 available training days per week focused on steady weight reduction',
    hintText:
      'Primary choice for any gym trainee selecting FAT_LOSS with 2 training days per week.',
    suitabilityNotes: [
      'Complete full-body gym coverage in just two weekly sessions',
      'Accessible progressions for all experience levels',
    ],
    monthTitles: ['Month 1: Two-Day Full-Body Foundation'],
    workoutFocuses: [
      {
        title: 'Full-Body Session 1',
        description:
          'Leg press, machine chest press, seated cable row, and core stability.',
        exerciseSlugs: [
          'leg-press',
          'machine-chest-press',
          'seated-cable-row',
          'glute-bridge',
          'dead-bug',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 50,
      },
      {
        title: 'Full-Body Session 2',
        description: 'Hinge, lunge, shoulder press, lat pulldown, and plank.',
        exerciseSlugs: [
          'dumbbell-romanian-deadlift',
          'reverse-lunge',
          'machine-shoulder-press',
          'lat-pulldown',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 50,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'tuna-lentil-spinach-bowl',
      dinner: 'chicken-rice-broccoli',
    },
  },
  {
    slug: 'fat-loss-intensive-4d',
    title: '4-Day Metabolic Fat Loss & Upper/Lower Split',
    primaryGoal: 'FAT_LOSS',
    supportedGoals: ['FAT_LOSS', 'GET_FIT_TONED'],
    idealLevel: 'INTERMEDIATE',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 4,
    description:
      'Four-day upper/lower gym metabolic split maximizing weekly work output and recovery while supporting consistent fat loss with structured gym strength sessions.',
    intendedAudience:
      'Gym trainees training 4 days per week with a primary goal of losing weight while staying strong and athletic',
    hintText:
      'Recommended for 4-day fat loss gym candidates across beginner to advanced levels.',
    suitabilityNotes: [
      'Alternates upper-body and lower-body gym sessions to limit localized fatigue',
      'Short rest intervals keep calorie expenditure high',
    ],
    monthTitles: ['Month 1: Upper/Lower Metabolic Split'],
    workoutFocuses: [
      {
        title: 'Lower Body & Core A',
        description: 'Squat, hinge, leg curl, calves, and trunk control.',
        exerciseSlugs: [
          'goblet-squat',
          'dumbbell-romanian-deadlift',
          'seated-leg-curl',
          'standing-calf-raise',
          'dead-bug',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Upper Body Metabolic A',
        description: 'Horizontal push/pull and shoulder/arm work.',
        exerciseSlugs: [
          'machine-chest-press',
          'seated-cable-row',
          'dumbbell-overhead-press',
          'dumbbell-biceps-curl',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Lower Body & Core B',
        description: 'Leg press, lunges, leg extension, calves, and obliques.',
        exerciseSlugs: [
          'leg-press',
          'reverse-lunge',
          'leg-extension',
          'standing-calf-raise',
          'side-plank',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Upper Body Metabolic B',
        description:
          'Incline dumbbell press, cable lat pulldown, cable triceps, and face pulls.',
        exerciseSlugs: [
          'incline-dumbbell-press',
          'lat-pulldown',
          'cable-triceps-pushdown',
          'cable-face-pull',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 45,
      },
    ],
    mealSlugs: {
      breakfast: 'egg-sweet-potato-spinach',
      lunch: 'chicken-rice-broccoli',
      dinner: 'tuna-lentil-spinach-bowl',
    },
  },
  {
    slug: 'fat-loss-conditioning-5d',
    title: '5-Day High-Frequency Fat Loss & Core Conditioning',
    primaryGoal: 'FAT_LOSS',
    supportedGoals: ['FAT_LOSS', 'IMPROVE_ENDURANCE'],
    idealLevel: 'INTERMEDIATE',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 5,
    description:
      'Five-day high-frequency gym conditioning and resistance program with managed daily volume for consistent daily energy expenditure.',
    intendedAudience:
      'Active gym trainees who prefer 5 shorter, focused gym workouts per week for weight loss',
    hintText:
      'Best fit for gym trainees selecting 5 training days per week with a FAT_LOSS goal.',
    suitabilityNotes: [
      'Distributes gym volume across 5 days to prevent overtraining',
      'Includes dedicated core and mobility-friendly movement days',
    ],
    monthTitles: ['Month 1: Five-Day Metabolic Frequency'],
    workoutFocuses: [
      {
        title: 'Day 1: Lower Body Focus',
        description: 'Leg press, lunges, leg extension, and calves.',
        exerciseSlugs: [
          'leg-press',
          'reverse-lunge',
          'leg-extension',
          'standing-calf-raise',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 45,
      },
      {
        title: 'Day 2: Upper Push Focus',
        description:
          'Incline press, cable fly, lateral raise, and cable triceps.',
        exerciseSlugs: [
          'incline-dumbbell-press',
          'cable-chest-fly',
          'dumbbell-lateral-raise',
          'cable-triceps-pushdown',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 45,
      },
      {
        title: 'Day 3: Posterior Chain & Core',
        description: 'Hamstrings, glutes, leg curl, and cable core work.',
        exerciseSlugs: [
          'dumbbell-romanian-deadlift',
          'barbell-hip-thrust',
          'seated-leg-curl',
          'cable-crunch',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Day 4: Upper Pull & Arms',
        description: 'Back, rear shoulders, biceps, and cable rows.',
        exerciseSlugs: [
          'lat-pulldown',
          'seated-cable-row',
          'cable-face-pull',
          'dumbbell-biceps-curl',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 45,
      },
      {
        title: 'Day 5: Total Body Metabolic Finisher',
        description: 'Full-body gym conditioning circuit.',
        exerciseSlugs: [
          'goblet-squat',
          'machine-chest-press',
          'one-arm-dumbbell-row',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 40,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'chicken-rice-broccoli',
      dinner: 'salmon-quinoa-carrots',
    },
  },
  {
    slug: 'muscle-foundation-full-body-3d',
    title: '3-Day Full-Body Strength & Muscle Foundation',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: ['STRENGTH_HYPERTROPHY', 'GET_FIT_TONED'],
    idealLevel: 'BEGINNER',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE'],
    trainingDaysPerWeek: 3,
    description:
      'Foundational 3-day full-body gym hypertrophy and strength program training every major muscle group three times per week with compound free-weight and cable lifts plus protein-rich meals.',
    intendedAudience:
      'Beginner and early-intermediate gym lifters looking to build muscle and foundational strength 3 days a week',
    hintText:
      'Select this for beginner or early-intermediate users with a STRENGTH_HYPERTROPHY goal and 3 training days per week.',
    suitabilityNotes: [
      'High movement frequency (3x/week per muscle group) ideal for neurological and hypertrophy adaptation',
      'Controlled volume per session with clear progressive overload targets',
    ],
    monthTitles: [
      'Month 1: Compound Strength Base',
      'Month 2: Hypertrophy Volume',
    ],
    workoutFocuses: [
      {
        title: 'Full-Body Strength A',
        description:
          'Leg press, barbell bench press, seated cable row, and biceps.',
        exerciseSlugs: [
          'leg-press',
          'barbell-bench-press',
          'seated-cable-row',
          'dumbbell-biceps-curl',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Full-Body Strength B',
        description:
          'Romanian deadlift, machine shoulder press, lat pulldown, and cable triceps.',
        exerciseSlugs: [
          'dumbbell-romanian-deadlift',
          'machine-shoulder-press',
          'lat-pulldown',
          'cable-triceps-pushdown',
          'dead-bug',
        ],
        setCount: 3,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Full-Body Strength C',
        description:
          'Goblet squat, incline dumbbell press, one-arm row, leg curl, and calves.',
        exerciseSlugs: [
          'goblet-squat',
          'incline-dumbbell-press',
          'one-arm-dumbbell-row',
          'seated-leg-curl',
          'standing-calf-raise',
        ],
        setCount: 3,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
    ],
    mealSlugs: {
      breakfast: 'egg-sweet-potato-spinach',
      lunch: 'chicken-rice-broccoli',
      dinner: 'salmon-quinoa-carrots',
    },
  },
  {
    slug: 'muscle-density-volume-3d',
    title: '3-Day High-Volume Hypertrophy & Muscular Density',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: ['STRENGTH_HYPERTROPHY'],
    idealLevel: 'ADVANCED',
    supportedLevels: ['INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 3,
    description:
      'High-volume 3-day gym hypertrophy specialization program for experienced lifters seeking maximum muscular hypertrophy within a 3-day weekly gym schedule.',
    intendedAudience:
      'Intermediate and advanced gym lifters training 3 days per week who need higher set volume for muscle growth',
    hintText:
      'Choose this over the beginner 3-day muscle foundation when the gym lifter is ADVANCED (or INTERMEDIATE with significant muscle-gain ambition).',
    suitabilityNotes: [
      '4-set prescriptions on primary gym compound and isolation lifts',
      'Tailored for experienced gym trainees comfortable with weighted hinges, presses, and cable machines',
    ],
    monthTitles: [
      'Month 1: Volume Accumulation',
      'Month 2: Hypertrophy Intensification',
    ],
    workoutFocuses: [
      {
        title: 'Hypertrophy Volume A — Chest, Back & Quads',
        description:
          'Barbell squats, barbell bench, barbell rows, and cable flyes.',
        exerciseSlugs: [
          'barbell-back-squat',
          'barbell-bench-press',
          'barbell-bent-over-row',
          'cable-chest-fly',
          'lat-pulldown',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 90,
      },
      {
        title: 'Hypertrophy Volume B — Posterior Chain, Shoulders & Arms',
        description: 'Hamstrings, delts, biceps, and triceps.',
        exerciseSlugs: [
          'dumbbell-romanian-deadlift',
          'dumbbell-overhead-press',
          'dumbbell-lateral-raise',
          'barbell-biceps-curl',
          'cable-triceps-pushdown',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Hypertrophy Volume C — Full-Body Density',
        description:
          'Leg press, incline dumbbell press, seated cable row, and core.',
        exerciseSlugs: [
          'leg-press',
          'incline-dumbbell-press',
          'seated-cable-row',
          'seated-leg-curl',
          'cable-crunch',
        ],
        setCount: 4,
        repsMin: 10,
        repsMax: 12,
        restSeconds: 75,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'salmon-quinoa-carrots',
      dinner: 'chicken-rice-broccoli',
    },
  },
  {
    slug: 'muscle-hypertrophy-upper-lower-4d',
    title: '4-Day Upper / Lower Strength & Hypertrophy Split',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: ['STRENGTH_HYPERTROPHY'],
    idealLevel: 'INTERMEDIATE',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 4,
    description:
      'Classic 4-day Upper/Lower gym hypertrophy program balancing mechanical tension and metabolic volume across two upper-body and two lower-body gym sessions per week.',
    intendedAudience:
      'Gym lifters committing to 4 training days per week focused on building muscle mass and strength',
    hintText:
      'Gold-standard gym choice for STRENGTH_HYPERTROPHY with 4 training days per week.',
    suitabilityNotes: [
      'Each muscle group trained twice every 7 days with optimal 48–72h recovery',
      'Dedicated upper and lower gym sessions allow focused accessory work',
    ],
    monthTitles: ['Month 1: Hypertrophy Base', 'Month 2: Progressive Overload'],
    workoutFocuses: [
      {
        title: 'Upper Body Hypertrophy A',
        description:
          'Barbell bench, lat pulldown, overhead press, seated cable row, and biceps.',
        exerciseSlugs: [
          'barbell-bench-press',
          'lat-pulldown',
          'dumbbell-overhead-press',
          'seated-cable-row',
          'barbell-biceps-curl',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Lower Body Hypertrophy A',
        description:
          'Barbell squat, leg curl, leg extension, calves, and core.',
        exerciseSlugs: [
          'barbell-back-squat',
          'seated-leg-curl',
          'leg-extension',
          'standing-calf-raise',
          'cable-crunch',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Upper Body Hypertrophy B',
        description:
          'Incline dumbbell press, assisted pull-ups, lateral raises, triceps, and face pulls.',
        exerciseSlugs: [
          'incline-dumbbell-press',
          'assisted-pull-up',
          'dumbbell-lateral-raise',
          'cable-triceps-pushdown',
          'cable-face-pull',
        ],
        setCount: 4,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 60,
      },
      {
        title: 'Lower Body Hypertrophy B',
        description:
          'Leg press, Romanian deadlift, hip thrust, calves, and side plank.',
        exerciseSlugs: [
          'leg-press',
          'dumbbell-romanian-deadlift',
          'barbell-hip-thrust',
          'standing-calf-raise',
          'side-plank',
        ],
        setCount: 4,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 60,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'chicken-rice-broccoli',
      dinner: 'salmon-quinoa-carrots',
    },
  },
  {
    slug: 'muscle-power-push-pull-legs-5d',
    title: '5-Day Push / Pull / Legs / Upper / Lower Hypertrophy',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: ['STRENGTH_HYPERTROPHY'],
    idealLevel: 'ADVANCED',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 5,
    description:
      'High-volume 5-day hybrid gym Push/Pull/Legs + Upper/Lower split designed for dedicated muscle growth and progressive gym strength.',
    intendedAudience:
      'Dedicated gym lifters with 5 training days per week aiming for maximum hypertrophy',
    hintText:
      'Primary gym program for users selecting STRENGTH_HYPERTROPHY with 5 training days per week.',
    suitabilityNotes: [
      'Combines PPL specialization with twice-weekly gym frequency',
      'Paired with high-protein daily meals',
    ],
    monthTitles: ['Month 1: Five-Day Hypertrophy Hybrid'],
    workoutFocuses: [
      {
        title: 'Push — Chest, Shoulders & Triceps',
        description:
          'Barbell bench, incline dumbbell press, lateral raise, and cable triceps.',
        exerciseSlugs: [
          'barbell-bench-press',
          'incline-dumbbell-press',
          'dumbbell-lateral-raise',
          'cable-triceps-pushdown',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Pull — Back, Rear Delts & Biceps',
        description:
          'Barbell row, lat pulldown, cable face pull, and barbell curls.',
        exerciseSlugs: [
          'barbell-bent-over-row',
          'lat-pulldown',
          'cable-face-pull',
          'barbell-biceps-curl',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Legs — Quads, Hamstrings, Glutes & Calves',
        description: 'Complete lower-body gym development.',
        exerciseSlugs: [
          'barbell-back-squat',
          'leg-press',
          'seated-leg-curl',
          'standing-calf-raise',
        ],
        setCount: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 75,
      },
      {
        title: 'Upper Body Hypertrophy',
        description:
          'Machine chest press, seated cable row, machine shoulder press, and arms.',
        exerciseSlugs: [
          'machine-chest-press',
          'seated-cable-row',
          'machine-shoulder-press',
          'dumbbell-biceps-curl',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 60,
      },
      {
        title: 'Lower Body & Core Stability',
        description:
          'Hip thrust, leg extension, Romanian deadlift, and cable crunch.',
        exerciseSlugs: [
          'barbell-hip-thrust',
          'leg-extension',
          'dumbbell-romanian-deadlift',
          'cable-crunch',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 60,
      },
    ],
    mealSlugs: {
      breakfast: 'egg-sweet-potato-spinach',
      lunch: 'salmon-quinoa-carrots',
      dinner: 'chicken-rice-broccoli',
    },
  },
  {
    slug: 'fit-toned-sculpt-3d',
    title: '3-Day Total Body Sculpt, Core & Toning',
    primaryGoal: 'GET_FIT_TONED',
    supportedGoals: ['GET_FIT_TONED', 'FAT_LOSS'],
    idealLevel: 'BEGINNER',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 3,
    description:
      'Balanced 3-day full-body gym toning, posture, and core definition program combining moderate gym resistance training with core stability.',
    intendedAudience:
      'Gym trainees of all fitness levels seeking improved muscle tone, core stability, and balanced daily energy on a 3-day gym schedule',
    hintText:
      'Primary match for GET_FIT_TONED gym trainees training 3 days per week.',
    suitabilityNotes: [
      'Emphasizes glutes, core posture, and balanced upper/lower muscle tone in the gym',
      'Moderate rep ranges (12–15) with controlled tempo',
    ],
    monthTitles: ['Month 1: Total Body Tone & Core Alignment'],
    workoutFocuses: [
      {
        title: 'Sculpt & Core A',
        description:
          'Leg press, machine chest press, hip thrust, and core control.',
        exerciseSlugs: [
          'leg-press',
          'machine-chest-press',
          'barbell-hip-thrust',
          'dead-bug',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Sculpt & Core B',
        description:
          'Unilateral legs, lat pulldown, lateral raises, and lateral core.',
        exerciseSlugs: [
          'reverse-lunge',
          'lat-pulldown',
          'dumbbell-lateral-raise',
          'side-plank',
          'bird-dog',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Sculpt & Core C',
        description: 'Posterior chain, arms, and calves.',
        exerciseSlugs: [
          'dumbbell-romanian-deadlift',
          'one-arm-dumbbell-row',
          'dumbbell-biceps-curl',
          'dumbbell-overhead-triceps-extension',
          'standing-calf-raise',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'salmon-quinoa-carrots',
      dinner: 'tofu-black-bean-rice-bowl',
    },
  },
  {
    slug: 'fit-toned-athletic-4d',
    title: '4-Day Functional Toning & Athletic Definition',
    primaryGoal: 'GET_FIT_TONED',
    supportedGoals: ['GET_FIT_TONED', 'IMPROVE_ENDURANCE'],
    idealLevel: 'INTERMEDIATE',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 4,
    description:
      'Four-day gym functional fitness and toning program pairing upper/lower gym sculpting with core endurance.',
    intendedAudience:
      'Gym trainees training 4 days per week for body recomposition, toning, and athletic definition',
    hintText:
      'Primary match for GET_FIT_TONED gym trainees training 4 days per week.',
    suitabilityNotes: [
      '4-day gym structure balances muscular definition and active recovery',
    ],
    monthTitles: ['Month 1: Four-Day Functional Sculpt'],
    workoutFocuses: [
      {
        title: 'Lower Body Sculpt & Glutes',
        description: 'Leg press, lunges, hip thrust, and calves.',
        exerciseSlugs: [
          'leg-press',
          'reverse-lunge',
          'barbell-hip-thrust',
          'standing-calf-raise',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Upper Body Posture & Tone',
        description:
          'Machine press, seated cable row, lateral raises, and plank.',
        exerciseSlugs: [
          'machine-chest-press',
          'seated-cable-row',
          'dumbbell-lateral-raise',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Posterior Chain & Core Definition',
        description:
          'Hamstrings, leg curl, lower back stability, and obliques.',
        exerciseSlugs: [
          'dumbbell-romanian-deadlift',
          'seated-leg-curl',
          'bird-dog',
          'side-plank',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
      {
        title: 'Arms, Back & Total Core',
        description: 'Lat pulldown, curls, cable triceps, and cable crunch.',
        exerciseSlugs: [
          'lat-pulldown',
          'dumbbell-biceps-curl',
          'cable-triceps-pushdown',
          'cable-crunch',
        ],
        setCount: 3,
        repsMin: 12,
        repsMax: 15,
        restSeconds: 45,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'chicken-rice-broccoli',
      dinner: 'tuna-lentil-spinach-bowl',
    },
  },
  {
    slug: 'endurance-stamina-builder-3d',
    title: '3-Day Muscular Endurance & Work Capacity Builder',
    primaryGoal: 'IMPROVE_ENDURANCE',
    supportedGoals: ['IMPROVE_ENDURANCE', 'GET_FIT_TONED'],
    idealLevel: 'BEGINNER',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 3,
    description:
      'Three-day high-repetition gym muscular endurance and stamina program with short rest periods to elevate cardiovascular and muscular work capacity.',
    intendedAudience:
      'Gym athletes of any level training 3 days per week to boost stamina, work capacity, and muscular endurance',
    hintText:
      'Primary match for IMPROVE_ENDURANCE gym athletes training 3 days per week.',
    suitabilityNotes: [
      'Higher repetition ranges (15–20) with 30-second rest intervals',
      'Builds local muscular stamina and trunk fatigue resistance in the gym',
    ],
    monthTitles: ['Month 1: Stamina & Work Capacity Foundation'],
    workoutFocuses: [
      {
        title: 'Endurance Circuit A',
        description:
          'High-rep leg press, machine chest press, lat pulldowns, and core.',
        exerciseSlugs: [
          'leg-press',
          'machine-chest-press',
          'lat-pulldown',
          'glute-bridge',
          'front-plank',
        ],
        setCount: 3,
        repsMin: 15,
        repsMax: 20,
        restSeconds: 30,
      },
      {
        title: 'Endurance Circuit B',
        description:
          'Lunges, hinge, machine shoulder press, and quadruped stability.',
        exerciseSlugs: [
          'reverse-lunge',
          'dumbbell-romanian-deadlift',
          'machine-shoulder-press',
          'bird-dog',
          'standing-calf-raise',
        ],
        setCount: 3,
        repsMin: 15,
        repsMax: 20,
        restSeconds: 30,
      },
      {
        title: 'Endurance Circuit C',
        description:
          'Goblet squats, push-ups, seated cable rows, and core stamina.',
        exerciseSlugs: [
          'goblet-squat',
          'push-up',
          'seated-cable-row',
          'dead-bug',
          'side-plank',
        ],
        setCount: 3,
        repsMin: 15,
        repsMax: 20,
        restSeconds: 30,
      },
    ],
    mealSlugs: {
      breakfast: 'oats-yogurt-banana',
      lunch: 'chicken-rice-broccoli',
      dinner: 'salmon-quinoa-carrots',
    },
  },
  {
    slug: 'athletic-performance-6d',
    title: '6-Day High-Frequency Hypertrophy & Conditioning Split',
    primaryGoal: 'STRENGTH_HYPERTROPHY',
    supportedGoals: ['STRENGTH_HYPERTROPHY', 'IMPROVE_ENDURANCE'],
    idealLevel: 'ADVANCED',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'],
    trainingDaysPerWeek: 6,
    description:
      'Six-day Push/Pull/Legs twice-weekly gym training schedule with structured nutrition for high-frequency gym athletes.',
    intendedAudience:
      'Committed gym athletes training 6 days per week for muscle development and conditioning',
    hintText:
      'Primary match for gym athletes selecting 6 training days per week with STRENGTH_HYPERTROPHY.',
    suitabilityNotes: [
      'Six weekly gym training sessions organized in a rotating Push/Pull/Legs split',
    ],
    monthTitles: ['Month 1: Six-Day PPL Rotation'],
    workoutFocuses: [
      {
        title: 'Push A',
        description:
          'Barbell bench, overhead press, cable fly, and cable triceps.',
        exerciseSlugs: [
          'barbell-bench-press',
          'dumbbell-overhead-press',
          'cable-chest-fly',
          'cable-triceps-pushdown',
        ],
        setCount: 3,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 60,
      },
      {
        title: 'Pull A',
        description: 'Lat pulldown, barbell row, face pull, and barbell curls.',
        exerciseSlugs: [
          'lat-pulldown',
          'barbell-bent-over-row',
          'cable-face-pull',
          'barbell-biceps-curl',
        ],
        setCount: 3,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 60,
      },
      {
        title: 'Legs A',
        description: 'Barbell squat, leg extension, hip thrust, and calves.',
        exerciseSlugs: [
          'barbell-back-squat',
          'leg-extension',
          'barbell-hip-thrust',
          'standing-calf-raise',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 60,
      },
      {
        title: 'Push B',
        description:
          'Incline dumbbell press, machine shoulder press, lateral raise, and cable crunch.',
        exerciseSlugs: [
          'incline-dumbbell-press',
          'machine-shoulder-press',
          'dumbbell-lateral-raise',
          'cable-crunch',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 60,
      },
      {
        title: 'Pull B',
        description:
          'Assisted pull-up, seated cable row, dumbbell curls, and posterior stability.',
        exerciseSlugs: [
          'assisted-pull-up',
          'seated-cable-row',
          'dumbbell-biceps-curl',
          'bird-dog',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 14,
        restSeconds: 60,
      },
      {
        title: 'Legs B & Core',
        description:
          'Leg press, Romanian deadlift, seated leg curl, and side plank.',
        exerciseSlugs: [
          'leg-press',
          'dumbbell-romanian-deadlift',
          'seated-leg-curl',
          'side-plank',
        ],
        setCount: 3,
        repsMin: 10,
        repsMax: 15,
        restSeconds: 60,
      },
    ],
    mealSlugs: {
      breakfast: 'egg-sweet-potato-spinach',
      lunch: 'chicken-rice-broccoli',
      dinner: 'salmon-quinoa-carrots',
    },
  },
];

export async function seedPublishedProgramsAndRuleset(
  db: DataSource,
  model = process.env.AI_MODEL || 'google/gemini-3.5-flash-lite',
) {
  const [counts] = await query(
    db,
    `SELECT (SELECT count(*)::int FROM exercise_revisions er JOIN exercises e ON e.id=er.exercise_id WHERE er.deleted_at IS NULL AND e.deleted_at IS NULL) AS ex_revs,
            (SELECT count(*)::int FROM food_versions fv JOIN foods f ON f.id=fv.food_id WHERE fv.deleted_at IS NULL AND f.deleted_at IS NULL) AS food_revs,
            (SELECT count(*)::int FROM meal_items mi JOIN meal_versions mv ON mv.id=mi.meal_version_id WHERE mv.deleted_at IS NULL) AS meal_items,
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

    // Mark ONLY seeded v1 catalog entries as VERIFIED/PUBLISHED so admin drafts are never force-published.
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

    const exerciseRows = await query(
      m,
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

    const mealRows = await query(
      m,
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

    const [approver] = await query(
      m,
      `SELECT user_id FROM user_roles WHERE role_code='ADMIN' LIMIT 1`,
    );
    const [hintsBackfilled] = await query(
      m,
      `SELECT 1 AS done FROM content_seed_imports WHERE dataset_id='motion-program-hints-backfill' AND version=1`,
    );
    const isProd = process.env.NODE_ENV === 'production';

    let insertedPrograms = 0;
    for (const spec of PROGRAM_CATALOG_SPECS) {
      const [existing] = await query(
        m,
        'SELECT id, archived, deleted_at FROM programs WHERE slug=$1',
        [spec.slug],
      );
      if (existing) {
        if (
          approver &&
          !hintsBackfilled &&
          !existing.archived &&
          !existing.deleted_at
        ) {
          const [v1] = await query(
            m,
            `SELECT pv.id, pv.approved_hint_version_id,
                    (SELECT count(*)::int FROM program_hint_versions h WHERE h.program_version_id = pv.id) AS hint_count
             FROM program_versions pv
             WHERE pv.program_id=$1 AND pv.version=1 AND pv.deleted_at IS NULL`,
            [existing.id],
          );
          if (
            v1 &&
            !v1.approved_hint_version_id &&
            Number(v1.hint_count) === 0
          ) {
            const hintId = stableUuid(`motion-program-hint:${spec.slug}:v1`);
            await query(m, `SET LOCAL motion.allow_hint_replace = 'on'`);
            await query(
              m,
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
            await query(
              m,
              `UPDATE program_hint_versions SET status='APPROVED', approved_by=$2, approved_at=now() WHERE id=$1`,
              [hintId, approver.user_id],
            );
            await query(
              m,
              `UPDATE program_versions SET approved_hint_version_id=$2 WHERE id=$1`,
              [v1.id, hintId],
            );
          }
        }
        continue;
      }

      const missingExercise = spec.workoutFocuses
        .flatMap((focus) => focus.exerciseSlugs)
        .find((slug) => !exerciseBySlug.has(slug));
      const missingMeal = [
        spec.mealSlugs.breakfast,
        spec.mealSlugs.lunch,
        spec.mealSlugs.dinner,
      ].find((slug) => !mealBySlug.has(slug));
      if (missingExercise || missingMeal) {
        if (isProd) {
          console.warn(
            `[seed-programs] Skipping program "${spec.slug}" because referenced ${missingExercise ? `exercise "${missingExercise}"` : `meal "${missingMeal}"`} is missing, archived, or deleted.`,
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
      const durationDays = spec.monthTitles.length * 28;

      await query(m, 'INSERT INTO programs(id,slug) VALUES($1,$2)', [
        programId,
        spec.slug,
      ]);
      await query(m, 'INSERT INTO nutrition_plans(id,slug) VALUES($1,$2)', [
        nutritionPlanId,
        `${spec.slug}-nutrition-v1`,
      ]);
      await query(
        m,
        `INSERT INTO nutrition_plan_versions(id,nutrition_plan_id,version,duration_days)
         VALUES($1,$2,1,$3)`,
        [nutritionVersionId, nutritionPlanId, durationDays],
      );
      await query(
        m,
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
        await query(
          m,
          `INSERT INTO program_version_supported_goals(program_version_id,primary_goal_code)
           VALUES($1,$2)`,
          [versionId, goal],
        );
      }
      for (const level of spec.supportedLevels) {
        await query(
          m,
          `INSERT INTO program_version_supported_levels(program_version_id,fitness_level_code)
           VALUES($1,$2)`,
          [versionId, level],
        );
      }

      let ordinal = 0;
      const nutritionDayValues: string[] = [];
      const workoutValues: string[] = [];
      const workoutRevValues: string[] = [];
      const workoutExValues: string[] = [];
      const planDayValues: string[] = [];
      const mealSlotValues: string[] = [];
      const params: unknown[] = [];
      const pushParam = (val: unknown) => {
        params.push(val);
        return `$${params.length}`;
      };

      for (
        let monthIndex = 0;
        monthIndex < spec.monthTitles.length;
        monthIndex++
      ) {
        const monthId = stableUuid(
          `motion-program-month:${spec.slug}:${monthIndex + 1}`,
        );
        await query(
          m,
          `INSERT INTO monthly_plans(id,program_version_id,position,title)
           VALUES($1,$2,$3,$4)`,
          [monthId, versionId, monthIndex + 1, spec.monthTitles[monthIndex]],
        );

        for (let weekIndex = 0; weekIndex < 4; weekIndex++) {
          const weekId = stableUuid(
            `motion-program-week:${spec.slug}:${monthIndex + 1}:${weekIndex + 1}`,
          );
          await query(
            m,
            `INSERT INTO plan_weeks(id,monthly_plan_id,position)
             VALUES($1,$2,$3)`,
            [weekId, monthId, weekIndex + 1],
          );

          let trainingSlot = 0;
          for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
            ordinal++;
            const isTraining = dayIndex < spec.trainingDaysPerWeek;
            const nutritionDayId = stableUuid(
              `motion-nutrition-day:${spec.slug}:${ordinal}`,
            );
            nutritionDayValues.push(
              `('${nutritionDayId}','${nutritionVersionId}',${ordinal})`,
            );

            let workoutRevisionId: string | null = null;
            if (isTraining) {
              const focus =
                spec.workoutFocuses[trainingSlot % spec.workoutFocuses.length];
              trainingSlot++;
              const workoutId = stableUuid(
                `motion-workout:${spec.slug}:${ordinal}`,
              );
              workoutRevisionId = stableUuid(
                `motion-workout-rev:${spec.slug}:${ordinal}`,
              );
              workoutValues.push(
                `('${workoutId}','program-${versionId}-${ordinal}')`,
              );
              workoutRevValues.push(
                `('${workoutRevisionId}','${workoutId}',1,${pushParam(focus.title)},${pushParam(focus.description)},'DRAFT')`,
              );
              for (let exPos = 0; exPos < focus.exerciseSlugs.length; exPos++) {
                const exRevId = exerciseBySlug.get(focus.exerciseSlugs[exPos]);
                if (!exRevId) {
                  throw new Error(
                    `Missing published exercise revision for slug ${focus.exerciseSlugs[exPos]}`,
                  );
                }
                const weId = stableUuid(
                  `motion-workout-ex:${spec.slug}:${ordinal}:${exPos}`,
                );
                workoutExValues.push(
                  `('${weId}','${workoutRevisionId}','${exRevId}',${exPos},${focus.setCount},${focus.repsMin},${focus.repsMax},NULL,${focus.restSeconds})`,
                );
              }
            }

            const planDayId = stableUuid(
              `motion-plan-day:${spec.slug}:${ordinal}`,
            );
            planDayValues.push(
              `('${planDayId}','${weekId}',${dayIndex + 1},'${isTraining ? 'TRAINING' : 'REST'}',${workoutRevisionId ? `'${workoutRevisionId}'` : 'NULL'},'${nutritionDayId}')`,
            );

            const slots = [
              ['BREAKFAST', '08:00', spec.mealSlugs.breakfast],
              ['LUNCH', '13:30', spec.mealSlugs.lunch],
              ['DINNER', '19:30', spec.mealSlugs.dinner],
            ] as const;
            for (let slotPos = 0; slotPos < slots.length; slotPos++) {
              const [mealType, localTime, mealSlug] = slots[slotPos];
              const mealVersionId = mealBySlug.get(mealSlug);
              if (!mealVersionId) {
                throw new Error(`Missing published meal for slug ${mealSlug}`);
              }
              const msId = stableUuid(
                `motion-meal-slot:${spec.slug}:${ordinal}:${slotPos}`,
              );
              mealSlotValues.push(
                `('${msId}','${nutritionDayId}',${slotPos},'${mealType}','${localTime}','${mealVersionId}')`,
              );
            }
          }
        }
      }

      await query(
        m,
        `INSERT INTO nutrition_template_days(id,nutrition_plan_version_id,day_position) VALUES ${nutritionDayValues.join(',')}`,
      );
      if (workoutValues.length) {
        await query(
          m,
          `INSERT INTO workouts(id,slug) VALUES ${workoutValues.join(',')}`,
        );
        await query(
          m,
          `INSERT INTO workout_revisions(id,workout_id,version,title,description,status) VALUES ${workoutRevValues.join(',')}`,
          params,
        );
        await query(
          m,
          `INSERT INTO workout_exercises(id,workout_revision_id,exercise_revision_id,position,set_count,reps_min,reps_max,duration_seconds,rest_seconds) VALUES ${workoutExValues.join(',')}`,
        );
      }
      await query(
        m,
        `INSERT INTO plan_days(id,week_id,position,kind,workout_revision_id,nutrition_template_day_id) VALUES ${planDayValues.join(',')}`,
      );
      await query(
        m,
        `INSERT INTO meal_slots(id,template_day_id,position,meal_type,local_time,default_meal_version_id) VALUES ${mealSlotValues.join(',')}`,
      );

      if (approver) {
        const hintId = stableUuid(`motion-program-hint:${spec.slug}:v1`);
        await query(
          m,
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
        await query(
          m,
          `UPDATE program_hint_versions SET status='APPROVED', approved_by=$2, approved_at=now() WHERE id=$1`,
          [hintId, approver.user_id],
        );
        await query(
          m,
          `UPDATE program_versions SET approved_hint_version_id=$2 WHERE id=$1`,
          [versionId, hintId],
        );
      }

      await query(
        m,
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
      await query(
        m,
        `UPDATE nutrition_plan_versions SET status='PUBLISHED', revision=revision+1 WHERE id=$1`,
        [nutritionVersionId],
      );
      await query(
        m,
        `UPDATE program_versions SET status='PUBLISHED', revision=revision+1 WHERE id=$1`,
        [versionId],
      );
      insertedPrograms++;
    }

    if (approver && !hintsBackfilled) {
      await query(
        m,
        `INSERT INTO content_seed_imports(dataset_id, version, digest)
         VALUES('motion-program-hints-backfill', 1, 'v1')
         ON CONFLICT (dataset_id, version) DO NOTHING`,
      );
    }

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
