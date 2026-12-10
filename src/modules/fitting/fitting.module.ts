import {
  Inject,
  Injectable,
  Module,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { environment } from '../../config/environment';
import { AiProgramFitter } from './ai-program-fitter';
import { FittingController } from './fitting.controller';
import { ExerciseFittingService } from './fitting.service';

@Injectable()
class FittingWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private running = false;
  private inFlight: Promise<void> | null = null;

  constructor(
    @Inject(ExerciseFittingService)
    private readonly fitting: ExerciseFittingService,
  ) {}

  onApplicationBootstrap() {
    if (environment().NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = true;
      this.inFlight = this.fitting
        .processOne()
        .then(() => undefined)
        .catch(() => undefined)
        .finally(() => {
          this.running = false;
          this.inFlight = null;
        });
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
  controllers: [FittingController],
  providers: [AiProgramFitter, ExerciseFittingService, FittingWorker],
  exports: [ExerciseFittingService],
})
export class FittingModule {}
