import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Post,
} from '@nestjs/common';
import { SubscriptionsService } from './subscriptions.service';

@Controller('webhooks/revenuecat')
export class RevenueCatWebhookController {
  constructor(
    @Inject(SubscriptionsService)
    private readonly subscriptions: SubscriptionsService,
  ) {}

  @Post()
  @HttpCode(200)
  receive(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ) {
    return this.subscriptions.handleRevenueCatWebhook(authorization, body);
  }
}
