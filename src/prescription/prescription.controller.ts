import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ParseUUIDPipe } from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { PrescriptionService } from './prescription.service';
import { PrescriptionItemService } from 'src/prescription_item/prescription_item.service';
import { CreatePrescriptionDto } from './dto/create-prescription.dto';
import { UpdatePrescriptionDto } from './dto/update-prescription.dto';
import { FilterPrescriptionDto } from './dto/filter-prescription.dto';
import { DispensePrescriptionDto } from './dto/dispense-prescription.dto';
import { CancelPrescriptionDto } from './dto/cancel-prescription.dto';
import { CreatePrescriptionItemDto } from 'src/prescription_item/dto/create-prescription_item.dto';
import { UpdatePrescriptionItemDto } from 'src/prescription_item/dto/update-prescription_item.dto';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { PrescriptionSigningService } from './services/prescription-signing.service';

@Controller('prescription')
@UseGuards(AuthGuard, RolesGuard)
export class PrescriptionController {
  constructor(
    private readonly prescriptionService: PrescriptionService,
    private readonly prescriptionItemService: PrescriptionItemService,
    private readonly signingService: PrescriptionSigningService,
  ) {}

  @Post()
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  create(@Req() req: Request, @Body() dto: CreatePrescriptionDto) {
    return this.prescriptionService.createPrescription(dto, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  // ─── Static routes MUST come before :id routes ─────────────

  @Get('my-prescriptions')
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Roles(role_type.USER, role_type.PATIENT)
  getMyPrescriptions(
    @Req() req: Request,
    @Query() filters: FilterPrescriptionDto,
  ) {
    return this.prescriptionService.getPrescriptionsByPatient(
      req.user.sub,
      filters,
    );
  }

  @Post('from-ticket/:ticketId')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  createFromTicket(
    @Req() req: Request,
    @Param('ticketId', new ParseUUIDPipe({ version: '4' })) ticketId: string,
  ) {
    return this.prescriptionService.createDraftFromTicket(ticketId, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Post('from-appointment/:appointmentId')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  createFromAppointment(
    @Req() req: Request,
    @Param('appointmentId', new ParseUUIDPipe({ version: '4' }))
    appointmentId: string,
  ) {
    return this.prescriptionService.createDraftFromAppointment(appointmentId, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Get('by-ticket/:ticketId')
  findByTicket(
    @Param('ticketId', new ParseUUIDPipe({ version: '4' })) ticketId: string,
  ) {
    return this.prescriptionService.getPrescriptionByTicket(ticketId);
  }

  @Get('by-appointment/:appointmentId')
  findByAppointmentNullable(
    @Param('appointmentId', new ParseUUIDPipe({ version: '4' }))
    appointmentId: string,
  ) {
    return this.prescriptionService.getPrescriptionByAppointment(appointmentId);
  }

  @Get('patient/:patientId')
  findByPatient(
    @Param('patientId', new ParseUUIDPipe({ version: '4' })) patientId: string,
    @Query() filters: FilterPrescriptionDto,
  ) {
    return this.prescriptionService.getPrescriptionsByPatient(
      patientId,
      filters,
    );
  }

  @Get('doctor/:doctorId')
  findByDoctor(
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
    @Query() filters: FilterPrescriptionDto,
  ) {
    return this.prescriptionService.getPrescriptionsByDoctor(doctorId, filters);
  }

  @Get('clinic/:clinicId')
  findByClinic(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Query() filters: FilterPrescriptionDto,
  ) {
    return this.prescriptionService.getPrescriptionsByClinic(clinicId, filters);
  }

  @Get('appointment/:appointmentId')
  findByAppointment(
    @Param('appointmentId', new ParseUUIDPipe({ version: '4' }))
    appointmentId: string,
  ) {
    return this.prescriptionService.getPrescriptionByAppointment(appointmentId);
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.prescriptionService.getPrescription(id);
  }

  @Patch(':id')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  update(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdatePrescriptionDto,
  ) {
    return this.prescriptionService.updatePrescription(id, dto, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Patch(':id/cancel')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  cancel(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CancelPrescriptionDto,
  ) {
    return this.prescriptionService.cancelPrescription(id, dto.reason, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Patch(':id/refill')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  refill(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.prescriptionService.refillPrescription(id, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Patch(':id/dispense')
  @Roles(role_type.PHARMACIST, role_type.ADMIN)
  dispense(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: DispensePrescriptionDto,
  ) {
    return this.prescriptionService.dispensePrescription(id, dto.dispensedBy, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Patch(':id/print')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  markAsPrinted(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.prescriptionService.markAsPrinted(id, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Patch(':id/finalize')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  finalize(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.prescriptionService.finalizePrescription(id, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Get(':id/history')
  getHistory(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.prescriptionService.getHistory(id);
  }

  // ─── Prescription Item endpoints ───────────────────────────

  @Post(':id/items')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  addItem(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CreatePrescriptionItemDto,
  ) {
    return this.prescriptionService.addItemWithWarnings(id, dto);
  }

  @Patch('items/:itemId')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  updateItem(
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
    @Body() dto: UpdatePrescriptionItemDto,
  ) {
    return this.prescriptionItemService.updateItem(itemId, dto);
  }

  @Delete('items/:itemId')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  removeItem(
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
  ) {
    return this.prescriptionItemService.removeItem(itemId);
  }

  // ─── Quick Clone (renewal) ─────────────────────────────────

  @Post(':id/clone')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  clone(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.prescriptionService.clonePrescription(id, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  // ─── Create from Template ──────────────────────────────────

  @Post('from-template')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  createFromTemplate(
    @Req() req: Request,
    @Body()
    body: {
      templateId: string;
      userId: string;
      doctorId: string;
      clinicId: string;
      branchId?: string;
      appointmentId?: string;
    },
  ) {
    return this.prescriptionService.createFromTemplate(
      body.templateId,
      body.userId,
      body.doctorId,
      body.clinicId,
      body.branchId,
      body.appointmentId,
      {
        performedBy: req.user.sub,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
      },
    );
  }

  // ─── PDF Generation ────────────────────────────────────────

  @Get(':id/pdf')
  @Roles(
    role_type.DOCTOR,
    role_type.PHARMACIST,
    role_type.ADMIN,
    role_type.USER,
    role_type.PATIENT,
  )
  async downloadPdf(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Res() res: Response,
    @Query('clinicName') clinicName?: string,
    @Query('clinicSpecialty') clinicSpecialty?: string,
    @Query('clinicAddress') clinicAddress?: string,
    @Query('clinicPhone') clinicPhone?: string,
    @Query('doctorName') doctorName?: string,
    @Query('doctorSpecialty') doctorSpecialty?: string,
  ) {
    // Ownership check: patients can only access their own prescriptions
    const prescription = await this.prescriptionService.getPrescription(id);
    const userRole = req.user.role;
    if (
      (userRole === role_type.USER || userRole === role_type.PATIENT) &&
      prescription.userId !== req.user.sub
    ) {
      throw new ForbiddenException(
        'You can only access your own prescriptions',
      );
    }
    const clinicInfo = clinicName
      ? {
          name: clinicName,
          specialty: clinicSpecialty,
          address: clinicAddress,
          phone: clinicPhone,
        }
      : undefined;

    const doctorInfo =
      doctorName && doctorSpecialty
        ? { fullName: doctorName, specialty: doctorSpecialty }
        : undefined;

    const buffer = await this.prescriptionService.generatePdf(
      id,
      clinicInfo,
      doctorInfo,
    );

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="ordonnance-${id.slice(0, 8)}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  // ─── Revocation Flow ────────────────────────────────────────

  @Patch(':id/revoke')
  @Roles(role_type.DOCTOR, role_type.ADMIN)
  async revoke(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    const doctorId =
      req.user.role === role_type.DOCTOR ? req.user.sub : undefined;
    return this.signingService.revokePrescription(id, doctorId);
  }
}
