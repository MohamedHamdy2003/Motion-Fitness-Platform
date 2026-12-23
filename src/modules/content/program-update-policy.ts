import type { ProgramAggregate } from './program.dto';

/**
 * Maximum grace days past the scheduled program duration before an inactive
 * enrollment stops blocking automatic cleanup of a superseded program version.
 */
export const ENROLLMENT_INACTIVITY_GRACE_DAYS = 30;

/**
 * Safety buffer (in days = 48 hours) after the last active trainee's effective
 * end date before the background job auto-cleans a superseded program version.
 */
export const AUTO_CLEANUP_BUFFER_DAYS = 2;

export type StructuralChangeReason =
  | 'PRIMARY_GOAL'
  | 'SUPPORTED_GOALS'
  | 'IDEAL_LEVEL'
  | 'SUPPORTED_LEVELS'
  | 'TRAINING_DAYS_PER_WEEK'
  | 'MONTH_COUNT'
  | 'DAY_KIND';

export interface ExistingProgramStructureSnapshot {
  primaryGoal: string;
  supportedGoals: string[];
  idealLevel: string;
  supportedLevels: string[];
  trainingDaysPerWeek: number;
  monthCount: number;
  /** Map keyed by `${monthPos}:${weekPos}:${dayPos}` -> 'TRAINING' | 'REST' */
  dayKinds: Map<string, string>;
}

function sameStringSet(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

/**
 * Determines whether updating a published program modifies core structural or
 * matching eligibility properties (requiring a new program version to protect
 * enrolled trainees' schedules) or only content/tuning properties (eligible for
 * direct in-place updates).
 */
export function classifyProgramUpdate(
  existing: ExistingProgramStructureSnapshot,
  incoming: Omit<ProgramAggregate, 'slug'>,
): { isStructural: boolean; reasons: StructuralChangeReason[] } {
  const reasons: StructuralChangeReason[] = [];

  if (existing.primaryGoal !== incoming.primaryGoal) {
    reasons.push('PRIMARY_GOAL');
  }
  if (!sameStringSet(existing.supportedGoals, incoming.supportedGoals)) {
    reasons.push('SUPPORTED_GOALS');
  }
  if (existing.idealLevel !== incoming.idealLevel) {
    reasons.push('IDEAL_LEVEL');
  }
  if (!sameStringSet(existing.supportedLevels, incoming.supportedLevels)) {
    reasons.push('SUPPORTED_LEVELS');
  }
  if (Number(existing.trainingDaysPerWeek) !== incoming.trainingDaysPerWeek) {
    reasons.push('TRAINING_DAYS_PER_WEEK');
  }
  if (existing.monthCount !== incoming.months.length) {
    reasons.push('MONTH_COUNT');
  } else {
    let dayKindChanged = false;
    for (let mi = 0; mi < incoming.months.length && !dayKindChanged; mi += 1) {
      const month = incoming.months[mi];
      for (let wi = 0; wi < month.weeks.length && !dayKindChanged; wi += 1) {
        const week = month.weeks[wi];
        for (let di = 0; di < week.days.length; di += 1) {
          const key = `${mi + 1}:${wi + 1}:${di + 1}`;
          if (existing.dayKinds.get(key) !== week.days[di].kind) {
            dayKindChanged = true;
            break;
          }
        }
      }
    }
    if (dayKindChanged) {
      reasons.push('DAY_KIND');
    }
  }

  return {
    isStructural: reasons.length > 0,
    reasons,
  };
}
