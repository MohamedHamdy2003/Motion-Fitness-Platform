import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ContentGuard } from '../content/content.guard';
import { MediaModule } from '../media/media.module';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [MediaModule, AuthModule],
  controllers: [AnalyticsController, AdminUsersController],
  providers: [AnalyticsService, AdminUsersService, ContentGuard],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
