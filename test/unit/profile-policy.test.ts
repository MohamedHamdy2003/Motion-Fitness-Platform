import { describe, it, expect } from 'vitest';
import { assertAgeEligible } from '../../src/modules/profiles/profile.policy';
import { timezone } from '../../src/modules/profiles/profile.dto';
import { empty, escapeLike } from '../../src/common/http';

describe('approved age policy: strictly older than 18', () => {
  const now = new Date('2026-10-31T10:00:00Z');
  it('rejects under 18 and the 18th birthday, accepts the next calendar day', () => {
    expect(() =>
      assertAgeEligible('2008-11-01', 'Africa/Cairo', now),
    ).toThrow();
    expect(() =>
      assertAgeEligible('2008-10-31', 'Africa/Cairo', now),
    ).toThrow();
    expect(() =>
      assertAgeEligible('2008-10-30', 'Africa/Cairo', now),
    ).not.toThrow();
  });
  it('uses the user timezone at the calendar-day boundary', () => {
    const boundary = new Date('2026-10-31T22:30:00Z');
    expect(() =>
      assertAgeEligible('2008-10-31', 'Africa/Cairo', boundary),
    ).not.toThrow();
    expect(() => assertAgeEligible('2008-10-31', 'UTC', boundary)).toThrow();
  });
  it('handles February 29 without treating February 28 as the anniversary', () => {
    expect(() =>
      assertAgeEligible('2008-02-29', 'UTC', new Date('2026-03-01T12:00:00Z')),
    ).toThrow();
    expect(() =>
      assertAgeEligible('2008-02-29', 'UTC', new Date('2026-03-02T12:00:00Z')),
    ).not.toThrow();
  });
  it('rejects ages above 120 to stay aligned with matching contract', () => {
    expect(() => assertAgeEligible('1900-01-01', 'UTC', now)).toThrow();
    expect(() => assertAgeEligible('1906-11-01', 'UTC', now)).not.toThrow();
  });
});

describe('timezone and shared HTTP helpers', () => {
  it('rejects numeric ISO offsets that PostgreSQL AT TIME ZONE does not accept', () => {
    expect(timezone.safeParse('+02:00').success).toBe(false);
    expect(timezone.safeParse('-05:30').success).toBe(false);
    expect(timezone.safeParse('UTC').success).toBe(true);
    expect(timezone.safeParse('Asia/Kuwait').success).toBe(true);
    expect(timezone.safeParse('Africa/Cairo').success).toBe(true);
  });

  it('accepts omitted/undefined or empty object bodies for empty schema under Express 5', () => {
    expect(empty.safeParse(undefined).success).toBe(true);
    expect(empty.safeParse({}).success).toBe(true);
    expect(empty.safeParse({ extra: true }).success).toBe(false);
  });

  it('escapes SQL LIKE wildcard characters', () => {
    expect(escapeLike('100%_raw\\test')).toBe('100\\%\\_raw\\\\test');
  });
});
