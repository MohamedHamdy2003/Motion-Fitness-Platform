export interface NamedExample {
  summary: string;
  description?: string;
  value: unknown;
}

export interface ExtraResponseDoc {
  description: string;
  schema?: Record<string, unknown>;
  example?: unknown;
  examples?: Record<string, NamedExample>;
}

export interface RouteResponseDoc {
  description: string;
  schema?: Record<string, unknown>;
  example: unknown;
  examples?: Record<string, NamedExample>;
  additionalResponses?: Record<string, ExtraResponseDoc>;
  errors?: Partial<
    Record<
      '400' | '401' | '402' | '403' | '404' | '409' | '422' | '429' | '503',
      {
        description?: string;
        example?: Record<string, unknown>;
        examples?: Record<string, NamedExample>;
      }
    >
  >;
}

const UUID_1 = '00000000-0000-4000-8000-000000000001';
const UUID_2 = '00000000-0000-4000-8000-000000000002';
const UUID_3 = '00000000-0000-4000-8000-000000000003';
const UUID_4 = '00000000-0000-4000-8000-000000000004';
const REQ_ID = '9c4e7e2a-5c1c-4b88-a1b2-3c4d5e6f7a8b';
const ISO_NOW = '2026-12-07T14:30:00.000Z';
const ISO_RESET = '2026-12-07T22:00:00.000Z';
const TODAY = '2026-12-07';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export function apiErrorExample(
  code: string,
  message: string,
  details: unknown = null,
): Record<string, unknown> {
  return { code, message, details, requestId: REQ_ID };
}

export function inferSchemaFromExample(
  value: unknown,
): Record<string, unknown> {
  if (value === null || value === undefined) {
    return { type: 'string', nullable: true };
  }
  if (typeof value === 'boolean') {
    return { type: 'boolean', example: value };
  }
  if (typeof value === 'number') {
    return {
      type: Number.isInteger(value) ? 'integer' : 'number',
      example: value,
    };
  }
  if (typeof value === 'string') {
    const schema: Record<string, unknown> = { type: 'string', example: value };
    if (UUID_RE.test(value)) schema.format = 'uuid';
    else if (ISO_DATE_RE.test(value)) schema.format = 'date';
    else if (ISO_DATETIME_RE.test(value)) schema.format = 'date-time';
    else if (/^https?:\/\//.test(value)) schema.format = 'uri';
    else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) schema.format = 'email';
    return schema;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return { type: 'array', items: { type: 'object' } };
    }
    return {
      type: 'array',
      items: inferSchemaFromExample(value[0]),
    };
  }
  const properties: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    properties[k] = inferSchemaFromExample(v);
  }
  return { type: 'object', properties };
}

export const DEFAULT_ERROR_RESPONSES: Record<
  '400' | '401' | '402' | '403' | '404' | '409' | '422' | '429' | '503',
  { description: string; example: Record<string, unknown> }
> = {
  '400': {
    description: 'Validation error or malformed request payload/parameters',
    example: apiErrorExample(
      'VALIDATION_ERROR',
      'Please check the request fields.',
      [{ path: 'body', message: 'Invalid input value' }],
    ),
  },
  '401': {
    description: 'Unauthenticated, expired token, or revoked session',
    example: apiErrorExample('UNAUTHENTICATED', 'Please sign in to continue.'),
  },
  '402': {
    description:
      'Active 7-day free trial or Motion Premium subscription required to access this feature',
    example: apiErrorExample(
      'SUBSCRIPTION_REQUIRED',
      'Your 7-day free trial has ended. Subscribe to Motion Premium to continue accessing workouts, nutrition plans, and check-ins.',
      {
        status: 'EXPIRED',
        hasAccess: false,
        isTrial: false,
        isPremium: false,
        trialEligible: false,
        trialUsed: true,
        provider: 'APP_TRIAL',
        plan: {
          name: 'Motion Premium Monthly',
          entitlementId: 'premium',
          productId: 'motion_premium_monthly',
          billingPeriod: 'MONTHLY',
          trialDays: 7,
        },
        store: null,
        trialStartedAt: '2026-11-30T14:30:00.000Z',
        trialEndsAt: '2026-12-07T14:30:00.000Z',
        currentPeriodStartsAt: null,
        currentPeriodEndsAt: null,
        gracePeriodEndsAt: null,
        expiresAt: '2026-12-07T14:30:00.000Z',
        daysRemaining: 0,
        willRenew: false,
        canceledAt: null,
        billingIssue: false,
        managementUrl: null,
        lastSyncedAt: null,
      },
    ),
  },
  '403': {
    description: 'Forbidden or insufficient permissions',
    example: apiErrorExample(
      'FORBIDDEN',
      'You do not have permission to access this resource.',
    ),
  },
  '404': {
    description: 'Requested resource was not found',
    example: apiErrorExample('NOT_FOUND', 'Requested resource was not found.'),
  },
  '409': {
    description:
      'Conflict with current resource state (duplicate, lifecycle gate, or already completed)',
    example: apiErrorExample(
      'CONFLICT',
      'The request conflicts with the current resource state.',
    ),
  },
  '422': {
    description: 'Domain rule or reference validation failed',
    example: apiErrorExample(
      'UNPROCESSABLE_ENTITY',
      'A domain validation rule failed for the supplied data.',
    ),
  },
  '429': {
    description: 'Rate limit exceeded (check Retry-After response header)',
    example: apiErrorExample(
      'RATE_LIMITED',
      'Too many requests. Please try again later.',
    ),
  },
  '503': {
    description: 'Required backing service is not configured or unavailable',
    example: apiErrorExample(
      'SERVICE_UNAVAILABLE',
      'A required backing service is temporarily unavailable.',
    ),
  },
};

export const ADMIN_403_EXAMPLE = apiErrorExample(
  'CONTENT_ACCESS_DENIED',
  'Administrator permissions are required.',
);

// ===========================================================================
// SHARED EXAMPLE PAYLOADS (100% matched to runtime service returns)
// ===========================================================================

const AUTH_TOKENS_EXAMPLE = {
  accessToken:
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIwMDAwMDAwMCJ9.sig',
  refreshToken: 'rt_9f8d7c6b5a4e3d2c1b0a9f8e7d6c5b4a',
  tokenType: 'Bearer',
  expiresIn: 900,
};

const PROFILE_EXAMPLE = {
  user_id: UUID_1,
  name: 'Omar Hassan',
  phone: '+201001234567',
  height_cm: '178',
  primary_goal: 'FAT_LOSS',
  fitness_level: 'INTERMEDIATE',
  training_days_per_week: ['SUNDAY', 'TUESDAY', 'THURSDAY'],
  timezone: 'Africa/Cairo',
  locale: 'en',
  avatar_media_id: UUID_2,
  date_of_birth: '1997-04-15',
  onboarded_at: ISO_NOW,
  weight_kg: '84.5',
  gender: 'MALE',
  target_weight_kg: '76',
};

const INJURY_EXAMPLE = {
  id: UUID_2,
  user_id: UUID_1,
  body_area_code: 'KNEE',
  side: 'LEFT',
  description: 'Mild pain during deep knee flexion under load.',
  version: 1,
  status: 'ACTIVE',
  confirmed_at: ISO_NOW,
  removed_at: null,
};

const SETTINGS_EXAMPLE = {
  reminders: true,
  theme: 'SYSTEM',
  quiet_hours: { start: '23:00', end: '07:00' },
  version: 2,
};

const FOOD_PREFS_EXAMPLE = {
  revision: 1,
  allergen_codes: ['PEANUT'],
  disliked_food_ids: [UUID_3],
};

const MATCHING_MATCH_EXAMPLE = {
  runId: UUID_3,
  status: 'MATCH',
  selectedProgramVersionId: UUID_2,
  reasonCodes: ['GOAL_FIT', 'LEVEL_FIT', 'SCHEDULE_FIT'],
  failureCode: null,
  assignmentStatus: 'ASSIGNED',
  enrollmentId: UUID_4,
  createdAt: ISO_NOW,
};

const MATCHING_PENDING_EXAMPLE = {
  runId: UUID_3,
  status: 'PENDING',
  selectedProgramVersionId: null,
  reasonCodes: [],
  failureCode: null,
  assignmentStatus: 'NOT_ASSIGNED',
  enrollmentId: null,
  createdAt: ISO_NOW,
};

const REONBOARDING_STATUS_EXAMPLE = {
  allowed: true,
  reason: 'CORRECTION_WINDOW',
  lockedReason: null,
  programCompleted: false,
  completedMonthsCount: 0,
  totalMonthsCount: 3,
  correctionUsed: false,
  correctionUsedAt: null,
  correctionWindowDays: 7,
  correctionWindowEndsOn: '2026-12-07',
  correctionDaysRemaining: 7,
};

const SUBSCRIPTION_SUMMARY_EXAMPLE = {
  status: 'TRIALING',
  enforcementEnabled: true,
  hasAccess: true,
  isTrial: true,
  isPremium: false,
  trialEligible: false,
  trialUsed: true,
  provider: 'APP_TRIAL',
  plan: {
    name: 'Motion Premium Monthly',
    entitlementId: 'premium',
    productId: 'motion_premium_monthly',
    billingPeriod: 'MONTHLY',
    trialDays: 7,
  },
  store: null,
  trialStartedAt: ISO_NOW,
  trialEndsAt: '2026-12-14T14:30:00.000Z',
  currentPeriodStartsAt: null,
  currentPeriodEndsAt: null,
  gracePeriodEndsAt: null,
  expiresAt: '2026-12-14T14:30:00.000Z',
  daysRemaining: 7,
  willRenew: false,
  canceledAt: null,
  billingIssue: false,
  managementUrl: null,
  lastSyncedAt: null,
};

const SUBSCRIPTION_PREMIUM_EXAMPLE = {
  ...SUBSCRIPTION_SUMMARY_EXAMPLE,
  status: 'ACTIVE',
  hasAccess: true,
  isTrial: false,
  isPremium: true,
  provider: 'REVENUECAT',
  store: 'APP_STORE',
  currentPeriodStartsAt: ISO_NOW,
  currentPeriodEndsAt: '2027-01-07T14:30:00.000Z',
  expiresAt: '2027-01-07T14:30:00.000Z',
  daysRemaining: 31,
  willRenew: true,
  managementUrl: 'https://apps.apple.com/account/subscriptions',
  lastSyncedAt: ISO_NOW,
};

const PROGRAM_ASSIGNED_EXAMPLE = {
  status: 'ASSIGNED',
  enrollmentId: UUID_4,
  recommendationRunId: UUID_3,
  startsOn: '2026-12-01',
  enrollmentOrigin: 'INITIAL',
  timezone: 'Africa/Cairo',
  trainingWeekdays: ['SUNDAY', 'TUESDAY', 'THURSDAY'],
  trainingDaysPerWeek: 3,
  localToday: TODAY,
  programId: UUID_1,
  programVersionId: UUID_2,
  nutritionPlanVersionId: UUID_3,
  title: 'Lean Start',
  description:
    'Full-body fat-loss progression with structured daily nutrition.',
  programCompleted: false,
  pendingProposal: null,
  reonboarding: REONBOARDING_STATUS_EXAMPLE,
};

const MONTH_ITEM_EXAMPLE = {
  id: UUID_1,
  position: 1,
  title: 'Month 1 - Foundation & Movement',
  status: 'SCHEDULED',
  startsOn: '2026-12-01',
  endsOn: '2026-12-28',
  trainingDayCount: 12,
  completedWorkoutCount: 3,
  exemptDayCount: 0,
  pendingTrainingDayCount: 9,
  unlockProgress: 0.25,
  exerciseAdherence: 0.25,
};

const WEEK_DAYS_RESPONSE_EXAMPLE = {
  timezone: 'Africa/Cairo',
  localToday: TODAY,
  items: [
    {
      id: UUID_1,
      date: '2026-12-05',
      kind: 'TRAINING',
      status: 'COMPLETED',
      displayStatus: 'COMPLETED',
      workoutTitle: 'Upper Push & Core',
      isDue: true,
      isToday: false,
      isPast: true,
      isFuture: false,
      canStartWorkout: false,
      sessionId: UUID_4,
      sessionStatus: 'COMPLETED',
    },
    {
      id: UUID_2,
      date: '2026-12-06',
      kind: 'REST',
      status: 'SCHEDULED',
      displayStatus: 'REST_COMPLETED',
      workoutTitle: null,
      isDue: true,
      isToday: false,
      isPast: true,
      isFuture: false,
      canStartWorkout: false,
      sessionId: null,
      sessionStatus: null,
    },
    {
      id: UUID_3,
      date: TODAY,
      kind: 'TRAINING',
      status: 'SCHEDULED',
      displayStatus: 'DUE_TODAY',
      workoutTitle: 'Lower Body Strength',
      isDue: true,
      isToday: true,
      isPast: false,
      isFuture: false,
      canStartWorkout: true,
      sessionId: null,
      sessionStatus: null,
    },
    {
      id: UUID_4,
      date: '2026-12-08',
      kind: 'REST',
      status: 'SCHEDULED',
      displayStatus: 'REST_UPCOMING',
      workoutTitle: null,
      isDue: false,
      isToday: false,
      isPast: false,
      isFuture: true,
      canStartWorkout: false,
      sessionId: null,
      sessionStatus: null,
    },
  ],
};

const WORKOUT_SESSION_EXAMPLE = {
  id: UUID_4,
  scheduledDayId: UUID_3,
  status: 'IN_PROGRESS',
  date: TODAY,
  startedAt: ISO_NOW,
  completedAt: null,
  exercises: [
    {
      id: UUID_1,
      title: 'Dumbbell Goblet Squat',
      setCount: 3,
      position: 1,
      completion: 'SETS',
      sets: [
        {
          setNumber: 1,
          status: 'COMPLETED',
          actualReps: 12,
          weightKg: '20',
          durationSeconds: null,
        },
      ],
    },
  ],
  summary: {
    recordedReps: 12,
    completedSets: 1,
    completedExercises: 0,
    isPartial: true,
  },
};

const NUTRIENT_TOTALS_EXAMPLE = {
  energyKcal: 520,
  proteinG: 42.5,
  carbohydrateG: 48,
  fatG: 16.2,
  fiberG: 7.4,
  isPartial: false,
};

const SCHEDULED_MEAL_ITEM_EXAMPLE = {
  id: UUID_3,
  position: 1,
  status: 'PENDING',
  completedAt: null,
  version: 1,
  originalMemberId: UUID_1,
  selectedMemberId: UUID_1,
  groupVersionId: UUID_2,
  foodId: UUID_4,
  foodVersionId: UUID_4,
  foodTitle: 'Roasted Chicken Breast',
  foodDescription:
    'Skinless roasted chicken breast meat, lean and rich in high-quality protein.',
  preparation:
    'Trim fat and skin, then roast in the oven until cooked through.',
  preparationState: 'COOKED',
  prepMinutes: 15,
  exchangeUnits: 2,
  portionGPerUnit: 75,
  portionG: 150,
  displayPortion: '150 g cooked',
  nutrients: {
    energyKcal: 248,
    proteinG: 46.5,
    carbohydrateG: 0,
    fatG: 5.4,
    fiberG: 0,
    isPartial: false,
  },
  isBlocked: false,
  isDisliked: false,
  hasUnknownAllergenData: false,
  matchedAllergens: [],
};

const PUBLIC_MEAL_EXAMPLE = {
  id: UUID_2,
  mealSlotId: UUID_1,
  position: 1,
  mealType: 'LUNCH',
  localTime: '13:30',
  status: 'PENDING',
  completedAt: null,
  originalMealVersionId: UUID_3,
  selectedMealVersionId: UUID_3,
  mealId: UUID_4,
  sectionId: UUID_1,
  title: 'Grilled Chicken & Brown Rice Bowl',
  selectionVersion: 1,
  version: 1,
  totals: {
    planned: NUTRIENT_TOTALS_EXAMPLE,
    selected: NUTRIENT_TOTALS_EXAMPLE,
    consumed: {
      energyKcal: 0,
      proteinG: 0,
      carbohydrateG: 0,
      fatG: 0,
      fiberG: 0,
      isPartial: true,
    },
  },
  items: [SCHEDULED_MEAL_ITEM_EXAMPLE],
};

const DAILY_ACTIVITY_EXAMPLE = {
  date: TODAY,
  serverToday: TODAY,
  timezone: 'Africa/Cairo',
  nextResetAt: ISO_RESET,
  water: {
    totalMl: 1250,
    logCount: 3,
    goalMl: 2500,
    goalReached: false,
    recentLogs: [
      { id: UUID_1, milliliters: 500, createdAt: ISO_NOW },
      { id: UUID_2, milliliters: 500, createdAt: '2026-12-07T11:15:00.000Z' },
    ],
  },
  steps: {
    count: 6240,
    goal: 10000,
    manuallyCompleted: false,
    goalReached: false,
  },
};

