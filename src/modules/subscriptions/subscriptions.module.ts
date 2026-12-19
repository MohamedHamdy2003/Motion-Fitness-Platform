import { Global, Module } from '@nestjs/common';
import { RevenueCatClient } from './revenuecat.client';
import { RevenueCatWebhookController } from './revenuecat-webhook.controller';
import { SubscriptionGuard } from './subscription.guard';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

@Global()
@Module({
  controllers: [SubscriptionsController, RevenueCatWebhookController],
  providers: [RevenueCatClient, SubscriptionsService, SubscriptionGuard],
  exports: [RevenueCatClient, SubscriptionsService, SubscriptionGuard],
})
export class SubscriptionsModule {}
