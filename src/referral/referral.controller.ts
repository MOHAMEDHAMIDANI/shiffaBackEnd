import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { ReferralService } from './referral.service';
import { CreateReferralDto, RespondReferralDto } from './dto/referral.dto';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/** Patient referrals (orientation) between doctors. Identity always from the session. */
@Controller('referrals')
@UseGuards(AuthGuard)
@AuthorizedInHandler('ReferralService: canClinicalPatient / canReadPatient, sender or receiver of the referral')
export class ReferralController {
  constructor(private readonly referrals: ReferralService) {}

  private caller(req: Request) {
    return (req as any).user;
  }

  @Post()
  create(@Req() req: Request, @Body() dto: CreateReferralDto) {
    return this.referrals.create(this.caller(req), dto);
  }

  @Get('incoming')
  incoming(@Req() req: Request, @Query('status') status?: string) {
    return this.referrals.incoming(this.caller(req), status);
  }

  @Get('outgoing')
  outgoing(@Req() req: Request, @Query('status') status?: string) {
    return this.referrals.outgoing(this.caller(req), status);
  }

  @Get('counts')
  counts(@Req() req: Request) {
    return this.referrals.counts(this.caller(req));
  }

  /** Shiffa doctors to refer to (colleagues first). */
  @Get('doctors')
  doctors(@Req() req: Request, @Query('q') q?: string, @Query('specialty') specialty?: string) {
    return this.referrals.searchDoctors(this.caller(req), q, specialty);
  }

  @Get('patient/:patientId')
  forPatient(@Req() req: Request, @Param('patientId', ParseUUIDPipe) patientId: string) {
    return this.referrals.forPatient(this.caller(req), patientId);
  }

  @Get(':id')
  getOne(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.referrals.getOne(this.caller(req), id);
  }

  @Post(':id/accept')
  accept(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: RespondReferralDto) {
    return this.referrals.accept(this.caller(req), id, body?.note);
  }

  @Post(':id/decline')
  decline(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: RespondReferralDto) {
    return this.referrals.decline(this.caller(req), id, body?.note);
  }

  @Post(':id/complete')
  complete(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: RespondReferralDto) {
    return this.referrals.complete(this.caller(req), id, body?.note);
  }

  @Post(':id/cancel')
  cancel(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.referrals.cancel(this.caller(req), id);
  }
}
