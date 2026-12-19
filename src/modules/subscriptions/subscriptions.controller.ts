import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AuthGuard } from '../../common/auth.guard';
import { ApiRequest, parse } from '../../common/http';
import { RateLimit } from '../../common/rate-limit';
import { SubscriptionsService } from './subscriptions.service';

const emptySyncBody = z.object({}).strict().optional();

@Controller('me/subscription')
@UseGuards(AuthGuard)
export class SubscriptionsController {
  constructor(
    @Inject(SubscriptionsService)
    private readonly subscriptions: SubscriptionsService,
    @Inject(RateLimit)
    private readonly rateLimit: RateLimit,
  ) {}

  @Get()
  current(@Req() req: ApiRequest) {
    return this.subscriptions.getSummary(req.principal.userId);
  }

  @Post('sync')
  @HttpCode(200)
  async sync(@Req() req: ApiRequest, @Body() body: unknown) {
    parse(emptySyncBody, body);
    await this.rateLimit.take(
      'subscription_sync',
      req.principal.userId,
      15,
      900,
    );
    return this.subscriptions.syncFromRevenueCat(req.principal.userId);
  }
}