const STEPS_UPDATE_EXAMPLE = {
  date: TODAY,
  serverToday: TODAY,
  timezone: 'Africa/Cairo',
  nextResetAt: ISO_RESET,
  count: 8500,
  manuallyCompleted: false,
  goal: 10000,
  goalReached: false,
};

const CHECKIN_STATUS_EXAMPLE = {
  status: 'UPCOMING',
  lastCheckInDate: '2026-12-05',
  nextDueDate: '2026-12-08',
  daysUntilDue: 1,
};

const WEIGHT_HISTORY_EXAMPLE = {
  from: '2026-11-10',
  to: TODAY,
  startWeightKg: 86.2,
  currentWeightKg: 84.5,
  targetWeightKg: 76,
  changeKg: -1.7,
  items: [
    {
      id: UUID_1,
      date: '2026-11-10',
      weightKg: 86.2,
      source: 'ONBOARDING',
      createdAt: '2026-11-10T09:00:00.000Z',
    },
    {
      id: UUID_2,
      date: '2026-12-05',
      weightKg: 84.5,
      source: 'CHECK_IN',
      createdAt: '2026-12-05T10:30:00.000Z',
    },
  ],
};

const CHECKIN_ITEM_EXAMPLE = {
  id: UUID_1,
  enrollmentId: UUID_4,
  date: TODAY,
  workoutDifficulty: 'MODERATE',
  nutritionAdherence: 'HIGH',
  weightKg: 84.5,
  notes: 'Felt strong on compound lifts.',
  automatedSummary:
    'Weight logged at 84.5 kg (-0.4 kg since your previous reading). Strong nutrition consistency.',
  nextCheckInDate: '2026-12-10',
  createdAt: ISO_NOW,
};

const NOTIFICATION_EXAMPLE = {
  id: UUID_1,
  type: 'PROGRAM_READY',
  title: 'Your training program is ready',
  body: 'We matched you with Lean Start.',
  payload: { enrollmentId: UUID_4, programVersionId: UUID_2 },
  readAt: null,
  createdAt: ISO_NOW,
};

const WATER_REMINDERS_EXAMPLE = {
  enabled: true,
  intervalMinutes: 90,
  windowStart: '09:00',
  windowEnd: '22:00',
  stopWhenGoalReached: true,
  waterGoalMl: 2500,
  todayWaterMl: 1250,
  goalReachedToday: false,
  timezone: 'Africa/Cairo',
  nextReminderLocalAt: '2026-12-07T16:30:00',
};

const VERSION_LIFECYCLE_EXAMPLE = {
  is_live_published: true,
  is_superseded: false,
  requires_archive: true,
  enrollment_count: 2,
  active_enrollment_count: 1,
  latest_enrollment_starts_on: '2026-12-01',
  latest_enrollment_ends_on: '2026-12-28',
  earliest_deletable_on: '2026-12-29',
  days_remaining: 22,
  referenced_by_count: 0,
  referenced_by: [],
  has_history: true,
  can_delete: false,
  deletion_mode: 'SOFT',
  block_reason: 'REQUIRES_ARCHIVE',
};

