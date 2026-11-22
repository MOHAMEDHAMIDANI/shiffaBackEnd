import { Body, Controller, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { PatientRxService } from './patient-rx.service';

class SendToPharmacyDto {
  @IsUUID() pharmacyId: string;
}

/**
 * Consultation: the doctor sends a prescription to the Shiffa pharmacy the
 * patient wants (instead of printing it). Only the prescribing doctor can.
 */
@ApiTags('Pharmacy - doctor prescriptions')
@ApiBearerAuth()
@Controller('prescription')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.DOCTOR)
export class DoctorRxController {
  constructor(private readonly service: PatientRxService) {}

  @Post(':id/send-to-pharmacy')
  send(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendToPharmacyDto) {
    return this.service.sendFromDoctor(req.user.sub || req.user.id, id, dto.pharmacyId);
  }
}
