import { describe, it, expect } from 'vitest';
import {
  MatchingResponseValidator,
  MetricsCalculator,
  rulesetInput,
  fingerprint,
} from '../../src/modules/matching/matching.contract';
import { programHintsRewriteOutput } from '../../src/infrastructure/ai/rewriter.service';
import { summarizeEnrollmentStats } from '../../src/modules/content/program.service';
import {
  EMPTY_ENROLLMENT_STATS,
  buildVersionDeletionMetadata,
} from '../../src/modules/content/version-lifecycle.helper';
const v = new MatchingResponseValidator();
describe('matching constraints', () => {
  it('hashes JSONB snapshots without depending on object key order', () => {
    expect(fingerprint({ x: 1, a: { z: 2, b: 3 } })).toBe(
      fingerprint({ a: { b: 3, z: 2 }, x: 1 }),
    );
  });
  it('rejects candidate forgery and inconsistent no-match decisions', () => {
    expect(() =>
      v.validate(
        {
          status: 'MATCH',
          selectedProgramVersionId: '00000000-0000-4000-8000-000000000001',
          reasonCodes: ['GOAL_FIT'],
        },
        [],
      ),
    ).toThrow();
    expect(() =>
      v.validate(
        {
          status: 'NO_MATCH',
          selectedProgramVersionId: null,
          reasonCodes: ['GOAL_FIT'],
        },
        [],
      ),
    ).toThrow();
    expect(
      v.validate(
        {
          status: 'NO_MATCH',
          selectedProgramVersionId: null,
          reasonCodes: ['NO_SUITABLE_PROGRAM'],
        },
        [],
      ).status,
    ).toBe('NO_MATCH');
  });
  it('keeps BMI contextual and accepts no executable eligibility rules', () => {
    expect(
      new MetricsCalculator().calculate({ weightKg: 80, heightCm: 200 } as any),
    ).toEqual({ bmi: 20, version: 'metrics-v1' });
    expect(
      rulesetInput.safeParse({
        instructionVersion: 'v1',
        instructions: 'Compare valid candidates only.',
        model: 'fixture/model',
        sql: 'DROP TABLE users',
      }).success,
    ).toBe(false);
  });
  it('parses both legacy and enriched program-hints rewrite outputs', () => {
    const legacy = programHintsRewriteOutput.parse({
      structuredHints: {
        summary: 'Joint-friendly 3-day gym fat loss template.',
        intendedAudience: 'Beginner gym trainees',
        suitabilityNotes: ['Low-impact lower body'],
        ambiguities: [],
        unsupportedClaims: [],
      },
      modelVersion: 'google/gemini-2.5-flash',
      instructionVersion: 'program-hints-rewrite-v1',
    });
    expect(legacy.conflicts).toEqual([]);
    expect(legacy.improvements).toEqual([]);
    expect(legacy.rewrittenText).toBeUndefined();

    const enriched = programHintsRewriteOutput.parse({
      structuredHints: {
        summary: 'Joint-friendly 3-day gym fat loss template.',
        intendedAudience: 'Beginner gym trainees',
        suitabilityNotes: ['Low-impact lower body'],
        ambiguities: [],
        unsupportedClaims: ['يضمن خسارة 10 كجم'],
      },
      rewrittenText:
        '[Summary]\nJoint-friendly 3-day gym fat loss template.\n\n[Intended Audience]\nBeginner gym trainees\n\n[Suitability Notes]\n1. Low-impact lower body',
      conflicts: [
        {
          originalExcerpt: 'يضمن خسارة 10 كجم',
          reason: 'وعود النتائج المضمونة غير مسموحة.',
          resolution: 'تمت إزالة الوعد المضمون.',
        },
      ],
      improvements: ['إزالة الوعد المضمون وتنظيم النقاط.'],
      modelVersion: 'google/gemini-2.5-flash',
      instructionVersion: 'program-hints-rewrite-v1',
    });
    expect(enriched.conflicts).toHaveLength(1);
    expect(enriched.improvements).toHaveLength(1);
    expect(enriched.rewrittenText).toContain('[Summary]');
  });
  it('aggregates active enrollment countdown stats across program versions', () => {
    expect(summarizeEnrollmentStats([])).toEqual({
      totalEnrollments: 0,
      activeEnrollments: 0,
      latestEnrollmentStartsOn: null,
      latestEnrollmentEndsOn: null,
      earliestDeletableOn: null,
      daysRemaining: null,
    });
    expect(
      summarizeEnrollmentStats([
        {
          totalEnrollments: 3,
          activeEnrollments: 1,
          latestEnrollmentStartsOn: '2026-11-20',
          latestEnrollmentEndsOn: '2026-12-17',
          earliestDeletableOn: '2026-12-18',
          daysRemaining: 11,
        },
        {
          totalEnrollments: 2,
          activeEnrollments: 2,
          latestEnrollmentStartsOn: '2026-12-05',
          latestEnrollmentEndsOn: '2027-01-01',
          earliestDeletableOn: '2027-01-02',
          daysRemaining: 26,
        },
      ]),
    ).toEqual({
      totalEnrollments: 5,
      activeEnrollments: 3,
      latestEnrollmentStartsOn: '2026-12-05',
      latestEnrollmentEndsOn: '2027-01-01',
      earliestDeletableOn: '2027-01-02',
      daysRemaining: 26,
    });
  });
  it('classifies library version deletion eligibility, lock reasons, and HARD/SOFT modes', () => {
    const live = buildVersionDeletionMetadata({
      version: 2,
      isLivePublished: true,
      latestPublishedVersion: 2,
      stats: EMPTY_ENROLLMENT_STATS,
      referencedBy: [],
      referencedByCount: 0,
      hasPhysicalRefs: false,
    });
    expect(live).toMatchObject({
      is_live_published: true,
      is_superseded: false,
      requires_archive: true,
      can_delete: false,
      block_reason: 'REQUIRES_ARCHIVE',
      deletion_mode: 'HARD',
    });

    const activeUser = buildVersionDeletionMetadata({
      version: 1,
      isLivePublished: false,
      latestPublishedVersion: 2,
      stats: {
        totalEnrollments: 2,
        activeEnrollments: 1,
        latestEnrollmentStartsOn: '2026-12-01',
        latestEnrollmentEndsOn: '2026-12-28',
        earliestDeletableOn: '2026-12-29',
        daysRemaining: 21,
      },
      referencedBy: [],
      referencedByCount: 0,
      hasPhysicalRefs: true,
    });
    expect(activeUser).toMatchObject({
      is_superseded: true,
      can_delete: false,
      block_reason: 'ACTIVE_ENROLLMENTS',
      days_remaining: 21,
      earliest_deletable_on: '2026-12-29',
      deletion_mode: 'SOFT',
    });

    const refBlocked = buildVersionDeletionMetadata({
      version: 1,
      isLivePublished: false,
      latestPublishedVersion: 2,
      stats: EMPTY_ENROLLMENT_STATS,
      referencedBy: [
        {
          kind: 'meal',
          id: '00000000-0000-4000-8000-000000000002',
          versionId: '00000000-0000-4000-8000-000000000003',
          version: 1,
          title: 'Oats bowl',
          status: 'PUBLISHED',
          archived: false,
        },
      ],
      referencedByCount: 1,
      hasPhysicalRefs: true,
    });
    expect(refBlocked).toMatchObject({
      is_superseded: true,
      can_delete: false,
      block_reason: 'REFERENCED_BY_CONTENT',
      referenced_by_count: 1,
    });

    const hardDeletable = buildVersionDeletionMetadata({
      version: 1,
      isLivePublished: false,
      latestPublishedVersion: 2,
      stats: EMPTY_ENROLLMENT_STATS,
      referencedBy: [],
      referencedByCount: 0,
      hasPhysicalRefs: false,
    });
    expect(hardDeletable).toMatchObject({
      is_superseded: true,
      can_delete: true,
      block_reason: null,
      deletion_mode: 'HARD',
    });

    const softDeletable = buildVersionDeletionMetadata({
      version: 1,
      isLivePublished: false,
      latestPublishedVersion: 2,
      stats: { ...EMPTY_ENROLLMENT_STATS, totalEnrollments: 1 },
      referencedBy: [],
      referencedByCount: 0,
      hasPhysicalRefs: true,
    });
    expect(softDeletable).toMatchObject({
      can_delete: true,
      block_reason: null,
      deletion_mode: 'SOFT',
    });

    const directNutritionLive = buildVersionDeletionMetadata({
      version: 1,
      isLivePublished: true,
      latestPublishedVersion: 1,
      stats: EMPTY_ENROLLMENT_STATS,
      referencedBy: [],
      referencedByCount: 0,
      hasPhysicalRefs: false,
      requireArchiveBeforeDelete: false,
    });
    expect(directNutritionLive).toMatchObject({
      is_live_published: true,
      requires_archive: false,
      can_delete: true,
      block_reason: null,
      deletion_mode: 'HARD',
    });
  });
});
