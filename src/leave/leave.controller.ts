import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Put, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { Scope } from 'src/common/scope/scope.decorator';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';
import { LeaveBalanceService, policyView } from './leave-balance.service';
import { UpdateLeavePolicyDto } from './dto/update-leave-policy.dto';

/**
 * The facility's leave policy (read by every member: the request form shows the
 * rules; changed by the owner / clinic admin), and the caller's own balances.
 */
@Controller('leave')
@UseGuards(AuthGuard)
export class LeaveController {
  constructor(private readonly leave: LeaveBalanceService) {}

  @Scope({ kind: 'clinic', key: 'clinicId' })
  @Get('policy/:clinicId')
  async policy(@Param('clinicId', new ParseUUIDPipe()) clinicId: string) {
    return policyView(await this.leave.policyFor(clinicId));
  }

  @Scope({ kind: 'clinic', key: 'clinicId', level: 'manage' })
  @Put('policy/:clinicId')
  async updatePolicy(@Param('clinicId', new ParseUUIDPipe()) clinicId: string, @Body() dto: UpdateLeavePolicyDto, @Req() req: Request) {
    return policyView(await this.leave.updatePolicy(clinicId, dto as any, (req as any).user.sub));
  }

  /** Balances of the signed-in member: one per branch for a doctor, one per facility for staff. */
  @AuthorizedInHandler('own accounts only (req.user.sub)')
  @Get('me')
  async mine(@Req() req: Request) {
    return this.leave.mySummaries((req as any).user.sub);
  }

  /** History of one of the caller's own accounts (doctor branch link or staff record). */
  @AuthorizedInHandler('own account only, checked against req.user.sub in the service')
  @Get('me/:kind/:accountId/history')
  async myHistory(@Param('kind') kind: string, @Param('accountId', new ParseUUIDPipe()) accountId: string, @Req() req: Request) {
    if (kind !== 'doctor' && kind !== 'staff') throw new BadRequestException('kind must be doctor or staff');
    return this.leave.myHistory((req as any).user.sub, kind, accountId);
  }
}
