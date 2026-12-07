import { BadRequestException, Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The logged-in doctor's identity inside a facility (Mon espace, signing). */
@Controller('doctor/me')
@UseGuards(AuthGuard)
export class DoctorMeController {
  constructor(private readonly access: PatientAccessService) {}

  @AuthorizedInHandler('returns only the own doctor id of the caller at that facility')
  @Get('facility/:clinicId')
  async facility(@Param('clinicId') clinicId: string, @Req() req: any) {
    if (!UUID_RE.test(clinicId || '')) throw new BadRequestException('Invalid facility');
    return { doctorId: await this.access.getFacilityDoctorId(req.user, clinicId) };
  }
}
