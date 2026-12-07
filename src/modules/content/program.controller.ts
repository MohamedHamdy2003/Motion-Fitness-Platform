import { z } from 'zod';
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../common/auth.guard';
import { ApiRequest, parse, uuid } from '../../common/http';
import { RateLimit } from '../../common/rate-limit';
import { ContentGuard } from './content.guard';
import * as dto from './program.dto';
import { ProgramService } from './program.service';
const emptyBody = z.object({}).strict().optional();

@Controller('admin/programs')
@UseGuards(AuthGuard, ContentGuard)
export class ProgramController {
  constructor(
    @Inject(ProgramService) private programs: ProgramService,
    @Inject(RateLimit) private rateLimit: RateLimit,
  ) {}

  @Get()
  list(@Query() query: unknown) {
    const page = parse(dto.programList, query);
    return this.programs.list(page.limit, page.offset, {
      status: page.status,
      search: page.search,
    });
  }

  @Post()
  create(@Req() req: ApiRequest, @Body() body: unknown) {
    return this.programs.create(
      req.principal,
      parse(dto.programAggregate, body),
    );
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.programs.get(parse(uuid, id));
  }

  @Patch(':id')
  update(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.programs.update(
      req.principal,
      parse(uuid, id),
      parse(dto.aggregateEdit, body),
    );
  }

  @Post(':id/publish')
  publish(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parse(emptyBody, body);
    return this.programs.publish(req.principal, parse(uuid, id));
  }

  @Delete(':id')
  archive(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parse(emptyBody, body);
    return this.programs.archive(req.principal, parse(uuid, id));
  }

  @Delete(':id/permanent')
  deletePermanently(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parse(emptyBody, body);
    return this.programs.deletePermanently(req.principal, parse(uuid, id));
  }

  @Delete(':id/versions/:versionId')
  deleteVersionPermanently(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Body() body: unknown,
  ) {
    parse(emptyBody, body);
    return this.programs.deleteVersionPermanently(
      req.principal,
      parse(uuid, id),
      parse(uuid, versionId),
    );
  }

  @Put(':id/hint')
  saveActiveHint(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = parse(dto.hintDraft, body);
    return this.programs.saveActiveHint(req.principal, parse(uuid, id), input);
  }

  @Delete(':id/hint')
  clearActiveHint(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parse(emptyBody, body);
    return this.programs.clearActiveHint(req.principal, parse(uuid, id));
  }

  @Post(':id/hints')
  addHint(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = parse(dto.hintDraft, body);
    return this.programs.addHint(req.principal, parse(uuid, id), input);
  }

  @Post(':id/hints/rewrite')
  async rewriteHint(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    await this.rateLimit.take('hint-rewrite', req.principal.userId, 20, 900);
    const input = parse(dto.hintRewriteInput, body);
    return this.programs.rewriteHint(
      req.principal,
      parse(uuid, id),
      input.originalText,
    );
  }

  @Post(':id/hints/:hintId/approve')
  approveHint(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Param('hintId') hintId: string,
    @Body() body: unknown,
  ) {
    parse(emptyBody, body);
    return this.programs.approveHint(
      req.principal,
      parse(uuid, id),
      parse(uuid, hintId),
    );
  }
}
