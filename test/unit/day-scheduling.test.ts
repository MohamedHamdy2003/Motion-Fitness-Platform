import { describe, it, expect } from 'vitest';
import { computeDaySchedulingMeta } from '../../src/modules/enrollments/program-enrollment.service';
import { parseOptionalTimezoneHeader } from '../../src/modules/profiles/profile.dto';

describe('computeDaySchedulingMeta', () => {
  const localToday = '2026-12-07';

  it('derives all training day states accurately', () => {
    expect(
      computeDaySchedulingMeta({
        kind: 'TRAINING',
        status: 'SCHEDULED',
        sessionStatus: null,
        date: '2026-12-09',
        localToday,
      }),
    ).toEqual({
      isDue: false,
      isToday: false,
      isPast: false,
      isFuture: true,
      canStartWorkout: false,
      displayStatus: 'UPCOMING',
    });

    expect(
      computeDaySchedulingMeta({
        kind: 'TRAINING',
        status: 'SCHEDULED',
        sessionStatus: null,
        date: '2026-12-07',
        localToday,
      }),
    ).toEqual({
      isDue: true,
      isToday: true,
      isPast: false,
      isFuture: false,
      canStartWorkout: true,
      displayStatus: 'DUE_TODAY',
    });

    expect(
      computeDaySchedulingMeta({
        kind: 'TRAINING',
        status: 'SCHEDULED',
        sessionStatus: 'IN_PROGRESS',
        date: '2026-12-07',
        localToday,
      }),
    ).toEqual({
      isDue: true,
      isToday: true,
      isPast: false,
      isFuture: false,
      canStartWorkout: true,
      displayStatus: 'IN_PROGRESS',
    });

    expect(
      computeDaySchedulingMeta({
        kind: 'TRAINING',
        status: 'SCHEDULED',
        sessionStatus: null,
        date: '2026-12-05',
        localToday,
      }),
    ).toEqual({
      isDue: true,
      isToday: false,
      isPast: true,
      isFuture: false,
      canStartWorkout: true,
      displayStatus: 'MISSED',
    });

    expect(
      computeDaySchedulingMeta({
        kind: 'TRAINING',
        status: 'COMPLETED',
        sessionStatus: 'COMPLETED',
        date: '2026-12-06',
        localToday,
      }),
    ).toEqual({
      isDue: true,
      isToday: false,
      isPast: true,
      isFuture: false,
      canStartWorkout: false,
      displayStatus: 'COMPLETED',
    });

    expect(
      computeDaySchedulingMeta({
        kind: 'TRAINING',
        status: 'EXEMPT',
        sessionStatus: null,
        date: '2026-12-07',
        localToday,
      }),
    ).toEqual({
      isDue: true,
      isToday: true,
      isPast: false,
      isFuture: false,
      canStartWorkout: false,
      displayStatus: 'EXEMPT',
    });
  });

  it('derives all rest day states accurately and never marks them startable', () => {
    expect(
      computeDaySchedulingMeta({
        kind: 'REST',
        status: 'SCHEDULED',
        sessionStatus: null,
        date: '2026-12-08',
        localToday,
      }),
    ).toEqual({
      isDue: false,
      isToday: false,
      isPast: false,
      isFuture: true,
      canStartWorkout: false,
      displayStatus: 'REST_UPCOMING',
    });

    expect(
      computeDaySchedulingMeta({
        kind: 'REST',
        status: 'SCHEDULED',
        sessionStatus: null,
        date: '2026-12-07',
        localToday,
      }),
    ).toEqual({
      isDue: true,
      isToday: true,
      isPast: false,
      isFuture: false,
      canStartWorkout: false,
      displayStatus: 'REST_TODAY',
    });

    expect(
      computeDaySchedulingMeta({
        kind: 'REST',
        status: 'SCHEDULED',
        sessionStatus: null,
        date: '2026-12-04',
        localToday,
      }),
    ).toEqual({
      isDue: true,
      isToday: false,
      isPast: true,
      isFuture: false,
      canStartWorkout: false,
      displayStatus: 'REST_COMPLETED',
    });
  });
});

describe('parseOptionalTimezoneHeader', () => {
  it('returns undefined when omitted or blank', () => {
    expect(parseOptionalTimezoneHeader({})).toBeUndefined();
    expect(
      parseOptionalTimezoneHeader({ 'x-timezone': '   ' }),
    ).toBeUndefined();
  });

  it('parses valid IANA timezones and rejects invalid offsets', () => {
    expect(parseOptionalTimezoneHeader({ 'x-timezone': 'Africa/Cairo' })).toBe(
      'Africa/Cairo',
    );
    expect(
      parseOptionalTimezoneHeader({ 'x-timezone': ['Asia/Kuwait', 'UTC'] }),
    ).toBe('Asia/Kuwait');
    expect(() =>
      parseOptionalTimezoneHeader({ 'x-timezone': '+03:00' }),
    ).toThrow(/Invalid X-Timezone header/);
    expect(() =>
      parseOptionalTimezoneHeader({ 'x-timezone': 'Not/A_Zone' }),
    ).toThrow(/Invalid X-Timezone header/);
  });
});
