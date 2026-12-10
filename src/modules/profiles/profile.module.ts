import { MatchingModule } from '../matching/matching.module';
import { MediaModule } from '../media/media.module';
import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller';
import { ReferenceController } from './reference.controller';
import { ProfileService } from './profile.service';
import { RewriterService } from '../../infrastructure/ai/rewriter.service';
@Module({
  imports: [MatchingModule, MediaModule],
  controllers: [ProfileController, ReferenceController],
  providers: [ProfileService, RewriterService],
})
export class ProfileModule {}
