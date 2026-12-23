import { describe, expect, it } from 'vitest';
import { routeToRealtimeTopics } from '../../src/infrastructure/realtime/admin-events.service';

describe('routeToRealtimeTopics', () => {
  it('ignores read-only GET and HEAD requests', () => {
    expect(routeToRealtimeTopics('GET', '/api/v1/admin/programs')).toEqual([]);
    expect(routeToRealtimeTopics('HEAD', '/api/v1/admin/users')).toEqual([]);
  });

  it('maps admin mutations to their exact realtime dashboard topics', () => {
    expect(routeToRealtimeTopics('POST', '/api/v1/admin/programs')).toEqual([
      'programs',
      'analytics',
    ]);
    expect(
      routeToRealtimeTopics('DELETE', '/api/v1/admin/programs/123/permanent'),
    ).toEqual(['programs', 'analytics']);
    expect(
      routeToRealtimeTopics(
        'DELETE',
        '/api/v1/admin/programs/123/versions/456',
      ),
    ).toEqual(['programs', 'analytics']);
    expect(
      routeToRealtimeTopics('PATCH', '/api/v1/admin/users/123/status'),
    ).toEqual(['users', 'analytics']);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/admin/faq?locale=ar'),
    ).toEqual(['support']);
    expect(
      routeToRealtimeTopics('DELETE', '/api/v1/admin/ingredients/abc'),
    ).toEqual(['ingredients', 'allergens']);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/admin/lookups/allergens'),
    ).toEqual(['allergens', 'foods']);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/admin/matching/rulesets'),
    ).toEqual(['matching', 'analytics']);
    expect(routeToRealtimeTopics('PATCH', '/api/v1/admin/media/abc')).toEqual([
      'videos',
      'exercises',
      'meals',
    ]);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/admin/foods/123/publish'),
    ).toEqual(['foods', 'allergens', 'food-sections', 'meals']);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/admin/food-sections/123/publish'),
    ).toEqual(['food-sections', 'foods', 'meals']);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/admin/exercises/123/publish'),
    ).toEqual(['exercises', 'programs', 'analytics']);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/admin/meals/123/publish'),
    ).toEqual(['meals', 'programs', 'analytics']);
  });

  it('maps customer activity mutations to users and analytics topics', () => {
    expect(routeToRealtimeTopics('POST', '/api/v1/auth/register')).toEqual([
      'users',
      'analytics',
    ]);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/me/workouts/sessions/1/complete'),
    ).toEqual(['analytics']);
    expect(routeToRealtimeTopics('POST', '/api/v1/me/activity/water')).toEqual([
      'analytics',
    ]);
    expect(routeToRealtimeTopics('PUT', '/api/v1/me/onboarding')).toEqual([
      'users',
      'analytics',
    ]);
    expect(routeToRealtimeTopics('POST', '/api/v1/auth/google')).toEqual([
      'users',
      'analytics',
    ]);
    expect(routeToRealtimeTopics('POST', '/api/v1/auth/apple')).toEqual([
      'users',
      'analytics',
    ]);
    expect(routeToRealtimeTopics('PUT', '/api/v1/me/push-tokens')).toEqual([
      'users',
      'analytics',
    ]);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/me/subscription/sync'),
    ).toEqual(['users', 'analytics']);
    expect(
      routeToRealtimeTopics('POST', '/api/v1/webhooks/revenuecat'),
    ).toEqual(['users', 'analytics']);
  });
});
