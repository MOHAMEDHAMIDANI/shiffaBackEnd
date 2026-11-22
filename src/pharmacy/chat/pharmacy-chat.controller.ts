import { BadRequestException, Body, Controller, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { ParticipantType, staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { PharmacyChatService } from './pharmacy-chat.service';

class ContactPatientDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;
}

class ContactPrescriberDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;
}

@ApiTags('Pharmacy · Chat')
@ApiBearerAuth()
@Controller('pharmacy/chat')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.DISPENSE_MEDICATION)
export class PharmacyChatController {
  constructor(
    private readonly service: PharmacyChatService,
    private readonly dataSource: DataSource,
  ) {}

  /** Opens (or reuses) the thread with the prescriber of a prescription. */
  @Post('prescriptions/:id/prescriber')
  contactPrescriber(
    @PharmacyCtx() ctx: PharmacyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ContactPrescriberDto,
  ) {
    return this.service.contactPrescriber(ctx, id, dto.message);
  }

  /** Pharmacist → patient of an order (opens / reuses the pharmacy ↔ patient thread). */
  @Post('requests/:id/patient')
  async contactPatient(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ContactPatientDto) {
    const [r] = await this.dataSource.query(`SELECT user_id, number FROM pharmacy_rx_request WHERE id = $1 AND clinic_id = $2`, [id, ctx.clinicId]);
    if (!r) throw new NotFoundException('Request not found');
    if (!r.user_id) throw new BadRequestException('This patient has no Shiffa account');
    return this.service.openPatientThread({
      clinicId: ctx.clinicId,
      patientUserId: r.user_id,
      actorUserId: ctx.userId,
      actorType: ParticipantType.CLINIC_MANAGER,
      requestNumber: r.number,
      message: dto.message,
    });
  }
}
