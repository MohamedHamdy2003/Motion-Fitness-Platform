import { MatchingModule } from '../matching/matching.module';
import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller';
import { ReferenceController } from './reference.controller';
import { ProfileService } from './profile.service';
import { RewriterService } from '../../infrastructure/ai/rewriter.service';
@Module({
  imports: [MatchingModule],
  controllers: [ProfileController, ReferenceController],
  providers: [ProfileService, RewriterService],
})
export class ProfileModule {}
