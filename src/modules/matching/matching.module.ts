import {
  Module,
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ProgramMatchingService } from './program-matching.service';
import { AiAssistedMatcher } from './ai-assisted-matcher';
import { PROGRAM_MATCHER } from './matching.contract';
import {
  MatchingController,
  AdminMatchingController,
} from './matching.controller';
import { ContentGuard } from '../content/content.guard';
import { ProgramEnrollmentsModule } from '../enrollments/program-enrollments.module';
import { RewriterService } from '../../infrastructure/ai/rewriter.service';
import { environment } from '../../config/environment';
@Injectable()
class MatchingWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private inFlight: Promise<void> | null = null;
  constructor(
    @Inject(ProgramMatchingService) private matching: ProgramMatchingService,
  ) {}
  onApplicationBootstrap() {
    if (environment().NODE_ENV !== 'test')
      this.timer = setInterval(() => {
        if (!this.busy) {
          this.busy = true;
          this.inFlight = this.matching
            .processOne()
            .then(() => undefined)
            .catch(() => undefined)
            .finally(() => {
              this.busy = false;
              this.inFlight = null;
            });
        }
      }, 3000).unref();
  }
  async onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
    if (this.inFlight) {
      await Promise.race([
        this.inFlight,
        new Promise<void>((r) => setTimeout(r, 8000).unref()),
      ]);
    }
  }
}
@Module({
  imports: [ProgramEnrollmentsModule],
  controllers: [MatchingController, AdminMatchingController],
  providers: [
    ProgramMatchingService,
    { provide: PROGRAM_MATCHER, useClass: AiAssistedMatcher },
    RewriterService,
    MatchingWorker,
    ContentGuard,
  ],
  exports: [ProgramMatchingService],
})
export class MatchingModule {}
