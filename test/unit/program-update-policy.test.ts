import { describe, expect, it } from 'vitest';
import {
  AUTO_CLEANUP_BUFFER_DAYS,
  classifyProgramUpdate,
  ENROLLMENT_INACTIVITY_GRACE_DAYS,
  ExistingProgramStructureSnapshot,
} from '../../src/modules/content/program-update-policy';

const EX_ID = '22222222-2222-4222-8222-222222222222';
const MEAL_ID = '11111111-1111-4111-8111-111111111111';

function buildDay(kind: 'TRAINING' | 'REST') {
  const meals = [
    {
      mealType: 'BREAKFAST' as const,
      localTime: '08:00',
      mealVersionId: MEAL_ID,
    },
  ];
  if (kind === 'REST') return { kind: 'REST' as const, meals };
  return {
    kind: 'TRAINING' as const,
    meals,
    workout: {
      title: 'Push A',
      description: 'Push session',
      exercises: [
        {
          exerciseRevisionId: EX_ID,
          prescription: {
            mode: 'REPS' as const,
            setCount: 3,
            repsMin: 8,
            repsMax: 12,
            restSeconds: 90,
          },
        },
      ],
    },
  };
}

function buildIncoming(
  overrides: Partial<{
    title: string;
    primaryGoal: string;
    supportedGoals: string[];
    idealLevel: string;
    supportedLevels: string[];
    trainingDaysPerWeek: 2 | 3 | 4 | 5 | 6;
    monthCount: number;
    swapDayKind: boolean;
  }> = {},
) {
  const monthCount = overrides.monthCount ?? 1;
  return {
    title: overrides.title ?? 'Velocity Burn',
    primaryGoal: overrides.primaryGoal ?? 'FAT_LOSS',
    supportedGoals: overrides.supportedGoals ?? ['FAT_LOSS', 'GET_FIT_TONED'],
    idealLevel: overrides.idealLevel ?? 'BEGINNER',
    supportedLevels: overrides.supportedLevels ?? ['BEGINNER', 'INTERMEDIATE'],
    trainingDaysPerWeek: overrides.trainingDaysPerWeek ?? (2 as const),
    description: 'Updated description',
    intendedAudience: null,
    months: Array.from({ length: monthCount }, (_, mi) => ({
      title: `Month ${mi + 1}`,
      weeks: Array.from({ length: 4 }, (_, wi) => ({
        days: [
          buildDay(
            overrides.swapDayKind && mi === 0 && wi === 0 ? 'REST' : 'TRAINING',
          ),
          buildDay(
            overrides.swapDayKind && mi === 0 && wi === 0 ? 'TRAINING' : 'REST',
          ),
          buildDay('TRAINING'),
          buildDay('REST'),
          buildDay('REST'),
          buildDay('REST'),
          buildDay('REST'),
        ],
      })),
    })),
  };
}

function buildExisting(monthCount = 1): ExistingProgramStructureSnapshot {
  const dayKinds = new Map<string, string>();
  for (let m = 1; m <= monthCount; m += 1) {
    for (let w = 1; w <= 4; w += 1) {
      dayKinds.set(`${m}:${w}:1`, 'TRAINING');
      dayKinds.set(`${m}:${w}:2`, 'REST');
      dayKinds.set(`${m}:${w}:3`, 'TRAINING');
      dayKinds.set(`${m}:${w}:4`, 'REST');
      dayKinds.set(`${m}:${w}:5`, 'REST');
      dayKinds.set(`${m}:${w}:6`, 'REST');
      dayKinds.set(`${m}:${w}:7`, 'REST');
    }
  }
  return {
    primaryGoal: 'FAT_LOSS',
    supportedGoals: ['FAT_LOSS', 'GET_FIT_TONED'],
    idealLevel: 'BEGINNER',
    supportedLevels: ['BEGINNER', 'INTERMEDIATE'],
    trainingDaysPerWeek: 2,
    monthCount,
    dayKinds,
  };
}

describe('classifyProgramUpdate (hybrid in-place vs new version)', () => {
  it('exposes the 30-day inactivity grace cap and 48h auto-cleanup buffer', () => {
    expect(ENROLLMENT_INACTIVITY_GRACE_DAYS).toBe(30);
    expect(AUTO_CLEANUP_BUFFER_DAYS).toBe(2);
  });

  it('classifies content-only edits (title, description, exercises, meals) as IN-PLACE', () => {
    const incoming = buildIncoming({ title: 'Renamed Program' });
    // Even if supportedGoals order differs, same set is non-structural
    incoming.supportedGoals = ['GET_FIT_TONED', 'FAT_LOSS'];
    const result = classifyProgramUpdate(buildExisting(), incoming);
    expect(result).toEqual({ isStructural: false, reasons: [] });
  });

  it('flags goal, level, training days, month count, and day kind changes as STRUCTURAL', () => {
    expect(
      classifyProgramUpdate(
        buildExisting(),
        buildIncoming({ primaryGoal: 'STRENGTH_HYPERTROPHY' }),
      ),
    ).toMatchObject({ isStructural: true, reasons: ['PRIMARY_GOAL'] });

    expect(
      classifyProgramUpdate(
        buildExisting(),
        buildIncoming({ supportedGoals: ['FAT_LOSS'] }),
      ),
    ).toMatchObject({ isStructural: true, reasons: ['SUPPORTED_GOALS'] });

    expect(
      classifyProgramUpdate(
        buildExisting(),
        buildIncoming({ idealLevel: 'ADVANCED' }),
      ),
    ).toMatchObject({ isStructural: true, reasons: ['IDEAL_LEVEL'] });

    expect(
      classifyProgramUpdate(
        buildExisting(),
        buildIncoming({ supportedLevels: ['BEGINNER'] }),
      ),
    ).toMatchObject({ isStructural: true, reasons: ['SUPPORTED_LEVELS'] });

    expect(
      classifyProgramUpdate(
        buildExisting(),
        buildIncoming({ trainingDaysPerWeek: 3 }),
      ),
    ).toMatchObject({
      isStructural: true,
      reasons: ['TRAINING_DAYS_PER_WEEK'],
    });

    expect(
      classifyProgramUpdate(buildExisting(1), buildIncoming({ monthCount: 2 })),
    ).toMatchObject({ isStructural: true, reasons: ['MONTH_COUNT'] });

    expect(
      classifyProgramUpdate(
        buildExisting(1),
        buildIncoming({ swapDayKind: true }),
      ),
    ).toMatchObject({ isStructural: true, reasons: ['DAY_KIND'] });
  });
});