const PROGRAM_DETAIL_EXAMPLE = {
  id: UUID_1,
  slug: 'fat-loss-foundation-3d',
  archived: false,
  created_at: ISO_NOW,
  deleted_at: null,
  version_id: UUID_2,
  version: 1,
  revision: 1,
  status: 'PUBLISHED',
  title: 'Lean Start',
  primary_goal: 'FAT_LOSS',
  supported_goals: ['FAT_LOSS'],
  ideal_level: 'BEGINNER',
  supported_levels: ['BEGINNER', 'INTERMEDIATE'],
  training_days_per_week: 3,
  description: 'Full-body fat-loss progression with daily meal schedule.',
  intended_audience: 'Beginners and intermediates aiming for fat loss.',
  nutrition_plan_version_id: UUID_3,
  approved_hint_version_id: UUID_4,
  duration_days: 28,
  enrollment_count: 4,
  active_enrollment_count: 2,
  latest_enrollment_starts_on: '2026-12-01',
  latest_enrollment_ends_on: '2026-12-28',
  earliest_deletable_on: '2026-12-29',
  days_remaining: 22,
  has_live_published_version: true,
  hints: [
    {
      id: UUID_4,
      program_version_id: UUID_2,
      version: 1,
      original_text: 'Best for beginners with 3 training days per week.',
      structured_hints: { summary: '3-day beginner fat-loss program.' },
      status: 'APPROVED',
      approved_by: UUID_1,
      approved_at: ISO_NOW,
    },
  ],
  versions: [
    {
      id: UUID_2,
      version: 1,
      status: 'PUBLISHED',
      title: 'Lean Start',
      created_at: ISO_NOW,
      enrollment_count: 4,
      active_enrollment_count: 2,
      latest_enrollment_starts_on: '2026-12-01',
      latest_enrollment_ends_on: '2026-12-28',
      earliest_deletable_on: '2026-12-29',
      days_remaining: 22,
      is_live_published: true,
      is_superseded: false,
      requires_archive: true,
      referenced_by_count: 0,
      referenced_by: [],
      can_delete: false,
      block_reason: 'REQUIRES_ARCHIVE',
      deletion_mode: 'SOFT',
    },
  ],
  outdated_references: [],
  months: [
    {
      id: UUID_3,
      position: 1,
      title: 'Month 1 - Foundation',
      weeks: [
        {
          id: UUID_4,
          position: 1,
          days: [
            {
              id: UUID_1,
              position: 1,
              kind: 'TRAINING',
              workout_revision_id: UUID_2,
              nutrition_template_day_id: UUID_3,
              workout_title: 'Full Body A',
              workout_description: 'Compound lifts and core.',
              exercises: [
                {
                  day_id: UUID_1,
                  id: UUID_4,
                  exercise_revision_id: UUID_2,
                  position: 1,
                  set_count: 3,
                  reps_min: 10,
                  reps_max: 12,
                  duration_seconds: null,
                  rest_seconds: 60,
                  content: {
                    title: 'Goblet Squat',
                    muscleGroups: ['QUADS', 'GLUTES'],
                    equipment: ['DUMBBELL'],
                  },
                },
              ],
              meals: [
                {
                  day_id: UUID_1,
                  id: UUID_3,
                  position: 1,
                  meal_type: 'BREAKFAST',
                  local_time: '08:00:00',
                  default_meal_version_id: UUID_2,
                  meal_id: UUID_1,
                  version: 1,
                  title: 'Greek Yogurt & Oats',
                  status: 'PUBLISHED',
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const ADMIN_MEDIA_ITEM_EXAMPLE = {
  id: UUID_1,
  mime: 'video/mp4',
  size: 4280192,
  status: 'READY',
  library_archived: false,
  created_at: ISO_NOW,
  title: 'Goblet Squat Demo',
  description: 'Side-angle demonstration of dumbbell goblet squat.',
  muscle_groups: ['QUADS', 'GLUTES'],
  equipment: ['DUMBBELL'],
  duration_seconds: 24,
  width: 1080,
  height: 1920,
  thumbnail_media_id: UUID_2,
  usage_count: 2,
  used_by_exercises: [
    {
      id: UUID_3,
      slug: 'goblet-squat',
      archived: false,
      title: 'Dumbbell Goblet Squat',
    },
  ],
  thumbnail_url:
    'https://storage.motionkw.tech/motion-media/library/thumb.webp',
};

const RULESET_EXAMPLE = {
  id: UUID_1,
  status: 'PUBLISHED',
  active: true,
  instruction_version: 'matching-rules-v1',
  instructions:
    'Match users by primary_goal, fitness_level, and training_days_per_week.',
  model: 'google/gemini-3.5-flash-lite',
  policy_version: 'program-matching-v1',
  schema_version: 'program-matching-output-v1',
  evaluation_reference: 'eval-2026-12',
  created_at: ISO_NOW,
  published_at: ISO_NOW,
};

const FAQ_ADMIN_ITEM_EXAMPLE = {
  id: UUID_1,
  category: 'workouts',
  questionAr: 'كيف يتم تعديل التمارين عند وجود إصابة؟',
  answerAr:
    'يقوم النظام بفحص تمارين اليوم وتحديد التمارين غير المناسبة تلقائياً.',
  questionEn: 'How are workouts adapted when I report an injury?',
  answerEn:
    'Daily exercise fitting evaluates your active injuries and flags conflicting exercises automatically.',
  displayOrder: 1,
  active: true,
  createdAt: ISO_NOW,
};

const LEGAL_ADMIN_ITEM_EXAMPLE = {
  id: UUID_1,
  type: 'TERMS',
  version: '1.0.0',
  locale: 'en',
  title: 'Terms of Service',
  content: 'By using Motion Fitness Platform you agree to these terms...',
  active: true,
  publishedAt: ISO_NOW,
};

const MEAL_ITEM_ADMIN_ROW = {
  position: 1,
  exchange_units: '2.00',
  member_id: UUID_1,
  group_version_id: UUID_2,
  food_version_id: UUID_3,
  portion_g_per_unit: '75.00',
  display_portion: '150 g cooked',
  food_title: 'Grilled Chicken Breast',
  food_status: 'PUBLISHED',
};

// ===========================================================================
// REUSABLE OPENAPI 3.0.3 COMPONENT SCHEMAS (explicit enums, nullable, docs)
// ===========================================================================

export const OPENAPI_COMPONENT_SCHEMAS: Record<
  string,
  Record<string, unknown>
> = {
  ApiError: {
    type: 'object',
    required: ['code', 'message', 'details', 'requestId'],
    properties: {
      code: {
        type: 'string',
        description: 'Machine-readable error code',
        example: 'VALIDATION_ERROR',
      },
      message: {
        type: 'string',
        description: 'Human-readable error description',
        example: 'Please check the request fields.',
      },
      details: {
        nullable: true,
        description:
          'Optional structured context (validation issues, timezone mismatch info, or active enrollment countdown)',
      },
      requestId: {
        type: 'string',
        format: 'uuid',
        example: REQ_ID,
      },
    },
  },
  AuthTokensResponse: {
    type: 'object',
    required: ['accessToken', 'refreshToken', 'tokenType', 'expiresIn'],
    properties: {
      accessToken: { type: 'string', example: AUTH_TOKENS_EXAMPLE.accessToken },
      refreshToken: {
        type: 'string',
        example: AUTH_TOKENS_EXAMPLE.refreshToken,
      },
      tokenType: { type: 'string', enum: ['Bearer'], example: 'Bearer' },
      expiresIn: {
        type: 'integer',
        description: 'Access token lifetime in seconds',
        example: 900,
      },
    },
  },
  ScheduledDayStatus: {
    type: 'string',
    enum: ['SCHEDULED', 'COMPLETED', 'EXEMPT'],
    description:
      'Persisted database lifecycle status of the scheduled day. SCHEDULED = default (including upcoming, today, in-progress, past missed/catch-up, and all REST days). COMPLETED = workout session finished via POST /me/workouts/:sessionId/complete. EXEMPT = all exercises on a due TRAINING day were BLOCKED by active injuries.',
  },
  SubscriptionStatus: {
    type: 'string',
    enum: ['NONE', 'TRIALING', 'ACTIVE', 'GRACE_PERIOD', 'EXPIRED', 'REVOKED'],
    description:
      'Effective subscription access state evaluated server-side against current UTC time. Access is granted when status is TRIALING, ACTIVE, or GRACE_PERIOD.',
  },
  SubscriptionSummary: {
    type: 'object',
    required: [
      'status',
      'hasAccess',
      'isTrial',
      'isPremium',
      'trialEligible',
      'trialUsed',
      'provider',
      'plan',
      'daysRemaining',
      'willRenew',
      'billingIssue',
    ],
    properties: {
      status: { $ref: '#/components/schemas/SubscriptionStatus' },
      hasAccess: { type: 'boolean', example: true },
      isTrial: { type: 'boolean', example: true },
      isPremium: { type: 'boolean', example: false },
      trialEligible: { type: 'boolean', example: false },
      trialUsed: { type: 'boolean', example: true },
      provider: {
        type: 'string',
        enum: ['NONE', 'APP_TRIAL', 'REVENUECAT'],
        example: 'APP_TRIAL',
      },
      plan: {
        type: 'object',
        properties: {
          name: { type: 'string', example: 'Motion Premium Monthly' },
          entitlementId: { type: 'string', example: 'premium' },
          productId: { type: 'string', example: 'motion_premium_monthly' },
          billingPeriod: {
            type: 'string',
            enum: ['MONTHLY'],
            example: 'MONTHLY',
          },
          trialDays: { type: 'integer', example: 7 },
        },
      },
      store: {
        type: 'string',
        nullable: true,
        enum: [
          'APP_STORE',
          'PLAY_STORE',
          'STRIPE',
          'PROMOTIONAL',
          'UNKNOWN',
          null,
        ],
      },
      trialStartedAt: { type: 'string', format: 'date-time', nullable: true },
      trialEndsAt: { type: 'string', format: 'date-time', nullable: true },
      currentPeriodStartsAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
      },
      currentPeriodEndsAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
      },
      gracePeriodEndsAt: {
        type: 'string',
        format: 'date-time',
        nullable: true,
      },
      expiresAt: { type: 'string', format: 'date-time', nullable: true },
      daysRemaining: { type: 'integer', example: 7 },
      willRenew: { type: 'boolean', example: false },
      canceledAt: { type: 'string', format: 'date-time', nullable: true },
      billingIssue: { type: 'boolean', example: false },
      managementUrl: { type: 'string', format: 'uri', nullable: true },
      lastSyncedAt: { type: 'string', format: 'date-time', nullable: true },
    },
  },
  ScheduledDayDisplayStatus: {
    type: 'string',
    enum: [
      'UPCOMING',
      'DUE_TODAY',
      'IN_PROGRESS',
      'COMPLETED',
      'EXEMPT',
      'MISSED',
      'REST_UPCOMING',
      'REST_TODAY',
      'REST_COMPLETED',
    ],
    description:
      'UI-ready derived status combining kind (TRAINING/REST), persisted status, active workout session, and localToday. Use this directly for calendar badges and labels.',
  },
  WorkoutSessionStatus: {
    type: 'string',
    nullable: true,
    enum: ['IN_PROGRESS', 'COMPLETED', 'ABANDONED', null],
    description:
      'Current workout session status for this scheduled day, or null if no session was started.',
  },
  WeekDayItem: {
    type: 'object',
    required: [
      'id',
      'date',
      'kind',
      'status',
      'displayStatus',
      'workoutTitle',
      'isDue',
      'isToday',
      'isPast',
      'isFuture',
      'canStartWorkout',
      'sessionId',
      'sessionStatus',
    ],
    properties: {
      id: { type: 'string', format: 'uuid', example: UUID_3 },
      date: {
        type: 'string',
        format: 'date',
        description: 'Scheduled local calendar date (YYYY-MM-DD)',
        example: TODAY,
      },
      kind: { type: 'string', enum: ['TRAINING', 'REST'], example: 'TRAINING' },
      status: { $ref: '#/components/schemas/ScheduledDayStatus' },
      displayStatus: { $ref: '#/components/schemas/ScheduledDayDisplayStatus' },
      workoutTitle: {
        type: 'string',
        nullable: true,
        description: 'Workout title for TRAINING days; null on REST days',
        example: 'Lower Body Strength',
      },
      isDue: {
        type: 'boolean',
        description:
          'True when date <= localToday in the user timezone (calendar date has arrived and the day is unlocked for viewing injury fitting or starting/catching up a workout). Remains true on past/completed/rest days; use canStartWorkout to enable the Start Workout CTA.',
        example: true,
      },
      isToday: { type: 'boolean', example: true },
      isPast: { type: 'boolean', example: false },
      isFuture: { type: 'boolean', example: false },
      canStartWorkout: {
        type: 'boolean',
        description:
          'True only when kind === "TRAINING", isDue === true, and status === "SCHEDULED". Use this to show the Start/Resume Workout button.',
        example: true,
      },
      sessionId: {
        type: 'string',
        format: 'uuid',
        nullable: true,
        example: null,
      },
      sessionStatus: { $ref: '#/components/schemas/WorkoutSessionStatus' },
    },
  },
  WeekDaysResponse: {
    type: 'object',
    required: ['timezone', 'localToday', 'items'],
    properties: {
      timezone: {
        type: 'string',
        description:
          'Effective IANA timezone used to compute localToday and isDue',
        example: 'Africa/Cairo',
      },
      localToday: {
        type: 'string',
        format: 'date',
        description: 'Current calendar date in the effective timezone',
        example: TODAY,
      },
      items: {
        type: 'array',
        items: { $ref: '#/components/schemas/WeekDayItem' },
      },
    },
  },
  DailyActivityResponse: {
    type: 'object',
    required: [
      'date',
      'serverToday',
      'timezone',
      'nextResetAt',
      'water',
      'steps',
    ],
    properties: {
      date: {
        type: 'string',
        format: 'date',
        description: 'Local calendar date of the returned water & step totals',
        example: TODAY,
      },
      serverToday: {
        type: 'string',
        format: 'date',
        description: 'Current local date computed on the server in `timezone`',
        example: TODAY,
      },
      timezone: {
        type: 'string',
        description:
          'Effective IANA timezone used to resolve today and midnight reset (from X-Timezone header if provided, otherwise user_profiles.timezone)',
        example: 'Africa/Cairo',
      },
      nextResetAt: {
        type: 'string',
        format: 'date-time',
        description:
          'Exact UTC timestamp of the next local midnight when daily water & steps roll over to 0 for the new calendar date',
        example: ISO_RESET,
      },
      water: inferSchemaFromExample(DAILY_ACTIVITY_EXAMPLE.water),
      steps: {
        type: 'object',
        required: ['count', 'goal', 'manuallyCompleted', 'goalReached'],
        properties: {
          count: {
            type: 'integer',
            minimum: 0,
            description:
              'Recorded step count for `date` (automatically starts at 0 on every new local calendar date)',
            example: 6240,
          },
          goal: { type: 'integer', example: 10000 },
          manuallyCompleted: { type: 'boolean', example: false },
          goalReached: { type: 'boolean', example: false },
        },
      },
    },
  },
  StepsUpdateResponse: {
    type: 'object',
    required: [
      'date',
      'serverToday',
      'timezone',
      'nextResetAt',
      'count',
      'manuallyCompleted',
      'goal',
      'goalReached',
    ],
    properties: {
      date: { type: 'string', format: 'date', example: TODAY },
      serverToday: { type: 'string', format: 'date', example: TODAY },
      timezone: { type: 'string', example: 'Africa/Cairo' },
      nextResetAt: { type: 'string', format: 'date-time', example: ISO_RESET },
      count: { type: 'integer', example: 8500 },
      manuallyCompleted: { type: 'boolean', example: false },
      goal: { type: 'integer', example: 10000 },
      goalReached: { type: 'boolean', example: false },
    },
  },
  MatchingStatusResponse: {
    type: 'object',
    required: ['status', 'runId'],
    properties: {
      runId: {
        type: 'string',
        format: 'uuid',
        nullable: true,
        example: UUID_3,
      },
      status: {
        type: 'string',
        enum: [
          'NOT_STARTED',
          'PENDING',
          'PROCESSING',
          'MATCH',
          'NO_MATCH',
          'FAILED',
          'STALE',
          'INCOMPLETE_PROFILE',
          'CONFIGURATION_REQUIRED',
          'RATE_LIMITED',
        ],
        example: 'MATCH',
      },
      selectedProgramVersionId: {
        type: 'string',
        format: 'uuid',
        nullable: true,
        example: UUID_2,
      },
      reasonCodes: {
        type: 'array',
        items: {
          type: 'string',
          enum: [
            'PROFILE_FIT',
            'GOAL_FIT',
            'LEVEL_FIT',
            'SCHEDULE_FIT',
            'NO_SUITABLE_PROGRAM',
          ],
        },
      },
      failureCode: { type: 'string', nullable: true, example: null },
      assignmentStatus: {
        type: 'string',
        enum: ['ASSIGNED', 'NOT_ASSIGNED'],
        example: 'ASSIGNED',
      },
      enrollmentId: {
        type: 'string',
        format: 'uuid',
        nullable: true,
        example: UUID_4,
      },
      createdAt: { type: 'string', format: 'date-time', example: ISO_NOW },
    },
  },
  FittingAssessmentResponse: {
    type: 'object',
    required: ['status', 'runId', 'decisions', 'failureCode'],
    properties: {
      status: {
        type: 'string',
        enum: [
          'NOT_REQUIRED',
          'PENDING',
          'RUNNING',
          'READY',
          'NEEDS_REVIEW',
          'FAILED',
        ],
        example: 'READY',
      },
      runId: {
        type: 'string',
        format: 'uuid',
        nullable: true,
        example: UUID_3,
      },
      decisions: {
        type: 'array',
        items: {
          type: 'object',
          required: ['workoutExerciseId', 'status'],
          properties: {
            workoutExerciseId: {
              type: 'string',
              format: 'uuid',
              example: UUID_1,
            },
            status: {
              type: 'string',
              enum: ['NO_IDENTIFIED_CONFLICT', 'BLOCKED', 'NEEDS_REVIEW'],
              example: 'NO_IDENTIFIED_CONFLICT',
            },
          },
        },
      },
      failureCode: { type: 'string', nullable: true, example: null },
    },
  },
  WorkoutSessionResponse: inferSchemaFromExample(WORKOUT_SESSION_EXAMPLE),
  ScheduledMealResponse: inferSchemaFromExample(PUBLIC_MEAL_EXAMPLE),
  VersionDeleteResponse: {
    type: 'object',
    required: ['id', 'versionId', 'version', 'deleted', 'deletionMode'],
    properties: {
      id: { type: 'string', format: 'uuid', example: UUID_1 },
      versionId: { type: 'string', format: 'uuid', example: UUID_2 },
      version: { type: 'integer', example: 1 },
      deleted: { type: 'boolean', example: true },
      deletionMode: {
        type: 'string',
        enum: ['HARD', 'SOFT'],
        description:
          'HARD = permanently erased because no history referenced it; SOFT = tombstoned with deleted_at because completed/past history references it.',
        example: 'HARD',
      },
      deletedItem: { type: 'boolean', example: false },
      deletedProgram: { type: 'boolean', example: false },
      remainingVersions: { type: 'integer', example: 1 },
    },
  },
};

// ===========================================================================
// ROUTE-BY-ROUTE RESPONSE SPECS (ALL 172 ROUTES — CUSTOMER + ADMIN)
// ===========================================================================

export const ROUTE_RESPONSES: Record<string, RouteResponseDoc> = {
  // 01. AUTHENTICATION
  'POST /auth/register': {
    description:
      'Account created and 6-digit verification email queued for delivery',
    example: {
      user: { id: UUID_1, email: 'athlete@example.com', verified: false },
      emailDelivery: 'QUEUED',
      nextStep: 'VERIFY_EMAIL',
    },
    errors: {
      '409': {
        description: 'Email is already registered',
        example: apiErrorExample(
          'EMAIL_ALREADY_REGISTERED',
          'Email already registered',
        ),
      },
      '503': {
        description: 'Email delivery is not configured on the server',
        example: apiErrorExample(
          'EMAIL_NOT_CONFIGURED',
          'Email delivery is not configured.',
        ),
      },
    },
  },
  'POST /auth/verify-email': {
    description: 'Email verified; account can now sign in',
    example: { status: 'VERIFIED' },
    errors: {
      '400': {
        description: 'OTP code is invalid or expired',
        example: apiErrorExample(
          'INVALID_OR_EXPIRED_OTP',
          'Verification code is invalid or expired.',
        ),
      },
    },
  },
  'POST /auth/resend-verification': {
    description:
      'Accepted; if an unverified account exists for this email, a new OTP is queued',
    example: {
      status: 'ACCEPTED',
      message:
        'If an unverified account exists for this email, a new verification code has been sent.',
    },
    errors: {
      '503': {
        description: 'Email service unavailable',
        example: apiErrorExample(
          'EMAIL_NOT_CONFIGURED',
          'Email delivery is not configured.',
        ),
      },
    },
  },
  'POST /auth/login': {
    description:
      'Signed in; returns short-lived JWT access token and rotating refresh token',
    schema: { $ref: '#/components/schemas/AuthTokensResponse' },
    example: AUTH_TOKENS_EXAMPLE,
    errors: {
      '401': {
        description: 'Invalid email or password',
        example: apiErrorExample(
          'INVALID_CREDENTIALS',
          'Invalid email or password.',
        ),
      },
      '403': {
        description: 'Email not verified or account suspended',
        example: apiErrorExample(
          'EMAIL_NOT_VERIFIED',
          'Please verify your email before accessing Motion.',
        ),
      },
    },
  },
  'POST /auth/refresh': {
    description: 'New rotated accessToken & refreshToken pair issued',
    schema: { $ref: '#/components/schemas/AuthTokensResponse' },
    example: AUTH_TOKENS_EXAMPLE,
    errors: {
      '401': {
        description: 'Refresh token is invalid, expired, or already rotated',
        example: apiErrorExample(
          'INVALID_REFRESH_TOKEN',
          'Refresh token is invalid or expired.',
        ),
      },
    },
  },
  'POST /auth/logout': {
    description: 'Current refresh session revoked',
    example: { status: 'LOGGED_OUT' },
  },
  'POST /auth/logout-all': {
    description: 'All active sessions revoked across all devices',
    example: { status: 'LOGGED_OUT' },
  },
  'POST /auth/forgot-password': {
    description:
      'Accepted; if an account matches the email, a 6-digit password reset OTP is sent',
    example: {
      status: 'ACCEPTED',
      message: 'If the account exists, a password reset code has been sent.',
    },
  },
  'POST /auth/verify-reset-code': {
    description:
      'OTP verified; returns a short-lived resetToken (valid 5 minutes)',
    example: {
      status: 'OTP_VERIFIED',
      resetToken: 'rst_7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d',
      expiresIn: 300,
    },
    errors: {
      '400': {
        description: 'OTP code is invalid or expired',
        example: apiErrorExample(
          'INVALID_OR_EXPIRED_OTP',
          'Verification code is invalid or expired.',
        ),
      },
    },
  },
  'POST /auth/reset-password': {
    description: 'Password updated and all prior sessions revoked',
    example: { status: 'PASSWORD_CHANGED', requiresLogin: true },
    errors: {
      '400': {
        description: 'Invalid/expired resetToken or password mismatch',
        example: apiErrorExample(
          'INVALID_RESET_TOKEN',
          'Password reset token is invalid or expired.',
        ),
      },
    },
  },
  'POST /auth/change-password': {
    description: 'Password changed; user must sign in again',
    example: { status: 'PASSWORD_CHANGED', requiresLogin: true },
    errors: {
      '400': {
        description: 'Passwords do not match or password login is not enabled',
        example: apiErrorExample(
          'PASSWORDS_DO_NOT_MATCH',
          'New password and confirmation do not match.',
        ),
      },
      '401': {
        description: 'Current password is incorrect',
        example: apiErrorExample(
          'CURRENT_PASSWORD_INCORRECT',
          'Current password is incorrect.',
        ),
      },
    },
  },
  'POST /auth/challenges': {
    description:
      'One-time cryptographic nonce & challengeId generated (expires in 300s)',
    example: {
      challengeId: UUID_1,
      nonce: '9f8e7d6c5b4a3f2e1d0c9b8a7f6e5d4c',
      expiresIn: 300,
    },
    errors: {
      '503': {
        description: 'Selected OAuth provider is not configured',
        example: apiErrorExample(
          'GOOGLE_NOT_CONFIGURED',
          'Google sign-in is not configured on this server.',
        ),
      },
    },
  },
  'POST /auth/google': {
    description: 'Google sign-in succeeded; session tokens issued',
    schema: { $ref: '#/components/schemas/AuthTokensResponse' },
    example: AUTH_TOKENS_EXAMPLE,
    errors: {
      '401': {
        description: 'Invalid Google ID token or reused challenge',
        example: apiErrorExample(
          'INVALID_PROVIDER_TOKEN',
          'The identity provider token is invalid or expired.',
        ),
      },
      '409': {
        description: 'Email already exists; sign in and link Google explicitly',
        example: apiErrorExample(
          'ACCOUNT_LINK_REQUIRED',
          'An account already uses this email. Sign in to it and link the provider.',
        ),
      },
    },
  },
  'POST /auth/apple': {
    description: 'Apple sign-in succeeded; session tokens issued',
    schema: { $ref: '#/components/schemas/AuthTokensResponse' },
    example: AUTH_TOKENS_EXAMPLE,
    errors: {
      '401': {
        description:
          'Invalid Apple token, authorization code, or reused challenge',
        example: apiErrorExample(
          'APPLE_CODE_EXCHANGE_FAILED',
          'Unable to verify the Apple sign-in authorization code.',
        ),
      },
      '409': {
        description: 'Email already exists; sign in and link Apple explicitly',
        example: apiErrorExample(
          'ACCOUNT_LINK_REQUIRED',
          'An account already uses this email. Sign in to it and link the provider.',
        ),
      },
    },
  },
  'POST /auth/reauthenticate': {
    description:
      'Fresh re-authentication token issued for LINK or DELETE (expires in 300s)',
    example: {
      reauthenticationToken: 'reauth_3b2a1f0e9d8c7b6a5f4e3d2c1b0a9f8e',
      expiresIn: 300,
      purpose: 'DELETE',
    },
    errors: {
      '401': {
        description: 'Invalid password or provider verification failed',
        example: apiErrorExample(
          'CURRENT_PASSWORD_INCORRECT',
          'Current password is incorrect.',
        ),
      },
      '403': {
        description: 'Social identity is not linked to this account',
        example: apiErrorExample(
          'IDENTITY_NOT_LINKED',
          'This identity is not linked to your account.',
        ),
      },
    },
  },
  'POST /auth/identities/:provider/link': {
    description: 'Social identity linked to the current user account',
    example: { status: 'LINKED', provider: 'GOOGLE' },
    errors: {
      '403': {
        description: 'Valid LINK reauthenticationToken required',
        example: apiErrorExample(
          'FRESH_REAUTHENTICATION_REQUIRED',
          'Please verify your identity again to continue.',
        ),
      },
      '409': {
        description: 'Identity is already linked to another user',
        example: apiErrorExample(
          'CONFLICT',
          'This provider identity is already linked to another account.',
        ),
      },
    },
  },
  'POST /me/account-deletion': {
    description:
      'Account deletion queued; store trackingToken to poll GET /me/account-deletion',
    example: {
      status: 'PENDING',
      trackingToken: 'del_a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
      expiresIn: 2592000,
      subscriptionCancellation: 'NOT_APPLICABLE',
      managementUrl: null,
      message:
        'Deleting Motion data does not cancel App Store or Google Play subscriptions.',
    },
    errors: {
      '403': {
        description: 'Fresh DELETE reauthenticationToken required',
        example: apiErrorExample(
          'FRESH_REAUTHENTICATION_REQUIRED',
          'Please verify your identity again to continue.',
        ),
      },
    },
  },
  'GET /me/account-deletion': {
    description: 'Current status of an account deletion request',
    example: {
      status: 'COMPLETED',
      requested_at: '2026-12-06T10:00:00.000Z',
      completed_at: ISO_NOW,
    },
    errors: {
      '404': {
        description: 'Invalid or expired X-Deletion-Token',
        example: apiErrorExample('NOT_FOUND', 'Deletion request not found.'),
      },
    },
  },

  // 02. PUBLIC REFERENCE CATALOGS
  'GET /references/onboarding': {
    description: 'All active onboarding lookup options and age policy rules',
    example: {
      primary_goals: [
        { code: 'FAT_LOSS', label: 'Fat Loss' },
        { code: 'STRENGTH_HYPERTROPHY', label: 'Strength & Hypertrophy' },
      ],
      genders: ['MALE', 'FEMALE'],
      fitness_levels: [
        { code: 'BEGINNER', label: 'Beginner' },
        { code: 'INTERMEDIATE', label: 'Intermediate' },
        { code: 'ADVANCED', label: 'Advanced' },
      ],
      training_days_per_week: [
        'SUNDAY',
        'MONDAY',
        'TUESDAY',
        'WEDNESDAY',
        'THURSDAY',
        'FRIDAY',
        'SATURDAY',
      ],
      training_days_per_week_count: [2, 3, 4, 5, 6],
      minimum_age: 18,
      minimum_age_inclusive: false,
      policyStatus: 'CONFIGURED',
    },
  },
  'GET /references/genders': {
    description: 'Active gender lookup values',
    example: {
      items: [
        { code: 'MALE', label: 'Male', display_order: 1 },
        { code: 'FEMALE', label: 'Female', display_order: 2 },
      ],
    },
  },
  'GET /references/primary-goals': {
    description: 'Active primary fitness goal options',
    example: {
      items: [
        { code: 'FAT_LOSS', label: 'Fat Loss', display_order: 1 },
        {
          code: 'STRENGTH_HYPERTROPHY',
          label: 'Strength & Hypertrophy',
          display_order: 2,
        },
      ],
    },
  },
  'GET /references/fitness-levels': {
    description: 'Active fitness level options',
    example: {
      items: [
        { code: 'BEGINNER', label: 'Beginner', display_order: 1 },
        { code: 'INTERMEDIATE', label: 'Intermediate', display_order: 2 },
        { code: 'ADVANCED', label: 'Advanced', display_order: 3 },
      ],
    },
  },
  'GET /references/allergens': {
    description: 'Active allergen taxonomy values',
    example: {
      items: [
        { code: 'PEANUT', label: 'Peanut', display_order: 3 },
        { code: 'DAIRY', label: 'Dairy', display_order: 2 },
      ],
    },
  },
  'GET /references/body-areas': {
    description: 'Active anatomical body areas for injury reporting',
    example: {
      items: [
        {
          code: 'LOWER_BODY',
          label: 'Lower Body',
          parent_code: null,
          display_order: 1,
        },
        {
          code: 'KNEE',
          label: 'Knee',
          parent_code: 'LOWER_BODY',
          display_order: 2,
        },
      ],
    },
  },
  'GET /references/roles': {
    description: 'System roles reference list',
    example: {
      items: [
        { code: 'USER', label: 'User', display_order: 1 },
        { code: 'ADMIN', label: 'Admin', display_order: 2 },
      ],
    },
  },
  'GET /references/food-categories': {
    description:
      'Canonical evidence-based food categories used to classify foods in the nutrition library',
    example: {
      items: [
        {
          code: 'PROTEIN',
          label: 'Proteins',
          label_ar: 'البروتينات',
          display_order: 1,
        },
        {
          code: 'CARBOHYDRATES',
          label: 'Carbohydrates & Grains',
          label_ar: 'الكربوهيدرات والحبوب',
          display_order: 2,
        },
      ],
    },
  },
  'GET /references/foods': {
    description: 'Published foods catalog for dislike selection',
    example: {
      items: [
        {
          id: UUID_1,
          name: 'Grilled Chicken Breast',
          kind: 'FOOD',
          description: 'Lean high-protein poultry.',
        },
      ],
      limit: 50,
      offset: 0,
      contentStatus: 'READY',
    },
  },
  'GET /references/ingredients': {
    description: 'Published nutrition ingredients catalog with allergen codes',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'rolled-oats',
          title: 'Rolled Oats',
          description: 'Whole grain rolled oats.',
          dietary_tags: ['VEGAN', 'HIGH_FIBER'],
          verification_status: 'VERIFIED',
          metadata_version: 1,
          allergen_codes: ['GLUTEN'],
        },
      ],
      total: 1,
      limit: 50,
      offset: 0,
    },
  },
  'GET /references/ingredients/:id': {
    description: 'Single published ingredient details',
    example: {
      item: {
        id: UUID_1,
        slug: 'rolled-oats',
        title: 'Rolled Oats',
        description: 'Whole grain rolled oats.',
        dietary_tags: ['VEGAN', 'HIGH_FIBER'],
        verification_status: 'VERIFIED',
        metadata_version: 1,
        allergen_codes: ['GLUTEN'],
      },
    },
  },
  'GET /references/meal-sections': {
    description: 'Active meal sections (e.g., Breakfast, Lunch, Dinner)',
    example: {
      items: [
        { id: UUID_1, slug: 'breakfast', title: 'Breakfast' },
        { id: UUID_2, slug: 'lunch', title: 'Lunch' },
      ],
    },
  },
  'GET /references/meals': {
    description: 'Published meals catalog',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'chicken-rice-bowl',
          version_id: UUID_2,
          version: 1,
          section_id: UUID_3,
          section_slug: 'lunch',
          title: 'Grilled Chicken & Brown Rice Bowl',
        },
      ],
      limit: 50,
      offset: 0,
    },
  },
  'GET /references/meals/:id': {
    description: 'Single published meal with its exchange items',
    example: {
      item: {
        id: UUID_1,
        slug: 'chicken-rice-bowl',
        version_id: UUID_2,
        version: 1,
        section_id: UUID_3,
        section_slug: 'lunch',
        title: 'Grilled Chicken & Brown Rice Bowl',
        items: [
          {
            position: 1,
            exchange_units: '2.00',
            member_id: UUID_4,
            group_version_id: UUID_2,
            food_version_id: UUID_3,
            portion_g_per_unit: '75.00',
            display_portion: '150 g cooked',
            food_title: 'Roasted Chicken Breast',
            food_description:
              'Skinless roasted chicken breast meat, lean and rich in high-quality protein.',
          },
        ],
      },
    },
  },

  // 03. USER PROFILE, ONBOARDING & SETTINGS
  'GET /me': {
    description:
      'Complete authenticated user profile, injuries, food preferences, latest matching status, and re-onboarding eligibility',
    example: {
      user: {
        id: UUID_1,
        email: 'athlete@example.com',
        verified_at: ISO_NOW,
      },
      profile: PROFILE_EXAMPLE,
      injuries: [INJURY_EXAMPLE],
      injury_revision: 1,
      food_preferences: FOOD_PREFS_EXAMPLE,
      matching: MATCHING_MATCH_EXAMPLE,
      reonboarding: REONBOARDING_STATUS_EXAMPLE,
      subscription: SUBSCRIPTION_SUMMARY_EXAMPLE,
    },
  },
  'PATCH /me': {
    description:
      'Updated user profile. While enrolled in an active program, name, phone, avatar, locale, timezone, weight_kg, target_weight_kg, and swapping training_days_per_week (same weekday count) are editable without triggering AI matching. Program-defining fields (primary_goal, fitness_level, gender, date_of_birth, height_cm, or changing training weekday count) are locked with 409 and require PUT /me/onboarding while eligible.',
    example: PROFILE_EXAMPLE,
    errors: {
      '409': {
        description:
          'Program-defining fields or training weekday count cannot be changed via PATCH /me while enrolled',
        example: apiErrorExample(
          'ONBOARDING_FIELDS_LOCKED',
          'Program-defining profile fields cannot be changed via PATCH /me while enrolled. Use PUT /me/onboarding to re-onboard and update your program.',
          {
            lockedFields: ['primary_goal'],
            reonboarding: REONBOARDING_STATUS_EXAMPLE,
          },
        ),
      },
      '422': {
        description:
          'Lookup value unavailable or user is below minimum age (18+)',
        example: apiErrorExample(
          'PRIMARY_GOAL_NOT_FOUND',
          'Primary goal value is unavailable or inactive.',
          { primary_goal: 'INVALID_GOAL' },
        ),
      },
    },
  },
  'PUT /me/onboarding': {
    description:
      'Saves onboarding profile & food preferences and queues AI program matching. Allowed on initial signup (mode: INITIAL), once within the first 7 days of starting an active program (mode: CORRECTION), or after completing all months of the current program (mode: POST_COMPLETION).',
    example: {
      status: 'COMPLETED',
      mode: 'INITIAL',
      matching: MATCHING_PENDING_EXAMPLE,
    },
    errors: {
      '409': {
        description:
          'Re-onboarding is locked (one-time correction already used or 7-day correction window expired before completing the active program)',
        example: apiErrorExample(
          'REONBOARDING_WINDOW_EXPIRED',
          'Re-onboarding is only allowed within the first 7 days of starting a program, or after completing all months of your current program.',
          {
            ...REONBOARDING_STATUS_EXAMPLE,
            allowed: false,
            reason: null,
            lockedReason: 'CORRECTION_WINDOW_EXPIRED',
            correctionDaysRemaining: 0,
          },
        ),
      },
      '422': {
        description: 'Invalid lookup code, allergen, food ID, or age below 18',
        example: apiErrorExample(
          'AGE_NOT_ELIGIBLE',
          'Users must be older than 18 years.',
        ),
      },
    },
  },
  'GET /me/settings': {
    description: 'User app settings (reminders, theme, quiet hours)',
    example: SETTINGS_EXAMPLE,
  },
  'PATCH /me/settings': {
    description: 'Updated app settings',
    example: SETTINGS_EXAMPLE,
  },
  'GET /me/food-preferences': {
    description: 'Saved allergen codes and disliked food IDs',
    example: FOOD_PREFS_EXAMPLE,
  },
  'PUT /me/food-preferences': {
    description: 'Replaced allergen codes and disliked food IDs',
    example: FOOD_PREFS_EXAMPLE,
    errors: {
      '422': {
        description: 'Unknown allergen code or unavailable food ID',
        example: apiErrorExample(
          'ALLERGEN_CODE_NOT_FOUND',
          'One or more allergen codes are invalid or inactive.',
        ),
      },
    },
  },

  // 04. INJURIES & AI REWRITE
  'GET /me/injuries': {
    description: 'Paginated list of currently active reported injuries',
    example: { items: [INJURY_EXAMPLE], limit: 20, offset: 0 },
  },
  'POST /me/injuries': {
    description:
      'Confirmed active injury saved and injury_revision incremented',
    example: { injury: INJURY_EXAMPLE, injury_revision: 2 },
    errors: {
      '422': {
        description: 'Body area code not found or inactive',
        example: apiErrorExample(
          'INVALID_BODY_AREA',
          'Selected body area is invalid or inactive.',
        ),
      },
    },
  },
  'PATCH /me/injuries/:id': {
    description: 'Active injury updated and injury_revision incremented',
    example: { injury: { ...INJURY_EXAMPLE, version: 2 }, injury_revision: 3 },
    errors: {
      '409': {
        description: 'Removed injuries cannot be modified',
        example: apiErrorExample(
          'INJURY_NOT_ACTIVE',
          'This injury has already been removed.',
        ),
      },
    },
  },
  'DELETE /me/injuries/:id': {
    description:
      'Active injury marked REMOVED; any EXEMPT days in the active unfinished month reopen to SCHEDULED',
    example: { status: 'REMOVED', version: 2, injury_revision: 4 },
    errors: {
      '409': {
        description: 'Injury is already removed',
        example: apiErrorExample(
          'INJURY_NOT_ACTIVE',
          'This injury has already been removed.',
        ),
      },
    },
  },
  'POST /me/injuries/rewrite': {
    description:
      'Preview-only AI rewrite of injury description (not saved until POST /me/injuries)',
    example: {
      description:
        'Left knee discomfort during deep flexion under load; avoid heavy full-depth squats.',
      draftVersion: 1,
      instructionVersion: 'injury-rewrite-v1',
      previewOnly: true,
    },
    errors: {
      '503': {
        description:
          'AI rewrite service not configured or temporarily unavailable',
        example: apiErrorExample(
          'AI_REWRITE_UNAVAILABLE',
          'Injury rewrite service is temporarily unavailable.',
        ),
      },
    },
  },

  // 05. PROGRAM, MATCHING & SCHEDULE
  'GET /me/matching/status': {
    description: 'Latest AI program matching run status and assignment outcome',
    schema: { $ref: '#/components/schemas/MatchingStatusResponse' },
    example: MATCHING_MATCH_EXAMPLE,
    examples: {
      matched: {
        summary: 'Program matched and assigned',
        value: MATCHING_MATCH_EXAMPLE,
      },
      pending: {
        summary: 'Matching queued / in progress',
        value: MATCHING_PENDING_EXAMPLE,
      },
      notStarted: {
        summary: 'Onboarding not completed yet',
        value: { status: 'NOT_STARTED', runId: null },
      },
      stale: {
        summary:
          'Profile changed while matching ran (call POST /me/matching/retry)',
        value: {
          ...MATCHING_PENDING_EXAMPLE,
          status: 'STALE',
          failureCode: 'MATCHING_INPUT_CHANGED',
        },
      },
    },
  },
  'POST /me/matching/retry': {
    description:
      'Queued a fresh AI matching run when eligible (initial onboarding, within the 7-day unused correction window, or after program completion)',
    schema: { $ref: '#/components/schemas/MatchingStatusResponse' },
    example: MATCHING_PENDING_EXAMPLE,
    errors: {
      '409': {
        description: 'Active program is locked against re-matching',
        example: apiErrorExample(
          'PROGRAM_CHANGE_LIMIT_REACHED',
          'You have already used your one-time onboarding correction for this program. Complete all months of your current program to start a new onboarding.',
        ),
      },
    },
  },
  'GET /me/program': {
    description:
      'Active assigned training program (or preparation status if not yet assigned)',
    example: PROGRAM_ASSIGNED_EXAMPLE,
    examples: {
      assigned: {
        summary: 'Active program assigned',
        value: PROGRAM_ASSIGNED_EXAMPLE,
      },
      assignedWithChangeProposal: {
        summary:
          'Active program with a newer matched program proposal ready to accept',
        value: {
          ...PROGRAM_ASSIGNED_EXAMPLE,
          pendingProposal: {
            recommendationRunId: UUID_3,
            programVersionId: UUID_4,
            title: 'Power Build',
          },
        },
      },
      preparing: {
        summary: 'No enrollment yet — matching still processing',
        value: {
          status: 'PREPARING',
          enrollmentId: null,
          recommendationRunId: UUID_3,
          failureCode: null,
          reonboarding: {
            ...REONBOARDING_STATUS_EXAMPLE,
            reason: 'INITIAL',
            totalMonthsCount: 0,
            correctionWindowEndsOn: null,
            correctionDaysRemaining: null,
          },
        },
      },
    },
  },
  'POST /me/program/change/accept': {
    description:
      'Switched active enrollment to the proposed program while preserving past history',
    example: PROGRAM_ASSIGNED_EXAMPLE,
    errors: {
      '409': {
        description: 'Proposal is no longer eligible or already applied',
        example: apiErrorExample(
          'PROGRAM_CHANGE_UNAVAILABLE',
          'This program change proposal is no longer available.',
        ),
      },
    },
  },
  'GET /me/program/months': {
    description:
      'Ordered program months with status (COMPLETED | SCHEDULED | LOCKED), unlockProgress (0..1), and adherence',
    example: {
      items: [
        MONTH_ITEM_EXAMPLE,
        {
          id: UUID_2,
          position: 2,
          title: 'Month 2 - Progressive Overload',
          status: 'LOCKED',
          startsOn: null,
          endsOn: null,
          trainingDayCount: 12,
          completedWorkoutCount: 0,
          exemptDayCount: 0,
          pendingTrainingDayCount: 12,
          unlockProgress: 0,
          exerciseAdherence: null,
        },
      ],
    },
  },
  'GET /me/program/months/:monthId/weeks': {
    description: 'Scheduled 7-day weeks inside an unlocked program month',
    example: {
      items: [
        {
          id: UUID_1,
          position: 1,
          startsOn: '2026-12-01',
          endsOn: '2026-12-07',
        },
        {
          id: UUID_2,
          position: 2,
          startsOn: '2026-12-08',
          endsOn: '2026-12-14',
        },
      ],
    },
  },
  'GET /me/program/weeks/:weekId/days': {
    description:
      'Seven scheduled days in the week with persisted status, UI-ready displayStatus, isDue/isToday/isPast/isFuture, canStartWorkout, and active workout session info',
    schema: { $ref: '#/components/schemas/WeekDaysResponse' },
    example: WEEK_DAYS_RESPONSE_EXAMPLE,
    errors: {
      '400': {
        description: 'Invalid weekId UUID or invalid X-Timezone header',
        example: apiErrorExample(
          'VALIDATION_ERROR',
          'Invalid X-Timezone header; expected an IANA timezone such as Africa/Cairo or Asia/Kuwait.',
          { header: 'X-Timezone', value: '+03:00' },
        ),
      },
      '404': {
        description: 'Week not found or does not belong to an unlocked month',
        example: apiErrorExample(
          'NOT_FOUND',
          'Requested resource was not found.',
        ),
      },
    },
  },
  'GET /me/days/:date': {
    description:
      'Full daily view combining workout exercises (always including metadata and thumbnailUrl, while gating playable video to unblocked due exercises), meal slot overview, workout session, and injury fitting',
    example: {
      id: UUID_3,
      date: TODAY,
      kind: 'TRAINING',
      status: 'SCHEDULED',
      displayStatus: 'DUE_TODAY',
      nutritionTemplateDayId: UUID_2,
      isDue: true,
      isToday: true,
      isPast: false,
      isFuture: false,
      canStartWorkout: true,
      meals: [
        {
          id: UUID_1,
          position: 1,
          mealType: 'BREAKFAST',
          localTime: '08:00:00',
          mealVersionId: UUID_2,
          title: 'Greek Yogurt & Oats',
          scheduledMealId: UUID_4,
          status: 'PENDING',
        },
      ],
      workout: {
        id: UUID_2,
        title: 'Lower Body Strength',
        description: 'Focus on controlled eccentric tempo.',
        exercises: [
          {
            id: UUID_1,
            exerciseRevisionId: UUID_2,
            position: 1,
            setCount: 3,
            repsMin: 10,
            repsMax: 12,
            durationSeconds: null,
            restSeconds: 60,
            title: 'Dumbbell Goblet Squat',
            description: 'Hold dumbbell at chest height and squat to parallel.',
            instructions: ['Keep chest upright', 'Drive knees outward'],
            muscleGroups: ['QUADS', 'GLUTES'],
            equipment: ['DUMBBELL'],
            restrictionStatus: 'NO_IDENTIFIED_CONFLICT',
            thumbnailUrl:
              'https://storage.motionkw.tech/motion-media/library/thumb.webp',
            video: {
              id: UUID_4,
              mime: 'video/mp4',
              size: 4280192,
              status: 'READY',
              title: 'Goblet Squat Demo',
              durationSeconds: 24,
              width: 1080,
              height: 1920,
              thumbnailUrl:
                'https://storage.motionkw.tech/motion-media/library/thumb.webp',
              downloadUrl:
                'https://storage.motionkw.tech/motion-media/library/video.mp4',
              expiresIn: 300,
            },
          },
        ],
      },
      workoutSession: null,
      fitting: { status: 'NOT_REQUIRED', runId: null, failureCode: null },
    },
  },

  // 06. DAILY WORKOUTS & EXERCISE FITTING
  'GET /me/workouts/current': {
    description:
      'Active IN_PROGRESS workout session, or `{ session: null }` when no session is running',
    example: { session: WORKOUT_SESSION_EXAMPLE },
    examples: {
      inProgress: {
        summary: 'Active workout in progress',
        value: { session: WORKOUT_SESSION_EXAMPLE },
      },
      none: {
        summary: 'No active workout session',
        value: { session: null },
      },
    },
  },
  'GET /me/workouts/days/:dayId/fitting': {
    description:
      'Injury exercise fitting result (200 when NOT_REQUIRED/READY/NEEDS_REVIEW/FAILED; 202 when PENDING/RUNNING)',
    schema: { $ref: '#/components/schemas/FittingAssessmentResponse' },
    example: {
      status: 'READY',
      runId: UUID_3,
      decisions: [
        { workoutExerciseId: UUID_1, status: 'NO_IDENTIFIED_CONFLICT' },
        { workoutExerciseId: UUID_2, status: 'BLOCKED' },
      ],
      failureCode: null,
    },
    additionalResponses: {
      '202': {
        description:
          'Fitting assessment has been queued and is running asynchronously',
        schema: { $ref: '#/components/schemas/FittingAssessmentResponse' },
        example: {
          status: 'PENDING',
          runId: UUID_3,
          decisions: [],
          failureCode: null,
        },
      },
    },
    errors: {
      '409': {
        description: 'Scheduled day is in the future (isDue === false)',
        example: apiErrorExample(
          'WORKOUT_DAY_NOT_DUE',
          'Workout fitting is only available once the scheduled day is due.',
        ),
      },
    },
  },
  'POST /me/workouts/days/:dayId/fitting/retry': {
    description: 'Fitting evaluation completed synchronously',
    schema: { $ref: '#/components/schemas/FittingAssessmentResponse' },
    example: {
      status: 'READY',
      runId: UUID_3,
      decisions: [
        {
          workoutExerciseId: UUID_2,
          status: 'NO_IDENTIFIED_CONFLICT',
          reason:
            'No identified conflict with the user’s reported left knee injury.',
        },
      ],
      failureCode: null,
    },
    additionalResponses: {
      '202': {
        description: 'Retry queued asynchronously',
        schema: { $ref: '#/components/schemas/FittingAssessmentResponse' },
        example: {
          status: 'PENDING',
          runId: UUID_3,
          decisions: [],
          failureCode: null,
        },
      },
    },
    errors: {
      '409': {
        description: 'Scheduled day is not due yet',
        example: apiErrorExample(
          'WORKOUT_DAY_NOT_DUE',
          'Workout fitting is only available once the scheduled day is due.',
        ),
      },
    },
  },
  'POST /me/workouts/days/:dayId/start': {
    description:
      'Workout session started (or day marked EXEMPT when all exercises are blocked by injuries)',
    schema: { $ref: '#/components/schemas/WorkoutSessionResponse' },
    example: WORKOUT_SESSION_EXAMPLE,
    examples: {
      started: {
        summary: 'Workout session started',
        value: WORKOUT_SESSION_EXAMPLE,
      },
      exempt: {
        summary:
          'All exercises blocked by active injuries -> day marked EXEMPT',
        value: {
          id: null,
          scheduledDayId: UUID_3,
          status: 'EXEMPT',
          assessmentRunId: UUID_2,
        },
      },
    },
    errors: {
      '409': {
        description:
          'Day not due/unavailable, injury assessment pending, or another workout is already IN_PROGRESS',
        examples: {
          alreadyInProgress: {
            summary: 'Another workout is already in progress',
            value: apiErrorExample(
              'WORKOUT_ALREADY_IN_PROGRESS',
              'Resume or pause the workout already in progress.',
            ),
          },
          assessmentRequired: {
            summary: 'Injury fitting assessment not ready yet',
            value: apiErrorExample(
              'WORKOUT_ASSESSMENT_REQUIRED',
              'Check this day’s exercise assessment before logging your workout.',
              { status: 'PENDING', runId: UUID_3, failureCode: null },
            ),
          },
          dayUnavailable: {
            summary: 'Future day, rest day, or already completed',
            value: apiErrorExample(
              'WORKOUT_DAY_UNAVAILABLE',
              'This workout day is unavailable.',
            ),
          },
        },
      },
    },
  },
  'GET /me/workouts/:sessionId': {
    description:
      'Full workout session with exercises, logged sets, and summary',
    schema: { $ref: '#/components/schemas/WorkoutSessionResponse' },
    example: WORKOUT_SESSION_EXAMPLE,
  },
  'PUT /me/workouts/:sessionId/exercises/:exerciseId/sets/:setNumber': {
    description: 'Set logged/updated; returns refreshed workout session',
    schema: { $ref: '#/components/schemas/WorkoutSessionResponse' },
    example: WORKOUT_SESSION_EXAMPLE,
    errors: {
      '409': {
        description:
          'Session is not IN_PROGRESS or exercise is blocked by injury',
        example: apiErrorExample(
          'WORKOUT_NOT_IN_PROGRESS',
          'This workout session is no longer in progress.',
        ),
      },
    },
  },
  'PUT /me/workouts/:sessionId/exercises/:exerciseId/completion': {
    description:
      'Exercise manually marked completed/incomplete; returns refreshed workout session',
    schema: { $ref: '#/components/schemas/WorkoutSessionResponse' },
    example: WORKOUT_SESSION_EXAMPLE,
  },
  'POST /me/workouts/:sessionId/complete': {
    description:
      'Workout completed (scheduled day status becomes COMPLETED; unlocks next month when all training days are resolved)',
    schema: { $ref: '#/components/schemas/WorkoutSessionResponse' },
    example: {
      ...WORKOUT_SESSION_EXAMPLE,
      status: 'COMPLETED',
      completedAt: ISO_NOW,
      summary: {
        recordedReps: 36,
        completedSets: 3,
        completedExercises: 1,
        isPartial: false,
      },
    },
    errors: {
      '409': {
        description: 'No exercises logged yet or session is not IN_PROGRESS',
        example: apiErrorExample(
          'WORKOUT_INCOMPLETE',
          'Complete at least one exercise before finishing the workout.',
        ),
      },
    },
  },
  'POST /me/workouts/:sessionId/abandon': {
    description: 'Active workout session abandoned (day remains SCHEDULED)',
    schema: { $ref: '#/components/schemas/WorkoutSessionResponse' },
    example: { ...WORKOUT_SESSION_EXAMPLE, status: 'ABANDONED' },
  },

  // 07. DAILY NUTRITION & SWAPS
  'GET /me/nutrition/assignment': {
    description:
      'Active nutrition plan assignment summary (or preparation state)',
    example: {
      status: 'ASSIGNED',
      enrollmentId: UUID_4,
      programVersionId: UUID_2,
      nutritionPlanVersionId: UUID_3,
      programTitle: 'Lean Start',
      durationDays: 28,
      startsOn: '2026-12-01',
      endsOn: '2026-12-28',
      timezone: 'Africa/Cairo',
      localToday: TODAY,
      currentDayNumber: 7,
    },
  },
  'GET /me/nutrition/days/:date': {
    description:
      'All scheduled meals, items, allergen/dislike flags, and macro totals for the date',
    example: {
      id: UUID_1,
      date: TODAY,
      dayNumber: 7,
      enrollmentId: UUID_4,
      nutritionPlanVersionId: UUID_3,
      totals: {
        planned: NUTRIENT_TOTALS_EXAMPLE,
        selected: NUTRIENT_TOTALS_EXAMPLE,
        consumed: {
          energyKcal: 0,
          proteinG: 0,
          carbohydrateG: 0,
          fatG: 0,
          fiberG: 0,
          isPartial: true,
        },
      },
      meals: [PUBLIC_MEAL_EXAMPLE],
    },
    errors: {
      '409': {
        description: 'Requested date is past the end of the nutrition plan',
        example: apiErrorExample(
          'NUTRITION_PLAN_COMPLETED',
          'This nutrition plan has already completed.',
        ),
      },
    },
  },
  'GET /me/meals/:mealId': {
    description: 'Detailed scheduled meal with items and macro totals',
    schema: { $ref: '#/components/schemas/ScheduledMealResponse' },
    example: PUBLIC_MEAL_EXAMPLE,
  },
  'PUT /me/meals/:mealId/completion': {
    description: 'Scheduled meal completion updated',
    schema: { $ref: '#/components/schemas/ScheduledMealResponse' },
    example: {
      ...PUBLIC_MEAL_EXAMPLE,
      status: 'COMPLETED',
      completedAt: ISO_NOW,
    },
  },
  'GET /me/meals/:mealId/alternatives': {
    description:
      'Eligible replacement meals from the same meal section (filtered against user allergens & dislikes)',
    example: {
      status: 'AVAILABLE',
      mealId: UUID_2,
      sectionId: UUID_1,
      items: [
        {
          mealId: UUID_3,
          mealVersionId: UUID_4,
          sectionId: UUID_1,
          title: 'Grilled Salmon & Quinoa Bowl',
          totals: NUTRIENT_TOTALS_EXAMPLE,
          items: [
            {
              position: 1,
              memberId: UUID_1,
              foodId: UUID_2,
              foodVersionId: UUID_2,
              foodTitle: 'Cooked Wild Atlantic Salmon',
              foodDescription:
                'Wild Atlantic salmon cooked with dry heat, rich in protein and omega-3 fatty acids.',
              preparation:
                'Bake or grill skin-side down for 10–12 minutes until flaky.',
              preparationState: 'COOKED',
              prepMinutes: 15,
              exchangeUnits: 2,
              portionGPerUnit: 70,
              portionG: 140,
              displayPortion: '140 g cooked',
              nutrients: SCHEDULED_MEAL_ITEM_EXAMPLE.nutrients,
            },
          ],
        },
      ],
    },
  },
  'POST /me/meals/:mealId/substitutions': {
    description:
      'Scheduled meal replaced with selected same-section alternative',
    schema: { $ref: '#/components/schemas/ScheduledMealResponse' },
    example: {
      ...PUBLIC_MEAL_EXAMPLE,
      selectionVersion: 2,
      version: 2,
      title: 'Grilled Salmon & Quinoa Bowl',
    },
    errors: {
      '409': {
        description:
          'Meal already has completed items or enrollment is inactive',
        example: apiErrorExample(
          'MEAL_ALREADY_STARTED',
          'A meal with completed items cannot be replaced.',
        ),
      },
      '422': {
        description:
          'Alternative meal is unavailable or conflicts with preferences',
        example: apiErrorExample(
          'MEAL_ALTERNATIVE_UNAVAILABLE',
          'The selected meal alternative is unavailable or conflicts with your current preferences.',
        ),
      },
    },
  },
  'PUT /me/meal-items/:itemId/completion': {
    description:
      'Single meal item completion toggled; returns updated parent meal',
    schema: { $ref: '#/components/schemas/ScheduledMealResponse' },
    example: { ...PUBLIC_MEAL_EXAMPLE, status: 'PARTIAL' },
  },
  'GET /me/meal-items/:itemId/alternatives': {
    description:
      'Eligible replacement foods from the same food exchange group with auto-scaled portions',
    example: {
      status: 'AVAILABLE',
      itemId: UUID_3,
      groupVersionId: UUID_2,
      items: [
        {
          memberId: UUID_4,
          groupVersionId: UUID_2,
          foodId: UUID_1,
          foodVersionId: UUID_1,
          foodTitle: 'Canned Light Tuna',
          foodDescription:
            'Light tuna packed in water without added salt, drained and ready to eat.',
          preparation:
            'Open the can and drain the water thoroughly before serving.',
          preparationState: 'READY_TO_EAT',
          prepMinutes: 0,
          exchangeUnits: 2,
          portionGPerUnit: 70,
          portionG: 140,
          displayPortion: '140 g cooked',
          nutrients: SCHEDULED_MEAL_ITEM_EXAMPLE.nutrients,
        },
      ],
    },
  },
  'POST /me/meal-items/:itemId/substitutions': {
    description:
      'Single meal item swapped; returns updated parent meal with recalculated macros',
    schema: { $ref: '#/components/schemas/ScheduledMealResponse' },
    example: { ...PUBLIC_MEAL_EXAMPLE, version: 2 },
    errors: {
      '409': {
        description: 'Completed or superseded meal items cannot be swapped',
        example: apiErrorExample(
          'MEAL_ITEM_ALREADY_COMPLETED',
          'Completed meal items cannot be replaced.',
        ),
      },
      '422': {
        description:
          'Selected food alternative is unavailable or conflicts with preferences',
        example: apiErrorExample(
          'MEAL_ALTERNATIVE_UNAVAILABLE',
          'The selected food alternative is unavailable or conflicts with your current preferences.',
        ),
      },
    },
  },

  // 08. DAILY ACTIVITY (WATER & STEPS)
  'GET /me/activity/daily': {
    description:
      'Daily water intake logs and step progress for `date` (defaults to today in effective timezone; steps automatically start at 0 each new local day)',
    schema: { $ref: '#/components/schemas/DailyActivityResponse' },
    example: DAILY_ACTIVITY_EXAMPLE,
    errors: {
      '400': {
        description: 'Invalid date format or invalid X-Timezone header',
        example: apiErrorExample(
          'VALIDATION_ERROR',
          'Invalid X-Timezone header; expected an IANA timezone such as Africa/Cairo or Asia/Kuwait.',
          { header: 'X-Timezone', value: '+02:00' },
        ),
      },
      '422': {
        description:
          'Requested date is ahead of serverToday in the user timezone (check `details.timezone` and `details.serverToday` or send `X-Timezone`)',
        example: apiErrorExample(
          'ACTIVITY_DATE_IN_FUTURE',
          'Activity date cannot be in the future.',
          {
            requestedDate: '2026-12-08',
            serverToday: TODAY,
            timezone: 'UTC',
          },
        ),
      },
    },
  },
  'POST /me/activity/water': {
    description: 'Water intake entry logged for today in effective timezone',
    example: {
      id: UUID_1,
      date: TODAY,
      milliliters: 250,
      createdAt: ISO_NOW,
    },
  },
  'DELETE /me/activity/water/:id': {
    description: 'Water log entry deleted',
    example: { id: UUID_1 },
  },
  'PUT /me/activity/steps': {
    description:
      'Saved absolute step count and/or manual completion flag for `date` (defaults to today in effective timezone)',
    schema: { $ref: '#/components/schemas/StepsUpdateResponse' },
    example: STEPS_UPDATE_EXAMPLE,
    errors: {
      '422': {
        description:
          'Provided date is in the future relative to effective timezone',
        example: apiErrorExample(
          'ACTIVITY_DATE_IN_FUTURE',
          'Activity date cannot be in the future.',
          {
            requestedDate: '2026-12-08',
            serverToday: TODAY,
            timezone: 'UTC',
          },
        ),
      },
    },
  },
  'PUT /me/activity/goals': {
    description:
      'Updated daily water (ml) and step goals (null resets to defaults 2500 / 10000)',
    example: { waterGoalMl: 3000, stepsGoal: 10000 },
  },

  // 09. HOME DASHBOARD, PROGRESS & CHECK-INS
  'GET /me/dashboard': {
    description:
      'Unified Home screen snapshot for `date` (defaults to today in effective timezone)',
    example: {
      date: TODAY,
      profile: {
        name: 'Omar Hassan',
        gender: 'MALE',
        heightCm: 178,
        weightKg: 84.5,
        targetWeightKg: 76,
        primaryGoal: 'FAT_LOSS',
        fitnessLevel: 'INTERMEDIATE',
        trainingWeekdays: ['SUNDAY', 'TUESDAY', 'THURSDAY'],
        timezone: 'Africa/Cairo',
      },
      program: PROGRAM_ASSIGNED_EXAMPLE,
      currentMonth: MONTH_ITEM_EXAMPLE,
      todayWorkout: {
        scheduledDayId: UUID_3,
        date: TODAY,
        kind: 'TRAINING',
        status: 'SCHEDULED',
        displayStatus: 'DUE_TODAY',
        workoutTitle: 'Lower Body Strength',
        sessionId: null,
        sessionStatus: null,
        isDue: true,
        isToday: true,
        isPast: false,
        isFuture: false,
        canStartWorkout: true,
      },
      todayNutrition: {
        id: UUID_1,
        date: TODAY,
        dayNumber: 7,
        mealCount: 3,
        completedMealCount: 1,
        totals: {
          planned: NUTRIENT_TOTALS_EXAMPLE,
          selected: NUTRIENT_TOTALS_EXAMPLE,
          consumed: NUTRIENT_TOTALS_EXAMPLE,
        },
      },
      activity: DAILY_ACTIVITY_EXAMPLE,
      checkInStatus: CHECKIN_STATUS_EXAMPLE,
      unreadNotificationsCount: 2,
      subscription: SUBSCRIPTION_SUMMARY_EXAMPLE,
    },
  },
  'GET /me/progress': {
    description:
      'Multi-day progress aggregation over `from..to` (default last 28 days, max 93 days). Note: `activity.totalSteps` is a cumulative sum across the range, NOT today’s step count.',
    example: {
      from: '2026-11-10',
      to: TODAY,
      workouts: {
        scheduledTrainingDays: 12,
        completedWorkouts: 9,
        exemptDays: 0,
        completedSets: 108,
        recordedReps: 1120,
        adherence: 0.75,
      },
      nutrition: { trackedDays: 20, totalMeals: 60, completedMeals: 52 },
      activity: {
        waterGoalMl: 2500,
        stepsGoal: 10000,
        totalWaterMl: 48500,
        waterGoalReachedDays: 16,
        totalSteps: 192400,
        stepsGoalReachedDays: 14,
      },
      measurements: { heightCm: 178, weightKg: 84.5, targetWeightKg: 76 },
      weightHistory: WEIGHT_HISTORY_EXAMPLE,
      checkInStatus: CHECKIN_STATUS_EXAMPLE,
    },
    errors: {
      '422': {
        description: 'from > to or range exceeds 93 days',
        example: apiErrorExample(
          'DATE_RANGE_TOO_LARGE',
          'Progress queries are bounded to at most 93 days.',
        ),
      },
    },
  },
  'GET /me/weight-history': {
    description: 'Chronological weight history entries and net change summary',
    example: WEIGHT_HISTORY_EXAMPLE,
    errors: {
      '422': {
        description: 'from > to or range exceeds 366 days',
        example: apiErrorExample(
          'INVALID_DATE_RANGE',
          'The start date must not be after the end date.',
        ),
      },
    },
  },
  'GET /me/check-ins': {
    description: 'Check-in due status and paginated historical check-ins',
    example: {
      ...CHECKIN_STATUS_EXAMPLE,
      items: [CHECKIN_ITEM_EXAMPLE],
      limit: 30,
      offset: 0,
    },
  },
  'POST /me/check-ins': {
    description:
      'Check-in saved, profile weight updated, automated coaching summary generated, and next check-in scheduled (+3 days)',
    example: {
      ...CHECKIN_ITEM_EXAMPLE,
      status: 'UPCOMING',
      daysUntilDue: 3,
    },
    errors: {
      '402': {
        description:
          'Active 7-day free trial or Motion Premium subscription required',
      },
      '409': {
        description: 'A check-in was already submitted today',
        example: apiErrorExample(
          'CHECK_IN_ALREADY_SUBMITTED',
          'You have already submitted a check-in today.',
        ),
      },
    },
  },

  // 10. NOTIFICATIONS, PUSH TOKENS & WATER REMINDERS
  'GET /me/notifications': {
    description: 'Paginated in-app notifications inbox with total unreadCount',
    example: {
      items: [NOTIFICATION_EXAMPLE],
      unreadCount: 1,
      limit: 30,
      offset: 0,
    },
  },
  'PUT /me/notifications/:id/read': {
    description: 'Notification marked as read',
    example: { ...NOTIFICATION_EXAMPLE, readAt: ISO_NOW },
  },
  'POST /me/notifications/read-all': {
    description: 'All unread notifications marked as read',
    example: { updatedCount: 3, unreadCount: 0 },
  },
  'GET /me/water-reminders': {
    description:
      'Current hydration reminder schedule and next scheduled reminder time',
    example: WATER_REMINDERS_EXAMPLE,
  },
  'PUT /me/water-reminders': {
    description: 'Updated hydration reminder schedule',
    example: WATER_REMINDERS_EXAMPLE,
    errors: {
      '422': {
        description: 'windowStart must be earlier than windowEnd',
        example: apiErrorExample(
          'INVALID_REMINDER_WINDOW',
          'Water reminder start time must be earlier than end time.',
        ),
      },
    },
  },
  'PUT /me/push-tokens': {
    description: 'Device push token registered or refreshed',
    example: {
      id: UUID_1,
      platform: 'ANDROID',
      deviceId: 'pixel-9-pro',
      appVersion: '1.4.0',
      locale: 'ar',
      lastSeenAt: ISO_NOW,
      createdAt: ISO_NOW,
      updatedAt: ISO_NOW,
      pushConfigured: true,
    },
  },
  'DELETE /me/push-tokens': {
    description: 'Push token unregistered from current user',
    example: { removed: true },
  },

  // 11. FAQ, LEGAL & CUSTOMER MEDIA
  'GET /faq': {
    description:
      'Active bilingual FAQ entries (with localized question/answer fields)',
    example: {
      items: [
        {
          id: UUID_1,
          category: 'workouts',
          locale: 'en',
          question: FAQ_ADMIN_ITEM_EXAMPLE.questionEn,
          answer: FAQ_ADMIN_ITEM_EXAMPLE.answerEn,
          questionAr: FAQ_ADMIN_ITEM_EXAMPLE.questionAr,
          answerAr: FAQ_ADMIN_ITEM_EXAMPLE.answerAr,
          questionEn: FAQ_ADMIN_ITEM_EXAMPLE.questionEn,
          answerEn: FAQ_ADMIN_ITEM_EXAMPLE.answerEn,
          displayOrder: 1,
        },
      ],
    },
  },
  'GET /legal/terms': {
    description: 'Active Terms of Service document for the requested locale',
    example: {
      id: UUID_1,
      type: 'TERMS',
      version: '1.0.0',
      locale: 'en',
      title: 'Terms of Service',
      content: 'By using Motion Fitness Platform you agree to these terms...',
      publishedAt: ISO_NOW,
    },
  },
  'GET /legal/privacy': {
    description: 'Active Privacy Policy document for the requested locale',
    example: {
      id: UUID_2,
      type: 'PRIVACY',
      version: '1.0.0',
      locale: 'en',
      title: 'Privacy Policy',
      content: 'Motion Fitness Platform respects your privacy...',
      publishedAt: ISO_NOW,
    },
  },
  'GET /me/legal-acceptances': {
    description:
      'Recorded legal acceptances and acceptance status for all active documents',
    example: {
      items: [
        {
          id: UUID_3,
          documentId: UUID_1,
          type: 'TERMS',
          version: '1.0.0',
          locale: 'en',
          title: 'Terms of Service',
          active: true,
          acceptedAt: ISO_NOW,
        },
      ],
      activeDocuments: [
        {
          id: UUID_1,
          type: 'TERMS',
          version: '1.0.0',
          locale: 'en',
          title: 'Terms of Service',
          publishedAt: ISO_NOW,
          accepted: true,
          acceptedAt: ISO_NOW,
        },
      ],
    },
  },
  'POST /me/legal-acceptances': {
    description:
      'Acceptance recorded idempotently for the given legal document',
    example: {
      id: UUID_3,
      documentId: UUID_1,
      type: 'TERMS',
      version: '1.0.0',
      locale: 'en',
      title: 'Terms of Service',
      acceptedAt: ISO_NOW,
    },
  },
  'POST /media/upload-intents': {
    description:
      'Presigned PUT upload URL and required headers for direct-to-S3 avatar upload',
    example: {
      id: UUID_1,
      uploadUrl:
        'https://storage.motionkw.tech/motion-media/uploads/avatar?X-Amz-Signature=...',
      method: 'PUT',
      headers: { 'Content-Type': 'image/webp', 'Content-Length': '124000' },
      expiresIn: 300,
    },
    errors: {
      '503': {
        description: 'Object storage is not configured',
        example: apiErrorExample(
          'STORAGE_NOT_CONFIGURED',
          'Object storage is not configured on this server.',
        ),
      },
    },
  },
  'POST /media/:id/finalize': {
    description:
      'Uploaded avatar verified, optimized to WebP, and marked READY (pass `id` to PATCH /me avatar_media_id)',
    example: {
      id: UUID_1,
      status: 'READY',
      mime: 'image/webp',
      size: 48120,
      originalSize: 124000,
      width: 512,
      height: 512,
    },
    errors: {
      '422': {
        description: 'Upload missing in storage, wrong size/MIME, or too large',
        example: apiErrorExample(
          'UPLOAD_NOT_FOUND',
          'Uploaded file was not found in storage.',
        ),
      },
    },
  },
  'GET /media/:id': {
    description: 'Avatar metadata and presigned downloadUrl when READY',
    example: {
      id: UUID_1,
      mime: 'image/webp',
      size: 48120,
      status: 'READY',
      downloadUrl:
        'https://storage.motionkw.tech/motion-media/avatars/avatar.webp?X-Amz-Signature=...',
      expiresIn: 300,
    },
  },
  'GET /health': {
    description: 'Process liveness indicator',
    example: {
      status: 'ok',
      version: '0.4.0',
      uptimeSeconds: 84210,
      startedAt: ISO_NOW,
    },
  },
  'GET /health/ready': {
    description: 'Database, migration, and backing dependency readiness status',
    example: {
      status: 'ready',
      uptimeSeconds: 84210,
      startedAt: ISO_NOW,
      databaseLatencyMs: 3,
      dependencies: {
        database: 'CONNECTED',
        email: 'CONFIGURED_UNVERIFIED',
        aiRewrite: 'CONFIGURED_UNVERIFIED',
        aiMatching: 'CONFIGURED_UNVERIFIED',
        aiFitting: 'CONFIGURED_UNVERIFIED',
      },
    },
    errors: {
      '503': {
        description: 'Database unreachable or pending migrations exist',
        example: apiErrorExample('NOT_READY', 'Service is not ready.'),
      },
    },
  },

  // =========================================================================
  // ADMIN ROUTES (97–172)
  // =========================================================================
  'GET /admin/analytics/overview': {
    description:
      'Platform KPIs, Gemini AI token/cost analytics, Hostinger VPS health, and 24h uptime checks',
    example: {
      periodDays: 30,
      platform: {
        totalUsers: 120,
        activeUsers: 118,
        onboardedUsers: 96,
        activeEnrollments: 84,
        publishedPrograms: 8,
        completedWorkouts: 612,
        completedMeals: 1840,
        checkIns: 215,
      },
      geminiUsage: {
        summary: {
          totalRequests: 340,
          succeededRequests: 336,
          failedRequests: 4,
          failedLast24h: 0,
          latestCallFailed: false,
          successRate: 98.82,
          errorRatePct: 1.18,
          totalInputTokens: 412000,
          totalOutputTokens: 86000,
          totalTokens: 498000,
          estimatedCostUsd: 0.1942,
          projectedMonthlyCostUsd: 0.1942,
          avgLatencyMs: 1180,
          p95LatencyMs: 2450,
        },
        byOperation: [
          {
            operation: 'PROGRAM_MATCHING',
            requests: 120,
            succeeded: 119,
            failed: 1,
            inputTokens: 180000,
            outputTokens: 32000,
            totalTokens: 212000,
            estimatedCostUsd: 0.081,
            avgLatencyMs: 1240,
          },
        ],
        dailySeries: [
          {
            date: TODAY,
            requests: 14,
            failed: 0,
            inputTokens: 16200,
            outputTokens: 3100,
            totalTokens: 19300,
            estimatedCostUsd: 0.0074,
          },
        ],
        recentCalls: [
          {
            id: UUID_1,
            operation: 'PROGRAM_MATCHING',
            model: 'google/gemini-3.5-flash-lite',
            status: 'SUCCEEDED',
            inputTokens: 1200,
            outputTokens: 240,
            totalTokens: 1440,
            estimatedCostUsd: 0.0005,
            latencyMs: 980,
            failureCode: null,
            createdAt: ISO_NOW,
          },
        ],
      },
      uptime: {
        apiUptimeSeconds: 84210,
        startedAt: ISO_NOW,
        memoryRssMb: 184.2,
        nodeVersion: 'v22.14.0',
        hostinger: {
          status: 'UP',
          storageStatus: 'UP',
          storageLatencyMs: 18,
          vpsUptimeSeconds: 612400,
          cpuCount: 2,
          totalMemoryGb: 8,
          renewal: {
            source: 'date',
            nextRenewalDate: '2027-01-15',
            daysRemaining: 39,
            autoRenew: true,
            planName: 'KVM 2',
          },
        },
        liveStatus: {
          database: { ok: true, latencyMs: 3 },
          aiService: {
            status: 'UP',
            latencyMs: 42,
            model: 'google/gemini-3.5-flash-lite',
            uptimeSeconds: 84190,
          },
          apiUptimeSeconds: 84210,
          checkedAt: ISO_NOW,
        },
        availability24h: {
          totalChecks: 24,
          databaseUptimePct: 100,
          aiServiceUptimePct: 100,
          avgDatabaseLatencyMs: 3,
          avgAiLatencyMs: 45,
        },
        recentChecks: [
          {
            id: UUID_1,
            databaseOk: true,
            databaseLatencyMs: 3,
            aiServiceStatus: 'UP',
            aiServiceLatencyMs: 42,
            apiUptimeSeconds: 84210,
            checkedAt: ISO_NOW,
          },
        ],
        integrations: {
          hostinger: 'UP',
          database: 'CONNECTED',
          geminiAi: 'UP',
          email: 'CONFIGURED (RESEND)',
          s3Storage: 'UP',
          fcmPush: 'CONFIGURED',
          googleOAuth: 'CONFIGURED',
          appleOAuth: 'NOT_CONFIGURED',
          accountDeletionRetention: 'APPROVED',
        },
      },
    },
  },
  'POST /admin/analytics/uptime-check': {
    description: 'Live health probe executed and recorded',
    example: {
      id: UUID_1,
      database: { ok: true, latencyMs: 3 },
      aiService: {
        status: 'UP',
        latencyMs: 41,
        model: 'google/gemini-3.5-flash-lite',
        uptimeSeconds: 84200,
      },
      apiUptimeSeconds: 84215,
      checkedAt: ISO_NOW,
    },
  },

  // ADMIN PROGRAMS
  'GET /admin/programs': {
    description:
      'Paginated list of programs with version counts and outdated reference counters',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'fat-loss-foundation-3d',
          archived: false,
          version_id: UUID_2,
          version: 1,
          revision: 1,
          status: 'PUBLISHED',
          title: 'Lean Start',
          primary_goal: 'FAT_LOSS',
          supported_goals: ['FAT_LOSS'],
          ideal_level: 'BEGINNER',
          supported_levels: ['BEGINNER', 'INTERMEDIATE'],
          training_days_per_week: 3,
          created_at: ISO_NOW,
          month_count: 2,
          version_count: 1,
          superseded_version_count: 0,
          outdated_ref_count: 0,
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
    },
  },
  'POST /admin/programs': {
    description: 'Draft program created with paired draft nutrition schedule',
    example: { ...PROGRAM_DETAIL_EXAMPLE, status: 'DRAFT' },
  },
  'GET /admin/programs/:id': {
    description:
      'Complete program details including all versions, safe-deletion eligibility countdown, outdated references, hints, and full month/week/day schedule',
    example: PROGRAM_DETAIL_EXAMPLE,
  },
  'PATCH /admin/programs/:id': {
    description:
      'Draft program updated (or new draft version forked if latest version was already PUBLISHED)',
    example: PROGRAM_DETAIL_EXAMPLE,
  },
  'POST /admin/programs/:id/publish': {
    description:
      'Draft program and paired nutrition schedule published atomically',
    example: PROGRAM_DETAIL_EXAMPLE,
    errors: {
      '409': {
        description: 'Already published or nutrition version pair invalid',
        example: apiErrorExample(
          'ALREADY_PUBLISHED',
          'This version is already published.',
        ),
      },
      '422': {
        description:
          'Schedule incomplete, unpublished exercises/meals, or missing approved hint',
        example: apiErrorExample(
          'PROGRAM_HINT_APPROVAL_REQUIRED',
          'Approve the program matching hint before publishing.',
        ),
      },
    },
  },
  'DELETE /admin/programs/:id': {
    description:
      'Program archived (hidden from new enrollments; existing trainees keep access)',
    example: { ...PROGRAM_DETAIL_EXAMPLE, archived: true },
  },
  'DELETE /admin/programs/:id/permanent': {
    description:
      'Archived program deleted once no active enrollments remain (HARD if never enrolled, SOFT if historical enrollments exist)',
    example: { id: UUID_1, deleted: true, deletionMode: 'HARD' },
    errors: {
      '409': {
        description:
          'Program must be archived first, or active trainees are still enrolled',
        examples: {
          mustArchive: {
            summary: 'Live published program must be archived first',
            value: apiErrorExample(
              'PROGRAM_MUST_BE_ARCHIVED',
              'Archive a published program before deleting it or its active published version.',
            ),
          },
          activeUsers: {
            summary:
              'Active trainees enrolled (includes earliestDeletableOn & daysRemaining)',
            value: apiErrorExample(
              'PROGRAM_IN_USE',
              'This program still has active enrolled users and cannot be deleted yet.',
              {
                activeEnrollments: 2,
                totalEnrollments: 4,
                latestEnrollmentStartsOn: '2026-12-01',
                latestEnrollmentEndsOn: '2026-12-28',
                earliestDeletableOn: '2026-12-29',
                daysRemaining: 22,
              },
            ),
          },
        },
      },
    },
  },
  'DELETE /admin/programs/:id/versions/:versionId': {
    description:
      'Specific program version deleted (HARD or SOFT based on historical enrollments)',
    schema: { $ref: '#/components/schemas/VersionDeleteResponse' },
    example: {
      id: UUID_1,
      versionId: UUID_2,
      version: 1,
      deleted: true,
      deletionMode: 'HARD',
      deletedProgram: false,
      remainingVersions: 1,
    },
    errors: {
      '409': {
        description:
          'Version requires archiving or still has active enrollments',
        example: apiErrorExample(
          'PROGRAM_VERSION_IN_USE',
          'This program version still has active enrolled users.',
          {
            activeEnrollments: 1,
            earliestDeletableOn: '2026-12-29',
            daysRemaining: 22,
          },
        ),
      },
    },
  },
  'PUT /admin/programs/:id/hint': {
    description: 'Single approved matching hint saved for the program version',
    example: PROGRAM_DETAIL_EXAMPLE.hints[0],
  },
  'DELETE /admin/programs/:id/hint': {
    description: 'Program matching hint cleared',
    example: { programId: UUID_1, programVersionId: UUID_2, cleared: true },
  },
  'POST /admin/programs/:id/hints': {
    description: 'Draft matching hint created',
    example: {
      ...PROGRAM_DETAIL_EXAMPLE.hints[0],
      status: 'DRAFT',
      approved_by: null,
      approved_at: null,
    },
  },
  'POST /admin/programs/:id/hints/rewrite': {
    description: 'Preview-only AI rewrite of program matching hints',
    example: {
      originalText: 'Best for beginners 3 days/week.',
      rewrittenText:
        'Designed for beginners training 3 days per week focused on fat loss.',
      structuredHints: {
        summary: '3-day beginner fat-loss program.',
        intendedAudience: 'Beginners aiming for sustainable fat loss.',
        suitabilityNotes: ['Low joint impact'],
        ambiguities: [],
        unsupportedClaims: [],
      },
      conflicts: [],
      improvements: ['Clarified goal alignment'],
      modelVersion: 'google/gemini-3.5-flash-lite',
      instructionVersion: 'program-hints-rewrite-v1',
      previewOnly: true,
    },
  },
  'POST /admin/programs/:id/hints/:hintId/approve': {
    description: 'Draft matching hint approved',
    example: PROGRAM_DETAIL_EXAMPLE.hints[0],
  },

  // ADMIN CONTENT (EXERCISES & FOODS)
  'GET /admin/:kind': {
    description:
      'Paginated list of exercises or foods with version counts (`summary` included for exercises)',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'goblet-squat',
          archived: false,
          deleted_at: null,
          version_id: UUID_2,
          version: 1,
          revision: 1,
          status: 'PUBLISHED',
          content: {
            title: 'Dumbbell Goblet Squat',
            muscleGroups: ['QUADS', 'GLUTES'],
            equipment: ['DUMBBELL'],
          },
          version_count: 1,
          superseded_version_count: 0,
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
      summary: { totalActive: 1, withVideo: 1, withoutVideo: 0 },
    },
  },
  'POST /admin/:kind': {
    description:
      'Exercise draft created (status: DRAFT) or food created and auto-published (status: PUBLISHED)',
    example: {
      id: UUID_2,
      exercise_id: UUID_1,
      version: 1,
      revision: 1,
      status: 'DRAFT',
      content: { title: 'Dumbbell Goblet Squat' },
      media_id: UUID_3,
      deleted_at: null,
    },
  },
  'GET /admin/:kind/:id': {
    description:
      'Item details with all versions, safe-deletion metadata, active enrollment countdowns, and parent content references',
    example: {
      id: UUID_1,
      slug: 'goblet-squat',
      archived: false,
      deleted_at: null,
      versions: [
        {
          id: UUID_2,
          exercise_id: UUID_1,
          version: 1,
          revision: 1,
          status: 'PUBLISHED',
          content: { title: 'Dumbbell Goblet Squat' },
          media_id: UUID_3,
          deleted_at: null,
          ...VERSION_LIFECYCLE_EXAMPLE,
        },
      ],
    },
  },
  'PATCH /admin/:kind/:id': {
    description:
      'Exercise draft updated (new DRAFT version if latest was PUBLISHED) or new auto-published food version created',
    example: {
      id: UUID_2,
      exercise_id: UUID_1,
      version: 2,
      revision: 1,
      status: 'DRAFT',
      content: { title: 'Dumbbell Goblet Squat (Updated)' },
      media_id: UUID_3,
      deleted_at: null,
    },
  },
  'POST /admin/:kind/:id/publish': {
    description: 'Draft exercise or food version published',
    example: {
      id: UUID_2,
      exercise_id: UUID_1,
      version: 2,
      revision: 1,
      status: 'PUBLISHED',
      content: { title: 'Dumbbell Goblet Squat (Updated)' },
      media_id: UUID_3,
      deleted_at: null,
    },
  },
  'DELETE /admin/:kind/:id': {
    description: 'Exercise or food archived',
    example: { id: UUID_1, archived: true },
  },
  'DELETE /admin/:kind/:id/versions/:versionId': {
    description:
      'Exercise or food version safely deleted (HARD when unreferenced, SOFT when referenced by historical records)',
    schema: { $ref: '#/components/schemas/VersionDeleteResponse' },
    example: {
      id: UUID_1,
      versionId: UUID_2,
      version: 1,
      deleted: true,
      deletionMode: 'HARD',
      deletedItem: false,
      remainingVersions: 1,
    },
    errors: {
      '409': {
        description:
          'Version requires archive, is used by active enrollments, or is referenced by active content',
        example: apiErrorExample(
          'CONTENT_VERSION_IN_USE',
          'This version is currently in use and cannot be deleted yet.',
          {
            blockReason: 'ACTIVE_ENROLLMENTS',
            activeEnrollments: 1,
            earliestDeletableOn: '2026-12-29',
            daysRemaining: 22,
            referencedByCount: 0,
            referencedBy: [],
          },
        ),
      },
    },
  },

  // ADMIN INGREDIENTS
  'GET /admin/ingredients': {
    description:
      'Paginated list of nutrition ingredients with allergen codes and display labels',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'rolled-oats',
          title: 'Rolled Oats',
          dietary_tags: ['VEGAN'],
          verification_status: 'VERIFIED',
          metadata_version: 1,
          archived: false,
          description: 'Whole grain rolled oats.',
          allergen_codes: ['GLUTEN'],
          allergen_labels: ['Gluten'],
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
    },
  },
  'POST /admin/ingredients': {
    description: 'Ingredient created',
    example: {
      id: UUID_1,
      slug: 'rolled-oats',
      title: 'Rolled Oats',
      dietary_tags: ['VEGAN'],
      verification_status: 'VERIFIED',
      metadata_version: 1,
      archived: false,
      description: null,
    },
  },
  'GET /admin/ingredients/:id': {
    description: 'Single ingredient with allergen codes and display labels',
    example: {
      id: UUID_1,
      slug: 'rolled-oats',
      title: 'Rolled Oats',
      dietary_tags: ['VEGAN'],
      verification_status: 'VERIFIED',
      metadata_version: 1,
      archived: false,
      description: 'Whole grain rolled oats.',
      allergen_codes: ['GLUTEN'],
      allergen_labels: ['Gluten'],
    },
  },
  'PATCH /admin/ingredients/:id': {
    description: 'Ingredient updated',
    example: {
      id: UUID_1,
      slug: 'rolled-oats',
      title: 'Organic Rolled Oats',
      dietary_tags: ['VEGAN'],
      verification_status: 'VERIFIED',
      metadata_version: 2,
      archived: false,
      description: 'Whole grain organic rolled oats.',
    },
  },
  'DELETE /admin/ingredients/:id': {
    description:
      'Ingredient safely deleted (HARD when unreferenced, SOFT if referenced only by retired food history; blocked with 409 INGREDIENT_IN_USE if referenced by active foods)',
    example: {
      id: UUID_1,
      deleted: true,
      deletionMode: 'HARD',
    },
    errors: {
      '409': {
        description: 'Ingredient is still used by one or more foods',
        example: apiErrorExample(
          'INGREDIENT_IN_USE',
          'This ingredient is currently used by one or more foods and cannot be deleted.',
          { foodsCount: 1 },
        ),
      },
    },
  },

  // ADMIN FOOD SECTIONS & EXCHANGE MEMBERS
  'GET /admin/food-sections': {
    description: 'Paginated list of food exchange sections',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'lean-proteins',
          archived: false,
          deleted_at: null,
          version_id: UUID_2,
          version: 1,
          revision: 1,
          title: 'Lean Proteins',
          status: 'PUBLISHED',
          member_count: 4,
          version_count: 1,
          superseded_version_count: 0,
          outdated_ref_count: 0,
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
    },
  },
  'POST /admin/food-sections': {
    description: 'Draft food exchange section created',
    example: {
      id: UUID_1,
      slug: 'lean-proteins',
      archived: false,
      deleted_at: null,
      version_id: UUID_2,
      version: 1,
      revision: 1,
      title: 'Lean Proteins',
      status: 'DRAFT',
    },
  },
  'GET /admin/food-sections/:id': {
    description:
      'Food section with versions, members, safe-deletion metadata, and outdated food refs',
    example: {
      id: UUID_1,
      slug: 'lean-proteins',
      archived: false,
      deleted_at: null,
      versions: [
        {
          id: UUID_2,
          group_id: UUID_1,
          version: 1,
          revision: 1,
          title: 'Lean Proteins',
          status: 'PUBLISHED',
          deleted_at: null,
          ...VERSION_LIFECYCLE_EXAMPLE,
          requires_archive: false,
          can_delete: true,
          block_reason: null,
          members: [
            {
              id: UUID_3,
              group_version_id: UUID_2,
              food_version_id: UUID_4,
              portion_g_per_unit: '75.00',
              display_portion: '75 g cooked',
              food_id: UUID_4,
              food_version: 1,
              food_status: 'PUBLISHED',
              food_title: 'Grilled Chicken Breast',
            },
          ],
        },
      ],
      outdated_references: [],
    },
  },
  'PATCH /admin/food-sections/:id': {
    description: 'Food section draft updated (or new draft version created)',
    example: {
      id: UUID_2,
      group_id: UUID_1,
      version: 2,
      revision: 1,
      title: 'Lean Proteins',
      status: 'DRAFT',
      deleted_at: null,
    },
  },
  'POST /admin/food-sections/:id/publish': {
    description:
      'Food exchange section published (requires at least 2 published foods)',
    example: {
      id: UUID_2,
      group_id: UUID_1,
      version: 2,
      revision: 1,
      title: 'Lean Proteins',
      status: 'PUBLISHED',
      deleted_at: null,
    },
    errors: {
      '422': {
        description:
          'Section needs >= 2 alternatives or contains unpublished food',
        example: apiErrorExample(
          'FOOD_SECTION_NEEDS_ALTERNATIVES',
          'Publish a food section only after adding at least two alternatives.',
        ),
      },
    },
  },
  'DELETE /admin/food-sections/:id': {
    description: 'Food exchange section archived',
    example: { id: UUID_1, archived: true },
  },
  'DELETE /admin/food-sections/:id/versions/:versionId': {
    description: 'Food exchange section version deleted (HARD or SOFT)',
    schema: { $ref: '#/components/schemas/VersionDeleteResponse' },
    example: {
      id: UUID_1,
      versionId: UUID_2,
      version: 1,
      deleted: true,
      deletionMode: 'HARD',
      deletedItem: false,
      remainingVersions: 1,
    },
  },
  'GET /admin/food-exchange-members': {
    description:
      'Flattened list of food exchange members across sections (used by meal builder)',
    example: {
      items: [
        {
          id: UUID_3,
          group_id: UUID_1,
          group_archived: false,
          group_version_id: UUID_2,
          group_version: 1,
          group_title: 'Lean Proteins',
          group_status: 'PUBLISHED',
          food_version_id: UUID_4,
          food_version: 1,
          food_archived: false,
          portion_g_per_unit: '75.00',
          display_portion: '75 g cooked',
          food_title: 'Grilled Chicken Breast',
          food_status: 'PUBLISHED',
          status: 'PUBLISHED',
        },
      ],
      total: 1,
      limit: 50,
      offset: 0,
    },
  },

  // ADMIN MEAL SECTIONS & MEALS
  'GET /admin/meal-sections': {
    description: 'Paginated list of meal sections with published meal counts',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'lunch',
          title: 'Lunch',
          archived: false,
          published_meal_count: 5,
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
    },
  },
  'POST /admin/meal-sections': {
    description: 'Meal section created',
    example: { id: UUID_1, slug: 'lunch', title: 'Lunch', archived: false },
  },
  'GET /admin/meal-sections/:id': {
    description: 'Meal section details with total meal version count',
    example: {
      id: UUID_1,
      slug: 'lunch',
      title: 'Lunch',
      archived: false,
      meal_version_count: 5,
    },
  },
  'PATCH /admin/meal-sections/:id': {
    description: 'Meal section updated',
    example: {
      id: UUID_1,
      slug: 'lunch',
      title: 'Lunch & Main Meals',
      archived: false,
    },
  },
  'DELETE /admin/meal-sections/:id': {
    description:
      'Meal section safely deleted (HARD when unreferenced, SOFT if referenced only by historical soft-deleted meals; blocked with 409 MEAL_SECTION_IN_USE if referenced by active meals)',
    example: { id: UUID_1, deleted: true, deletionMode: 'HARD' },
    errors: {
      '409': {
        description: 'Meal section is still used by one or more active meals',
        example: apiErrorExample(
          'MEAL_SECTION_IN_USE',
          'This meal section is currently used by one or more meals and cannot be deleted.',
          { mealsCount: 1 },
        ),
      },
    },
  },
  'GET /admin/meals': {
    description:
      'Paginated list of meals with version and outdated-reference counters',
    example: {
      items: [
        {
          id: UUID_1,
          slug: 'chicken-rice-bowl',
          archived: false,
          deleted_at: null,
          version_id: UUID_2,
          version: 1,
          revision: 1,
          section_id: UUID_3,
          title: 'Grilled Chicken & Brown Rice Bowl',
          status: 'PUBLISHED',
          availability_status: 'AVAILABLE',
          version_count: 1,
          superseded_version_count: 0,
          outdated_ref_count: 0,
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
    },
  },
  'POST /admin/meals': {
    description: 'Draft meal created',
    example: {
      id: UUID_1,
      slug: 'chicken-rice-bowl',
      archived: false,
      deleted_at: null,
      version_id: UUID_2,
      version: 1,
      revision: 1,
      section_id: UUID_3,
      title: 'Grilled Chicken & Brown Rice Bowl',
      status: 'DRAFT',
    },
  },
  'GET /admin/meals/:id': {
    description:
      'Meal details with all versions, items, safe-deletion metadata, and outdated food/section references',
    example: {
      id: UUID_1,
      slug: 'chicken-rice-bowl',
      archived: false,
      deleted_at: null,
      versions: [
        {
          id: UUID_2,
          meal_id: UUID_1,
          version: 1,
          revision: 1,
          section_id: UUID_3,
          title: 'Grilled Chicken & Brown Rice Bowl',
          status: 'PUBLISHED',
          availability_status: 'AVAILABLE',
          deleted_at: null,
          ...VERSION_LIFECYCLE_EXAMPLE,
          requires_archive: false,
          can_delete: true,
          block_reason: null,
          items: [
            {
              meal_version_id: UUID_2,
              default_exchange_member_id: UUID_4,
              exchange_units: '2.00',
              position: 1,
              group_version_id: UUID_3,
              food_version_id: UUID_4,
              portion_g_per_unit: '75.00',
              display_portion: '150 g cooked',
              food_title: 'Grilled Chicken Breast',
              food_status: 'PUBLISHED',
            },
          ],
        },
      ],
      outdated_references: [],
    },
  },
  'PATCH /admin/meals/:id': {
    description: 'Meal draft updated (or new draft version created)',
    example: {
      id: UUID_2,
      meal_id: UUID_1,
      version: 2,
      revision: 1,
      section_id: UUID_3,
      title: 'Grilled Chicken & Brown Rice Bowl',
      status: 'DRAFT',
      availability_status: 'AVAILABLE',
      deleted_at: null,
    },
  },
  'POST /admin/meals/:id/publish': {
    description: 'Draft meal version published',
    example: {
      id: UUID_2,
      meal_id: UUID_1,
      version: 2,
      revision: 1,
      section_id: UUID_3,
      title: 'Grilled Chicken & Brown Rice Bowl',
      status: 'PUBLISHED',
      availability_status: 'AVAILABLE',
      deleted_at: null,
    },
  },
  'DELETE /admin/meals/:id': {
    description: 'Meal archived',
    example: { id: UUID_1, archived: true },
  },
  'DELETE /admin/meals/:id/versions/:versionId': {
    description: 'Meal version safely deleted (HARD or SOFT)',
    schema: { $ref: '#/components/schemas/VersionDeleteResponse' },
    example: {
      id: UUID_1,
      versionId: UUID_2,
      version: 1,
      deleted: true,
      deletionMode: 'HARD',
      deletedItem: false,
      remainingVersions: 1,
    },
  },
  'GET /admin/meals/:id/items': {
    description: 'Ordered items of the meal’s latest version',
    example: {
      mealId: UUID_1,
      mealVersionId: UUID_2,
      version: 1,
      revision: 1,
      status: 'DRAFT',
      items: [MEAL_ITEM_ADMIN_ROW],
    },
  },
  'POST /admin/meals/:id/items': {
    description: 'Item appended to meal; returns updated item list',
    example: {
      mealId: UUID_1,
      mealVersionId: UUID_2,
      version: 1,
      revision: 2,
      status: 'DRAFT',
      items: [MEAL_ITEM_ADMIN_ROW],
    },
  },
  'GET /admin/meals/:id/items/:position': {
    description: 'Single meal item at the given 1-based position',
    example: {
      mealId: UUID_1,
      mealVersionId: UUID_2,
      version: 1,
      revision: 2,
      status: 'DRAFT',
      item: MEAL_ITEM_ADMIN_ROW,
    },
  },
  'PATCH /admin/meals/:id/items/:position': {
    description: 'Meal item updated; returns refreshed item list',
    example: {
      mealId: UUID_1,
      mealVersionId: UUID_2,
      version: 1,
      revision: 3,
      status: 'DRAFT',
      items: [MEAL_ITEM_ADMIN_ROW],
    },
  },
  'DELETE /admin/meals/:id/items/:position': {
    description: 'Meal item removed; returns remaining item list',
    example: {
      mealId: UUID_1,
      mealVersionId: UUID_2,
      version: 1,
      revision: 4,
      status: 'DRAFT',
      items: [],
    },
  },

  // ADMIN MEDIA LIBRARY
  'GET /admin/media': {
    description:
      'Library media list (returns `{ items, total, limit, offset }` when `paginated=true`, or bare array otherwise)',
    example: {
      items: [ADMIN_MEDIA_ITEM_EXAMPLE],
      total: 1,
      limit: 50,
      offset: 0,
    },
  },
  'POST /admin/media/upload-intents': {
    description:
      'Presigned PUT upload URL for library video or thumbnail image',
    example: {
      id: UUID_1,
      uploadUrl:
        'https://storage.motionkw.tech/motion-media/uploads/video.mp4?X-Amz-Signature=...',
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4280192' },
      expiresIn: 300,
    },
  },
  'POST /admin/media/:id/finalize': {
    description:
      'Library upload verified (and images optimized to WebP) and marked READY',
    example: {
      id: UUID_1,
      status: 'READY',
      mime: 'video/mp4',
      size: 4280192,
      title: 'Goblet Squat Demo',
      description: 'Side-angle demonstration.',
      muscle_groups: ['QUADS', 'GLUTES'],
      equipment: ['DUMBBELL'],
      duration_seconds: 24,
      width: 1080,
      height: 1920,
      thumbnail_media_id: UUID_2,
      thumbnail_url:
        'https://storage.motionkw.tech/motion-media/library/thumb.webp',
    },
  },
  'GET /admin/media/:id': {
    description:
      'Library media metadata, exercise usage list, and presigned downloadUrl',
    example: {
      ...ADMIN_MEDIA_ITEM_EXAMPLE,
      thumbnailUrl: ADMIN_MEDIA_ITEM_EXAMPLE.thumbnail_url,
      downloadUrl:
        'https://storage.motionkw.tech/motion-media/library/video.mp4?X-Amz-Signature=...',
      expiresIn: 300,
    },
  },
  'PATCH /admin/media/:id': {
    description: 'Library media metadata updated',
    example: ADMIN_MEDIA_ITEM_EXAMPLE,
  },
  'DELETE /admin/media/:id': {
    description: 'Unused library media archived/removed from storage',
    example: { id: UUID_1, archived: true, archivedThumbnailId: UUID_2 },
    errors: {
      '409': {
        description: 'Media asset is still linked to one or more exercises',
        example: apiErrorExample(
          'MEDIA_IN_USE',
          'This media asset is still used by active exercises.',
        ),
      },
    },
  },

  // ADMIN MATCHING RULESETS
  'GET /admin/matching/rulesets': {
    description: 'List of AI matching rulesets',
    example: { items: [RULESET_EXAMPLE], limit: 20, offset: 0 },
  },
  'POST /admin/matching/rulesets': {
    description: 'Draft matching ruleset created',
    example: {
      ...RULESET_EXAMPLE,
      status: 'DRAFT',
      active: false,
      published_at: null,
    },
  },
  'POST /admin/matching/rulesets/rewrite': {
    description: 'Preview-only AI rewrite of matching ruleset instructions',
    example: {
      originalInstructions: 'Pick best matching program.',
      rewrittenInstructions:
        'Select the published program matching primary_goal, fitness_level, and training_days_per_week.',
      sections: [
        {
          title: 'Eligibility Priority',
          rules: ['Match primary_goal first', 'Prefer exact fitness_level'],
        },
      ],
      conflicts: [],
      improvements: ['Structured rules into explicit priority order'],
      modelVersion: 'google/gemini-3.5-flash-lite',
      instructionVersion: 'matching-rules-rewrite-v1',
      previewOnly: true,
    },
  },
  'POST /admin/matching/rulesets/:id/publish': {
    description:
      'Matching ruleset published and activated (previous active ruleset archived)',
    example: RULESET_EXAMPLE,
    errors: {
      '409': {
        description: 'Only DRAFT rulesets can be published',
        example: apiErrorExample(
          'MATCHING_RULESET_IMMUTABLE',
          'Published or archived matching rules cannot be edited or published again. Create a new draft.',
        ),
      },
    },
  },
  'POST /admin/matching/rulesets/:id/simulate': {
    description:
      'Simulation matching run queued for the supplied synthetic profile',
    example: {
      runId: UUID_3,
      status: 'PENDING',
      selectedProgramVersionId: null,
      reasonCodes: [],
      failureCode: null,
      assignmentStatus: 'NOT_ASSIGNED',
      enrollmentId: null,
      createdAt: ISO_NOW,
    },
  },
  'GET /admin/matching/runs/:id': {
    description:
      'Full matching run audit record (inputs, candidates, AI decision, duration)',
    example: {
      id: UUID_3,
      user_id: UUID_1,
      ruleset_id: UUID_2,
      kind: 'USER',
      status: 'MATCH',
      input_hash: 'a9f8e7d6c5b4a3f2',
      profile_snapshot: {
        primary_goal: 'FAT_LOSS',
        fitness_level: 'BEGINNER',
        training_days_per_week: 3,
      },
      metrics_snapshot: { bmi: 26.7, version: 'bmi-v1' },
      candidates: [
        {
          programVersionId: UUID_2,
          title: 'Lean Start',
        },
      ],
      decision: {
        status: 'MATCH',
        selectedProgramVersionId: UUID_2,
        reasonCodes: ['GOAL_FIT', 'LEVEL_FIT', 'SCHEDULE_FIT'],
      },
      failure_code: null,
      attempts: 1,
      lease_token: null,
      lease_expires_at: null,
      available_at: ISO_NOW,
      created_at: ISO_NOW,
      completed_at: ISO_NOW,
      duration_ms: 1120,
    },
  },

  // ADMIN LOOKUPS
  'GET /admin/lookups/:table': {
    description:
      'Lookup values (active-only for allergens with linked non-archived ingredient counts and details; active and inactive for other tables)',
    example: {
      items: [
        {
          code: 'FISH',
          label: 'Fish',
          display_order: 7,
          active: true,
          ingredient_count: 2,
          ingredient_ids: [UUID_1, UUID_2],
          ingredients: [
            {
              id: UUID_1,
              slug: 'tuna',
              title: 'Light Tuna',
              verification_status: 'VERIFIED',
            },
            {
              id: UUID_2,
              slug: 'salmon',
              title: 'Wild Atlantic Salmon',
              verification_status: 'VERIFIED',
            },
          ],
        },
      ],
    },
  },
  'POST /admin/lookups/:table': {
    description:
      'Lookup value created (allergens also return linked ingredient_count, ingredient_ids, and ingredients)',
    example: {
      code: 'GLUTEN',
      label: 'Gluten',
      display_order: 10,
      active: true,
      ingredient_count: 1,
      ingredient_ids: [UUID_1],
      ingredients: [
        {
          id: UUID_1,
          slug: 'oats',
          title: 'Rolled Oats',
          verification_status: 'VERIFIED',
        },
      ],
    },
    errors: {
      '409': {
        description: 'Duplicate code or protected roles table',
        example: apiErrorExample(
          'LOOKUP_VALUE_EXISTS',
          'A lookup value with this code already exists.',
        ),
      },
      '422': {
        description:
          'One or more linked ingredients are unavailable or archived',
        example: apiErrorExample(
          'INGREDIENT_UNAVAILABLE',
          'One or more selected ingredients do not exist or are archived.',
        ),
      },
    },
  },
  'PATCH /admin/lookups/:table/:code': {
    description:
      'Lookup value updated (allergens also sync optional ingredient_ids and return linked ingredients)',
    example: {
      code: 'GLUTEN',
      label: 'Gluten (Grains)',
      display_order: 10,
      active: true,
      ingredient_count: 1,
      ingredient_ids: [UUID_1],
      ingredients: [
        {
          id: UUID_1,
          slug: 'oats',
          title: 'Rolled Oats',
          verification_status: 'VERIFIED',
        },
      ],
    },
  },
  'DELETE /admin/lookups/:table/:code': {
    description:
      'Lookup value deleted (allergens are permanently deleted when unreferenced; other lookups are deactivated)',
    example: { code: 'GLUTEN', deleted: true },
    errors: {
      '409': {
        description:
          'Protected value, last active value, or still referenced by ingredients or trainees',
        example: apiErrorExample(
          'LOOKUP_VALUE_IN_USE',
          'This allergen is currently linked to ingredients. Unlink all ingredients first before deleting it.',
          { usersCount: 0, ingredientsCount: 2 },
        ),
      },
    },
  },

  // ADMIN SUPPORT (FAQ & LEGAL)
  'GET /admin/faq': {
    description: 'Paginated bilingual FAQ entries for admin management',
    example: {
      items: [FAQ_ADMIN_ITEM_EXAMPLE],
      total: 1,
      limit: 10,
      offset: 0,
    },
  },
  'POST /admin/faq': {
    description: 'Bilingual FAQ entry created',
    example: FAQ_ADMIN_ITEM_EXAMPLE,
  },
  'PATCH /admin/faq/:id': {
    description: 'FAQ entry updated',
    example: FAQ_ADMIN_ITEM_EXAMPLE,
  },
  'DELETE /admin/faq/:id': {
    description: 'FAQ entry deleted',
    example: { id: UUID_1, deleted: true },
  },
  'GET /admin/legal': {
    description: 'Paginated legal document versions (Terms & Privacy)',
    example: {
      items: [LEGAL_ADMIN_ITEM_EXAMPLE],
      total: 1,
      limit: 10,
      offset: 0,
    },
  },
  'POST /admin/legal': {
    description:
      'New legal document version published and set active for its type & locale',
    example: LEGAL_ADMIN_ITEM_EXAMPLE,
    errors: {
      '409': {
        description: 'Version already exists for this type and locale',
        example: apiErrorExample(
          'LEGAL_VERSION_EXISTS',
          'A legal document with this version already exists.',
        ),
      },
    },
  },

  // ADMIN USERS
  'GET /admin/users': {
    description:
      'Paginated registered users with cohort summary and period analytics',
    example: {
      items: [
        {
          id: UUID_1,
          email: 'athlete@example.com',
          status: 'ACTIVE',
          verified: true,
          createdAt: ISO_NOW,
          name: 'Omar Hassan',
          primaryGoal: 'FAT_LOSS',
          fitnessLevel: 'INTERMEDIATE',
          onboardedAt: ISO_NOW,
          activeProgramTitle: 'Lean Start',
          completedWorkouts: 9,
          completedMeals: 24,
          subscriptionStatus: 'TRIALING',
          subscriptionProvider: 'APP_TRIAL',
          subscriptionStore: null,
          subscriptionEndsAt: '2026-12-14T14:30:00.000Z',
          subscriptionWillRenew: false,
        },
      ],
      total: 1,
      limit: 10,
      offset: 0,
      summary: { total: 120, active: 118, suspended: 2, onboarded: 96 },
      analytics: {
        periodDays: 30,
        verified: 115,
        newSignups: 22,
        activePaidSubscriptions: 42,
        activeTrials: 31,
        expiredSubscriptions: 15,
        activeEnrollments: 84,
        publishedPrograms: 8,
        pushEnabledUsers: 71,
        engagedUsers: 68,
        completedWorkouts: 612,
        completedMeals: 1840,
        checkIns: 215,
        byGoal: [{ code: 'FAT_LOSS', count: 58 }],
        byLevel: [{ code: 'INTERMEDIATE', count: 44 }],
        topPrograms: [
          {
            programId: UUID_1,
            title: 'Lean Start',
            activeSubscribers: 31,
          },
        ],
      },
    },
  },
  'PATCH /admin/users/:id/status': {
    description: 'User account status toggled between ACTIVE and SUSPENDED',
    example: { id: UUID_1, status: 'SUSPENDED' },
    errors: {
      '403': {
        description: 'Administrator accounts cannot be suspended',
        example: apiErrorExample(
          'CANNOT_MODIFY_ADMIN',
          'Administrator accounts cannot be modified here.',
        ),
      },
      '404': {
        description: 'User not found',
        example: apiErrorExample('USER_NOT_FOUND', 'User was not found.'),
      },
      '409': {
        description: 'Account has a pending deletion request',
        example: apiErrorExample(
          'USER_DELETION_PENDING',
          'This user already has a pending account deletion request.',
        ),
      },
    },
  },
  'DELETE /admin/users/:id': {
    description: 'Customer account permanently deleted',
    example: { deleted: true, id: UUID_1 },
    errors: {
      '403': {
        description: 'Administrator accounts cannot be deleted',
        example: apiErrorExample(
          'CANNOT_DELETE_ADMIN',
          'Administrator accounts cannot be deleted.',
        ),
      },
      '404': {
        description: 'User not found',
        example: apiErrorExample('USER_NOT_FOUND', 'User was not found.'),
      },
    },
  },

  // 14. SUBSCRIPTIONS & BILLING
  'GET /me/subscription': {
    description:
      'Current server-verified subscription and 7-day free trial summary',
    schema: { $ref: '#/components/schemas/SubscriptionSummary' },
    example: SUBSCRIPTION_SUMMARY_EXAMPLE,
    examples: {
      activeTrial: {
        summary: 'Active 7-day app-managed free trial',
        value: SUBSCRIPTION_SUMMARY_EXAMPLE,
      },
      activePremium: {
        summary: 'Active monthly Motion Premium subscription',
        value: SUBSCRIPTION_PREMIUM_EXAMPLE,
      },
    },
  },
  'POST /me/subscription/sync': {
    description:
      'Fetches authoritative entitlement state from RevenueCat REST API for the authenticated user and updates server access immediately (call after IAP purchase or Restore Purchases)',
    schema: { $ref: '#/components/schemas/SubscriptionSummary' },
    example: SUBSCRIPTION_PREMIUM_EXAMPLE,
    errors: {
      '503': {
        description:
          'RevenueCat secret key is not configured or RevenueCat API is temporarily unreachable',
        example: apiErrorExample(
          'REVENUECAT_SYNC_FAILED',
          'Could not verify subscription status with the billing provider. Please try again shortly.',
        ),
      },
    },
  },
  'POST /webhooks/revenuecat': {
    description:
      'Idempotent RevenueCat server-to-server webhook receiver authenticated via Authorization header matching REVENUECAT_WEBHOOK_AUTH',
    example: {
      ok: true,
      eventId: 'rc_evt_01J9X4M2K8ABCDEF',
      eventType: 'INITIAL_PURCHASE',
    },
    errors: {
      '401': {
        description:
          'Authorization header does not match REVENUECAT_WEBHOOK_AUTH',
        example: apiErrorExample(
          'INVALID_WEBHOOK_SIGNATURE',
          'Invalid webhook authorization header.',
        ),
      },
      '503': {
        description: 'REVENUECAT_WEBHOOK_AUTH is not configured on the server',
        example: apiErrorExample(
          'REVENUECAT_NOT_CONFIGURED',
          'Subscription verification is not configured on this server yet.',
        ),
      },
    },
  },
};
