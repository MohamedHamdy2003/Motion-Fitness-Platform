import { MediaModule } from '../media/media.module';
import { ContentMediaController } from './content-media.controller';
import { Module } from '@nestjs/common';
import { ContentController } from './content.controller';
import { ContentService } from './content.service';
import { ContentGuard } from './content.guard';
import { NutritionLibraryService } from './nutrition-library.service';
import { ProgramController } from './program.controller';
import { ProgramService } from './program.service';
import { LookupAdminController } from './lookup.controller';
import { RewriterService } from '../../infrastructure/ai/rewriter.service';
@Module({
  imports: [MediaModule],
  controllers: [
    ContentMediaController,
    ProgramController,
    LookupAdminController,
    ContentController,
  ],
  providers: [
    ContentService,
    ContentGuard,
    NutritionLibraryService,
    ProgramService,
    RewriterService,
  ],
  exports: [ProgramService],
})
export class ContentModule {}
