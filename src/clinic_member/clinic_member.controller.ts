import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ClinicMemberService } from './clinic_member.service';
import { ClinicMemberEntity } from './entity/clinic_member.entity';
import { AuthGuard } from 'src/auth/auth.guard';
import { Scope } from 'src/common/scope/scope.decorator';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('clinic-member')
@UseGuards(AuthGuard)
export class ClinicMemberController {
  constructor(private readonly service: ClinicMemberService) {}

  /**
   * Get doctors associated with a clinic
   * GET /clinic-member/clinic/:clinicId/doctors
   */
  @AuthorizedInHandler('public directory of the doctors of a facility')
  @Get('clinic/:clinicId/doctors')
  async getClinicDoctors(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.service.getClinicDoctors(clinicId, branchId);
  }

  /**
   * Get clinic members
   * GET /clinic-member/clinic/:clinicId?page=1&limit=20
   */
  @Scope({ kind: 'clinic' })
  @Get('clinic/:clinicId')
  async getClinicMembers(
    @Param('clinicId') clinicId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ): Promise<{ data: ClinicMemberEntity[]; total: number }> {
    const pageNum = page ? parseInt(page, 10) : undefined;
    const limitNum = limit ? parseInt(limit, 10) : undefined;

    if ((pageNum && isNaN(pageNum)) || (limitNum && isNaN(limitNum))) {
      throw new BadRequestException('page and limit must be valid numbers');
    }

    return this.service.getClinicMembers(clinicId, pageNum, limitNum);
  }

  /**
   * Get user visited clinics
   * GET /clinic-member/user/:userId?page=1&limit=20
   */
  @Scope({ kind: 'patient_user', key: 'userId' })
  @Get('user/:userId')
  async getUserClinics(
    @Param('userId') userId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ): Promise<{ data: ClinicMemberEntity[]; total: number }> {
    const pageNum = page ? parseInt(page, 10) : undefined;
    const limitNum = limit ? parseInt(limit, 10) : undefined;

    if ((pageNum && isNaN(pageNum)) || (limitNum && isNaN(limitNum))) {
      throw new BadRequestException('page and limit must be valid numbers');
    }

    return this.service.getUserClinics(userId, pageNum, limitNum);
  }
}
