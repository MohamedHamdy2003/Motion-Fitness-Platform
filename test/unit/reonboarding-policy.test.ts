import { describe, expect, it } from 'vitest';
import { ApiError } from '../../src/common/http';
import {
  ActiveEnrollmentContext,
  assertReonboardingAllowed,
  computeReonboardingStatus,
  REONBOARDING_CORRECTION_WINDOW_DAYS,
} from '../../src/modules/enrollments/reonboarding.policy';

function makeCtx(
  overrides: Partial<ActiveEnrollmentContext> = {},
): ActiveEnrollmentContext {
  return {
    enrollmentId: '00000000-0000-4000-8000-000000000001',
    recommendationRunId: '00000000-0000-4000-8000-000000000002',
    programVersionId: '00000000-0000-4000-8000-000000000003',
    startsOn: '2026-12-01',
    localToday: '2026-12-01',
    timezone: 'Africa/Cairo',
    programTrainingDaysPerWeek: 3,
    origin: 'INITIAL',
    totalMonthsCount: 3,
    completedMonthsCount: 0,
    isCompleted: false,
    programChangeCount: 0,
    programChangeUsedAt: null,
    ...overrides,
  };
}

describe('reonboarding policy', () => {
  it('allows INITIAL onboarding when no active enrollment exists', () => {
    const status = computeReonboardingStatus(null);
    expect(status).toEqual({
      allowed: true,
      reason: 'INITIAL',
      lockedReason: null,
      programCompleted: false,
      completedMonthsCount: 0,
      totalMonthsCount: 0,
      correctionUsed: false,
      correctionUsedAt: null,
      correctionWindowDays: REONBOARDING_CORRECTION_WINDOW_DAYS,
      correctionWindowEndsOn: null,
      correctionDaysRemaining: null,
    });
    expect(assertReonboardingAllowed(status)).toBe('INITIAL');
  });

  it('allows one-time CORRECTION on Day 1 through Day 7 inclusive', () => {
    const day1 = computeReonboardingStatus(
      makeCtx({ startsOn: '2026-12-01', localToday: '2026-12-01' }),
    );
    expect(day1).toMatchObject({
      allowed: true,
      reason: 'CORRECTION_WINDOW',
      lockedReason: null,
      correctionWindowEndsOn: '2026-12-07',
      correctionDaysRemaining: 7,
    });
    expect(assertReonboardingAllowed(day1)).toBe('CORRECTION');

    const day7 = computeReonboardingStatus(
      makeCtx({ startsOn: '2026-12-01', localToday: '2026-12-07' }),
    );
    expect(day7).toMatchObject({
      allowed: true,
      reason: 'CORRECTION_WINDOW',
      lockedReason: null,
      correctionWindowEndsOn: '2026-12-07',
      correctionDaysRemaining: 1,
    });
    expect(assertReonboardingAllowed(day7)).toBe('CORRECTION');
  });

  it('clamps westward timezone shift before startsOn to full 7-day window', () => {
    const shifted = computeReonboardingStatus(
      makeCtx({ startsOn: '2026-12-02', localToday: '2026-12-01' }),
    );
    expect(shifted.allowed).toBe(true);
    expect(shifted.correctionDaysRemaining).toBe(7);
  });

  it('blocks re-onboarding on Day 8 with REONBOARDING_WINDOW_EXPIRED', () => {
    const day8 = computeReonboardingStatus(
      makeCtx({ startsOn: '2026-12-01', localToday: '2026-12-08' }),
    );
    expect(day8).toMatchObject({
      allowed: false,
      reason: null,
      lockedReason: 'CORRECTION_WINDOW_EXPIRED',
      correctionWindowEndsOn: '2026-12-07',
      correctionDaysRemaining: 0,
    });
    expect(() => assertReonboardingAllowed(day8)).toThrow(ApiError);
    try {
      assertReonboardingAllowed(day8);
    } catch (err) {
      expect((err as ApiError).code).toBe('REONBOARDING_WINDOW_EXPIRED');
      expect((err as ApiError).getStatus()).toBe(409);
    }
  });

  it('blocks re-onboarding once the one-time correction is used even inside Day 1..7', () => {
    const used = computeReonboardingStatus(
      makeCtx({
        startsOn: '2026-12-01',
        localToday: '2026-12-02',
        origin: 'CORRECTION',
        programChangeCount: 1,
        programChangeUsedAt: '2026-12-02T10:00:00.000Z',
      }),
    );
    expect(used).toMatchObject({
      allowed: false,
      reason: null,
      lockedReason: 'CORRECTION_ALREADY_USED',
      correctionUsed: true,
      correctionUsedAt: '2026-12-02T10:00:00.000Z',
      correctionDaysRemaining: 0,
    });
    try {
      assertReonboardingAllowed(used);
      expect.fail('Expected PROGRAM_CHANGE_LIMIT_REACHED');
    } catch (err) {
      expect((err as ApiError).code).toBe('PROGRAM_CHANGE_LIMIT_REACHED');
      expect((err as ApiError).getStatus()).toBe(409);
    }
  });

  it('unlocks POST_COMPLETION re-onboarding when all months are completed even if correction was used and past 7 days', () => {
    const completed = computeReonboardingStatus(
      makeCtx({
        startsOn: '2026-09-01',
        localToday: '2026-12-19',
        origin: 'CORRECTION',
        programChangeCount: 1,
        programChangeUsedAt: '2026-09-03T10:00:00.000Z',
        totalMonthsCount: 3,
        completedMonthsCount: 3,
        isCompleted: true,
      }),
    );
    expect(completed).toMatchObject({
      allowed: true,
      reason: 'PROGRAM_COMPLETED',
      lockedReason: null,
      programCompleted: true,
      completedMonthsCount: 3,
      totalMonthsCount: 3,
      correctionUsed: true,
    });
    expect(assertReonboardingAllowed(completed)).toBe('POST_COMPLETION');
  });
});
