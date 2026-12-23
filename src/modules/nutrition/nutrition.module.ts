import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { UserNutritionController } from './nutrition.controller';
import { UserNutritionService } from './nutrition.service';

@Module({
  imports: [MediaModule],
  controllers: [UserNutritionController],
  providers: [UserNutritionService],
  exports: [UserNutritionService],
})
export class UserNutritionModule {}
