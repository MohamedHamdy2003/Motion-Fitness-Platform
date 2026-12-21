import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { z } from 'zod';
import { Request, Response } from 'express';
export interface RateLimitMeta {
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}
export class ApiError extends HttpException {
  public rateLimit?: RateLimitMeta;
  constructor(
    public code: string,
    status = 400,
    message = apiErrorMessages[code] || code,
    public details: unknown = null,
    rateLimit?: RateLimitMeta,
  ) {
    super(message, status);
    this.rateLimit = rateLimit;
  }
}
const apiErrorMessages: Record<string, string> = {
  AI_MATCHING_NOT_CONFIGURED:
    'Program matching requires the private AI service and approved data settings.',
  AI_MATCHING_UNAVAILABLE:
    'Program selection is temporarily unavailable. Try again later.',
  MATCHING_INVALID_OUTPUT:
    'The program selector returned an invalid choice. No program was assigned.',
  MATCHING_RULESET_IMMUTABLE:
    'Published or archived matching rules cannot be edited or published again. Create a new draft.',
  MATCHING_CONTEXT_TOO_LARGE:
    'The eligible catalog exceeds the configured matching context size.',

  UNAUTHENTICATED: 'Please sign in to continue.',
  EMAIL_NOT_VERIFIED: 'Please verify your email before accessing Motion.',
  SESSION_REVOKED: 'This session is no longer active. Please sign in again.',
  INVALID_REFRESH_TOKEN: 'Refresh token is invalid or expired.',
  INVALID_OR_EXPIRED_OTP: 'Verification code is invalid or expired.',
  INVALID_RESET_TOKEN: 'Password reset token is invalid or expired.',
  PASSWORD_LOGIN_NOT_ENABLED:
    'Password sign-in is not enabled for this account.',
  PASSWORDS_DO_NOT_MATCH: 'New password and confirmation do not match.',
  FRESH_REAUTHENTICATION_REQUIRED:
    'Please verify your identity again to continue.',
  INVALID_PROVIDER_TOKEN: 'The identity provider token is invalid or expired.',
  INVALID_OR_REUSED_CHALLENGE:
    'The sign-in challenge is invalid, expired, or already used.',
  GOOGLE_NOT_CONFIGURED: 'Google sign-in is not configured on this server.',
  APPLE_NOT_CONFIGURED: 'Apple sign-in is not configured on this server.',
  PROVIDER_UNAVAILABLE:
    'The sign-in provider is temporarily unavailable. Please try again later.',
  APPLE_CODE_EXCHANGE_FAILED:
    'Unable to verify the Apple sign-in authorization code.',
  ACCOUNT_UNAVAILABLE: 'This account is not available.',
  ACCOUNT_LINK_REQUIRED:
    'An account already uses this email. Sign in to it and link the provider.',
  IDENTITY_NOT_LINKED: 'This identity is not linked to your account.',
  APPLE_REVOCATION_FAILED:
    'The Apple authorization could not be revoked. Please try again later.',
  RATE_LIMITED: 'Too many requests. Please try again later.',
  ALREADY_PUBLISHED: 'This version is already published.',
  CONTENT_ARCHIVED: 'This item is archived and cannot be changed.',
  FOOD_VERSION_NOT_FOUND: 'The selected food version does not exist.',
  FOOD_SECTION_NEEDS_ALTERNATIVES:
    'Publish a food section only after adding at least two alternatives.',
  FOOD_SECTION_FOOD_NOT_PUBLISHED:
    'Every food in the section must be published first.',
  FOOD_SECTION_MEMBER_NOT_FOUND:
    'The selected food section member does not exist.',
  MEAL_SECTION_UNAVAILABLE:
    'The selected meal section does not exist or is archived.',
  MEAL_SECTION_IN_USE:
    'This meal section is currently used by one or more meals and cannot be deleted.',
  MEAL_NEEDS_ITEMS: 'Add at least one food item before publishing the meal.',
  MEAL_ITEM_NOT_PUBLISHED:
    'Every meal item must use a published food section and food.',
  PROGRAM_VERSION_IMMUTABLE:
    'Published program versions cannot be changed. Create a new draft version.',
  PROGRAM_MUST_BE_ARCHIVED:
    'Archive a published program before deleting it or its active published version.',
  CONTENT_MUST_BE_ARCHIVED:
    'Archive this published item before deleting its active published version.',
  CONTENT_VERSION_IN_USE:
    'This version is currently in use and cannot be deleted yet.',
  PROGRAM_PAIR_INVALID:
    'The program and nutrition schedule versions must both be drafts before publication.',
  PROGRAM_WEEK_TRAINING_DAYS_INVALID:
    'Each program week must contain the configured number of training days.',
  PROGRAM_EXERCISE_UNAVAILABLE:
    'An exercise in this program does not exist or is archived.',
  PROGRAM_MEAL_UNAVAILABLE:
    'A meal in this nutrition schedule does not exist or is archived.',
  PROGRAM_SCHEDULE_INCOMPLETE:
    'The program and nutrition schedule must contain one paired nutrition day for every program day and at least one meal slot per day.',
  PROGRAM_WEEK_INVALID:
    'Every program week must contain seven days and the configured training-day count.',
  PROGRAM_WORKOUTS_INCOMPLETE:
    'Every training day must contain a workout with at least one exercise.',
  PROGRAM_MEALS_UNPUBLISHED:
    'Publish every referenced meal before publishing this program.',
  PROGRAM_HINT_APPROVAL_REQUIRED:
    'Approve the program hint version before publishing this program.',
  PROGRAM_NUTRITION_PAIR_INVALID:
    'Each program day must map to the corresponding day in its paired nutrition schedule.',
  AI_REWRITE_NOT_CONFIGURED:
    'AI rewrite requires the private AI service and approved data settings.',
  AI_REWRITE_UNAVAILABLE:
    'AI rewrite is temporarily unavailable. Try again later.',
  AI_REWRITE_INVALID_OUTPUT:
    'The AI rewrite service returned an invalid response. Please try again.',
  INGREDIENT_UNAVAILABLE:
    'One or more selected ingredients do not exist or are archived.',
  INGREDIENT_IN_USE:
    'This ingredient is currently used by one or more foods and cannot be deleted.',
  UPLOAD_NOT_FOUND: 'The uploaded file was not found in storage.',
  STORAGE_INVALID_RESPONSE:
    'Storage returned an invalid response while verifying the file.',
  CHECK_IN_ALREADY_SUBMITTED: 'A check-in has already been submitted today.',
  ONBOARDING_FIELDS_LOCKED:
    'Program-defining profile fields cannot be modified via PATCH /me while a program is active.',
  TRAINING_DAYS_COUNT_LOCKED:
    'You can swap training weekdays while keeping the same number of training days per week for your active program.',
  PROGRAM_CHANGE_LIMIT_REACHED:
    'You have already used your one-time onboarding correction for this program.',
  REONBOARDING_WINDOW_EXPIRED:
    'Re-onboarding is only allowed within the first 7 days of starting a program, or after completing all months of your current program.',
  PROGRAM_HINT_NOT_FOUND: 'The draft program hint was not found.',
  INVALID_AVATAR:
    'The selected avatar media asset does not exist or is not ready.',
  WORKOUT_DAY_NOT_DUE:
    'This scheduled day is in the future and is not due yet.',
  WORKOUT_DAY_UNAVAILABLE: 'This workout day is unavailable.',
  WORKOUT_NOT_IN_PROGRESS: 'This workout session is no longer in progress.',
  WORKOUT_INCOMPLETE: 'Complete all available exercises before finishing.',
  WORKOUT_EXERCISE_UNAVAILABLE:
    'This exercise is unavailable or restricted for this workout.',
  AGE_NOT_ELIGIBLE:
    'You must be older than 18 years old to use Motion Fitness Platform.',
  INJURY_NOT_ACTIVE: 'This injury has already been removed.',
  ENROLLMENT_INACTIVE: 'Your program enrollment is no longer active.',
  NUTRITION_PLAN_COMPLETED: 'This nutrition plan has already completed.',
  MEAL_ALREADY_STARTED:
    'Whole-meal replacement is only available before any item in the meal has been consumed.',
  MEAL_ITEM_SUPERSEDED:
    'This meal item was replaced when the meal changed. Refresh the meal and try again.',
  STORAGE_NOT_CONFIGURED: 'Object storage is not configured on this server.',
  UPLOAD_METADATA_MISMATCH:
    'The uploaded file size or content type does not match the upload intent.',
  UPLOAD_TOO_LARGE: 'The uploaded file exceeds the maximum allowed size.',
  UPLOAD_CONTENT_TYPE_MISMATCH:
    'The uploaded file content does not match the declared media type.',
  AI_FITTING_NOT_CONFIGURED:
    'Exercise safety fitting requires the private AI service and approved data settings.',
  FITTING_CONTEXT_TOO_LARGE:
    'The exercise fitting request exceeds the maximum supported context size.',
  AI_FITTING_UNAVAILABLE:
    'Exercise safety fitting is temporarily unavailable. Try again later.',
  FITTING_INVALID_OUTPUT:
    'The exercise safety fitting service returned an invalid response. Please retry.',
  SUBSCRIPTION_REQUIRED:
    'Your free trial has ended. Subscribe to Motion Premium to continue accessing workouts, nutrition plans, and check-ins.',
  REVENUECAT_NOT_CONFIGURED:
    'Subscription verification is not configured on this server yet.',
  REVENUECAT_SYNC_FAILED:
    'Could not verify subscription status with the billing provider. Please try again shortly.',
  INVALID_WEBHOOK_SIGNATURE: 'Invalid webhook authorization header.',
  NO_ELIGIBLE_PROGRAM:
    'No published program currently matches this goal, fitness level, and weekly schedule combination.',
  CHECK_IN_NOT_DUE:
    'A check-in was already recorded recently. Please wait until your next scheduled check-in date.',
};
export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success)
    throw new ApiError(
      'VALIDATION_ERROR',
      400,
      r.error.issues[0]?.message || 'Please check the request fields.',
      r.error.issues.map((i) => ({
        path: i.path.join('.'),
        code: i.code,
        message: i.message,
      })),
    );
  return r.data;
}
export type Principal = { userId: string; sessionId: string };
export type ApiRequest = Request & { principal: Principal; requestId: string };
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const req = http.getRequest<ApiRequest>();
    const res = http.getResponse<Response>();
    const pg = error as { code?: string; type?: string; constraint?: string };
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : pg.type === 'entity.parse.failed'
          ? 400
          : pg.type === 'entity.too.large'
            ? 413
            : pg.code === '23505'
              ? 409
              : 500;
    if (error instanceof ApiError && error.rateLimit) {
      res.setHeader('X-RateLimit-Limit', String(error.rateLimit.limit));
      res.setHeader('X-RateLimit-Remaining', String(error.rateLimit.remaining));
      res.setHeader('X-RateLimit-Reset', String(error.rateLimit.resetAt));
      if (status === 429) {
        res.setHeader(
          'Retry-After',
          String(Math.max(1, error.rateLimit.retryAfterSeconds)),
        );
      }
    }
    if (status >= 500) {
      const errName = error instanceof Error ? error.name : typeof error;
      const errCode = pg.code || (error instanceof ApiError ? error.code : '');
      process.stderr.write(
        `[api-error] ${req.method} ${req.path} status=${status} requestId=${req.requestId} err=${errName}${errCode ? ` code=${errCode}` : ''}\n`,
      );
    }
    res.status(status).json({
      code:
        error instanceof ApiError
          ? error.code
          : pg.code === '23505' &&
              pg.constraint === 'users_email_normalized_key'
            ? 'EMAIL_ALREADY_REGISTERED'
            : pg.code === '23505'
              ? 'CONFLICT'
              : status === 404
                ? 'NOT_FOUND'
                : status === 500
                  ? 'INTERNAL_ERROR'
                  : 'REQUEST_REJECTED',
      message:
        error instanceof ApiError
          ? error.message
          : pg.code === '23505' &&
              pg.constraint === 'users_email_normalized_key'
            ? 'Email already registered'
            : status === 500
              ? 'Request could not be completed'
              : 'Request rejected',
      details: error instanceof ApiError ? error.details : null,
      requestId: req.requestId,
    });
  }
}
export const uuid = z.string().uuid();
export const token = z.string().min(20).max(2048);
// Existing passwords remain accepted for sign-in. New/changed passwords use
// the stronger policy below.
export const password = z
  .string({ error: 'Password is required.' })
  .min(1, { error: 'Password is required.' })
  .max(128, { error: 'Password must be 128 characters or fewer.' });
export const newPassword = z
  .string({ error: 'Password is required.' })
  .min(8, { error: 'Password must be at least 8 characters.' })
  .max(128, { error: 'Password must be 128 characters or fewer.' })
  .regex(/[0-9]/, { error: 'Password must include at least one number.' })
  .regex(/[^\p{L}\p{N}\s]/u, {
    error: 'Password must include at least one symbol.',
  });
export const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
export const empty = z.object({}).strict().optional();

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
