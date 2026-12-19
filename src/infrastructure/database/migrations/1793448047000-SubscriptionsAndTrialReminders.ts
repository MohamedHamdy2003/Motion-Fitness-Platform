import { MigrationInterface, QueryRunner } from 'typeorm';

export class SubscriptionsAndTrialReminders1793448047000 implements MigrationInterface {
  name = 'SubscriptionsAndTrialReminders1793448047000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE user_subscriptions (
        user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        status text NOT NULL DEFAULT 'NONE'
          CHECK (status IN ('NONE','TRIALING','ACTIVE','GRACE_PERIOD','EXPIRED','REVOKED')),
        provider text NOT NULL DEFAULT 'NONE'
          CHECK (provider IN ('NONE','APP_TRIAL','REVENUECAT')),
        entitlement_id text NOT NULL DEFAULT 'premium',
        product_id text,
        store text
          CHECK (store IS NULL OR store IN ('APP_STORE','PLAY_STORE','STRIPE','PROMOTIONAL','UNKNOWN')),
        store_original_transaction_id text,
        trial_started_at timestamptz,
        trial_ends_at timestamptz,
        trial_reminder_sent_at timestamptz,
        current_period_starts_at timestamptz,
        current_period_ends_at timestamptz,
        grace_period_ends_at timestamptz,
        will_renew boolean NOT NULL DEFAULT false,
        canceled_at timestamptz,
        billing_issue_detected_at timestamptz,
        last_synced_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX user_subscriptions_trial_reminder_idx
        ON user_subscriptions(trial_ends_at)
        WHERE status = 'TRIALING' AND trial_reminder_sent_at IS NULL AND trial_ends_at IS NOT NULL;

      CREATE INDEX user_subscriptions_store_tx_idx
        ON user_subscriptions(store_original_transaction_id)
        WHERE store_original_transaction_id IS NOT NULL;

      CREATE INDEX user_subscriptions_status_idx
        ON user_subscriptions(status);

      CREATE TABLE subscription_events (
        id uuid PRIMARY KEY,
        provider text NOT NULL CHECK (provider IN ('APP_TRIAL','REVENUECAT')),
        external_event_id text NOT NULL UNIQUE,
        user_id uuid REFERENCES users(id) ON DELETE SET NULL,
        event_type text NOT NULL CHECK (length(btrim(event_type)) BETWEEN 1 AND 80),
        product_id text,
        store text,
        store_transaction_id text,
        payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        occurred_at timestamptz NOT NULL DEFAULT now(),
        processed_at timestamptz NOT NULL DEFAULT now()
      );

      CREATE INDEX subscription_events_user_idx
        ON subscription_events(user_id, occurred_at DESC);

      ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (
        type IN (
          'PROGRAM_READY',
          'PROGRAM_CHANGE_READY',
          'CHECKIN_COMPLETED',
          'WATER_REMINDER',
          'SYSTEM',
          'TRIAL_EXPIRING',
          'SUBSCRIPTION_ACTIVATED',
          'SUBSCRIPTION_BILLING_ISSUE',
          'SUBSCRIPTION_EXPIRED'
        )
      );

      -- Backfill currently enrolled non-admin trainees with a fresh 7-day trial so live users are not abruptly locked out on rollout.
      INSERT INTO user_subscriptions (
        user_id, status, provider, entitlement_id, trial_started_at, trial_ends_at
      )
      SELECT DISTINCT pe.user_id, 'TRIALING', 'APP_TRIAL', 'premium', now(), now() + interval '7 days'
      FROM program_enrollments pe
      WHERE pe.ended_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM user_roles ur WHERE ur.user_id = pe.user_id AND ur.role_code = 'ADMIN'
        )
      ON CONFLICT (user_id) DO NOTHING;
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DELETE FROM notifications
      WHERE type IN (
        'TRIAL_EXPIRING',
        'SUBSCRIPTION_ACTIVATED',
        'SUBSCRIPTION_BILLING_ISSUE',
        'SUBSCRIPTION_EXPIRED'
      );

      ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
      ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (
        type IN (
          'PROGRAM_READY',
          'PROGRAM_CHANGE_READY',
          'CHECKIN_COMPLETED',
          'WATER_REMINDER',
          'SYSTEM'
        )
      );

      DROP TABLE IF EXISTS subscription_events;
      DROP TABLE IF EXISTS user_subscriptions;
    `);
  }
}
