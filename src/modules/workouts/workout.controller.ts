import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../common/auth.guard';
import { ApiRequest, parse, uuid } from '../../common/http';
import { parseOptionalTimezoneHeader } from '../profiles/profile.dto';
import { SubscriptionGuard } from '../subscriptions/subscription.guard';
import {
  exerciseCompletionInput,
  workoutSetInput,
  workoutSetNumber,
} from './workout.dto';
import { WorkoutService } from './workout.service';

@Controller('me/workouts')
@UseGuards(AuthGuard)
export class WorkoutController {
  constructor(
    @Inject(WorkoutService) private readonly workouts: WorkoutService,
  ) {}

  @Get('current')
  @UseGuards(SubscriptionGuard)
  current(@Req() req: ApiRequest) {
    return this.workouts.current(req.principal.userId);
  }

  @Post('days/:dayId/start')
  @UseGuards(SubscriptionGuard)
  start(@Req() req: ApiRequest, @Param('dayId') dayId: string) {
    return this.workouts.start(
      req.principal.userId,
      parse(uuid, dayId),
      parseOptionalTimezoneHeader(req.headers),
    );
  }

  @Get(':sessionId')
  get(@Req() req: ApiRequest, @Param('sessionId') sessionId: string) {
    return this.workouts.get(req.principal.userId, parse(uuid, sessionId));
  }

  @Put(':sessionId/exercises/:exerciseId/sets/:setNumber')
  @UseGuards(SubscriptionGuard)
  saveSet(
    @Req() req: ApiRequest,
    @Param('sessionId') sessionId: string,
    @Param('exerciseId') exerciseId: string,
    @Param('setNumber') setNumber: string,
    @Body() body: unknown,
  ) {
    return this.workouts.saveSet(
      req.principal.userId,
      parse(uuid, sessionId),
      parse(uuid, exerciseId),
      parse(workoutSetNumber, setNumber),
      parse(workoutSetInput, body),
      parseOptionalTimezoneHeader(req.headers),
    );
  }

  @Put(':sessionId/exercises/:exerciseId/completion')
  @UseGuards(SubscriptionGuard)
  exerciseCompletion(
    @Req() req: ApiRequest,
    @Param('sessionId') sessionId: string,
    @Param('exerciseId') exerciseId: string,
    @Body() body: unknown,
  ) {
    return this.workouts.saveExerciseCompletion(
      req.principal.userId,
      parse(uuid, sessionId),
      parse(uuid, exerciseId),
      parse(exerciseCompletionInput, body).completed,
      parseOptionalTimezoneHeader(req.headers),
    );
  }

  @Post(':sessionId/complete')
  @UseGuards(SubscriptionGuard)
  finish(@Req() req: ApiRequest, @Param('sessionId') sessionId: string) {
    return this.workouts.finish(
      req.principal.userId,
      parse(uuid, sessionId),
      parseOptionalTimezoneHeader(req.headers),
    );
  }

  @Post(':sessionId/abandon')
  abandon(@Req() req: ApiRequest, @Param('sessionId') sessionId: string) {
    return this.workouts.abandon(req.principal.userId, parse(uuid, sessionId));
  }
}
