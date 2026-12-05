import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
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
import { Scope } from 'src/common/scope/scope.decorator';
import { ConflictException, ParseUUIDPipe } from '@nestjs/common';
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
import { UpdatePrescriptionPrintConfigDto } from 'src/prescription_print_config/dto/update-print-config.dto';
import { PatientAccessGuard, PatientAccess } from 'src/patient/patient-access.guard';
import { ClinicAccessGuard, ClinicAccess } from 'src/patient/clinic-access.guard';
import { PatientAccessService } from 'src/patient/patient-access.service';

@Controller('prescription')
@UseGuards(AuthGuard, RolesGuard)
export class PrescriptionController {
  constructor(
    private readonly prescriptionService: PrescriptionService,
    private readonly prescriptionItemService: PrescriptionItemService,
    private readonly signingService: PrescriptionSigningService,
    private readonly patientAccessService: PatientAccessService,
  ) {}

  @Post()
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  async create(@Req() req: Request, @Body() dto: CreatePrescriptionDto) {
    const patientId =
      dto.patientId ||
      (dto.userId
        ? await this.patientAccessService.resolvePatientFromUser(dto.userId)
        : null);
    if (patientId) {
      const canAccess = await this.patientAccessService.canClinicalPatient(
        req.user,
        patientId,
      );
      if (!canAccess) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
    }
    if (dto.clinicId) {
      const canClinic = await this.patientAccessService.canAccessClinic(
        req.user,
        dto.clinicId,
      );
      if (!canClinic) {
        throw new ForbiddenException(
          'You do not have permission to access this resource',
        );
      }
    }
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
  @ActingPatientAware('VIEW')
  getMyPrescriptions(
    @Req() req: Request,
    @Query() filters: FilterPrescriptionDto,
    @ActingPatientId() actingPatientId?: string,
  ) {
    return this.prescriptionService.getPrescriptionsByPatient(
      actingPatientId ?? req.user.sub,
      filters,
    );
  }

  @Scope({ kind: 'queue_ticket', key: 'ticketId' })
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

  @Scope({ kind: 'appointment', key: 'appointmentId' })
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

  @Scope({ kind: 'queue_ticket', key: 'ticketId' })
  @Get('by-ticket/:ticketId')
  findByTicket(
    @Param('ticketId', new ParseUUIDPipe({ version: '4' })) ticketId: string,
  ) {
    return this.prescriptionService.getPrescriptionByTicket(ticketId);
  }

  @Scope({ kind: 'appointment', key: 'appointmentId' })
  @Get('by-appointment/:appointmentId')
  findByAppointmentNullable(
    @Param('appointmentId', new ParseUUIDPipe({ version: '4' }))
    appointmentId: string,
  ) {
    return this.prescriptionService.getPrescriptionByAppointment(appointmentId);
  }

  @Get('patient/:patientId')
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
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
  async findByDoctor(
    @Req() req: Request,
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
    @Query() filters: FilterPrescriptionDto,
  ) {
    const canAccess = await this.patientAccessService.canAccessDoctorPatients(
      req.user,
      doctorId,
    );
    if (!canAccess) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return this.prescriptionService.getPrescriptionsByDoctor(doctorId, filters);
  }

  @Get('clinic/:clinicId')
  @UseGuards(ClinicAccessGuard)
  @ClinicAccess('access', { source: 'param', paramName: 'clinicId' })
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
  async findOne(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    const prescription = await this.prescriptionService.getPrescription(id);
    if (!prescription) return null;
    const patientId =
      prescription.patientId ||
      (prescription.userId
        ? await this.patientAccessService.resolvePatientFromUser(
            prescription.userId,
          )
        : null);
    const canRead =
      this.patientAccessService.isPlatformAdmin(req.user) ||
      (patientId &&
        (await this.patientAccessService.canReadPatient(req.user, patientId))) ||
      (prescription.clinicId &&
        (await this.patientAccessService.canAccessClinic(
          req.user,
          prescription.clinicId,
        ))) ||
      prescription.doctorId === req.user.sub;
    if (!canRead) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    return prescription;
  }

  @Scope({ kind: 'prescription' })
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

  @Scope({ kind: 'prescription' })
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

  @Scope({ kind: 'prescription' })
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

  /**
   * @deprecated Legacy dispense (prescriber clinic stock, all-or-nothing).
   * Pharmacies dispense through POST /pharmacy/dispensing (their own lots, partial
   * dispensing, controlled-drug register); this route refuses them so stock and
   * the register cannot be bypassed. Kept for old clinic integrations.
   */
  @Patch(':id/dispense')
  @Roles(role_type.PHARMACIST, role_type.ADMIN)
  dispense(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: DispensePrescriptionDto,
  ) {
    const user: any = (req as any).user;
    if (user?.activeFacilityType === 'PHARMACY') {
      throw new ConflictException({
        code: 'USE_PHARMACY_DISPENSING',
        message: 'Pharmacies dispense from the Dispensing page (POST /pharmacy/dispensing)',
      });
    }
    (req as any).res?.setHeader?.('Deprecation', 'true');
    (req as any).res?.setHeader?.('Link', '</pharmacy/dispensing>; rel="successor-version"');
    return this.prescriptionService.dispensePrescription(id, dto.dispensedBy, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Scope({ kind: 'prescription' })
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

  @Scope({ kind: 'prescription' })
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

  @Scope({ kind: 'prescription' })
  @Patch(':id/sign')
  @Roles(role_type.DOCTOR)
  sign(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    return this.prescriptionService.signPrescription(id, {
      performedBy: req.user.sub,
      ipAddress: req.ip,
      userAgent: req.headers['user-agent'],
    });
  }

  @Scope({ kind: 'prescription' })
  @Get(':id/history')
  getHistory(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.prescriptionService.getHistory(id);
  }

  // ─── Prescription Item endpoints ───────────────────────────

  @Scope({ kind: 'prescription' })
  @Post(':id/items')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  addItem(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: CreatePrescriptionItemDto,
  ) {
    return this.prescriptionService.addItemWithWarnings(id, dto);
  }

  @Scope({ kind: 'prescription_item', key: 'itemId' })
  @Patch('items/:itemId')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  updateItem(
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
    @Body() dto: UpdatePrescriptionItemDto,
  ) {
    return this.prescriptionItemService.updateItem(itemId, dto);
  }

  @Scope({ kind: 'prescription_item', key: 'itemId' })
  @Delete('items/:itemId')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  removeItem(
    @Param('itemId', new ParseUUIDPipe({ version: '4' })) itemId: string,
  ) {
    return this.prescriptionItemService.removeItem(itemId);
  }

  // ─── Quick Clone (renewal) ─────────────────────────────────

  @Scope({ kind: 'prescription' })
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

  @Scope({ kind: 'clinic', in: 'body', key: 'clinicId' }, { kind: 'clinic', in: 'body', key: 'branchId', optional: true })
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
    await this.assertCanReadPrescription(req, id);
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
    this.sendPdf(res, id, buffer);
  }

  /**
   * Live preview used by the prescription editor: renders the PDF with
   * unsaved print-settings overrides from the request body. Nothing is saved.
   */
  @Post(':id/pdf/preview')
  @Roles(role_type.DOCTOR, role_type.PHARMACIST, role_type.ADMIN)
  async previewPdf(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() config: UpdatePrescriptionPrintConfigDto,
    @Res() res: Response,
  ) {
    await this.assertCanReadPrescription(req, id);
    const buffer = await this.prescriptionService.generatePdf(
      id,
      undefined,
      undefined,
      config,
    );
    this.sendPdf(res, id, buffer);
  }

  private sendPdf(res: Response, id: string, buffer: Buffer) {
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="ordonnance-${id.slice(0, 8)}.pdf"`,
      'Content-Length': buffer.length,
      'Cache-Control': 'no-store',
    });
    res.end(buffer);
  }

  private async assertCanReadPrescription(req: Request, id: string) {
    const prescription = await this.prescriptionService.getPrescription(id);
    if (!prescription) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
    const patientId =
      prescription.patientId ||
      (prescription.userId
        ? await this.patientAccessService.resolvePatientFromUser(
            prescription.userId,
          )
        : null);
    const canRead =
      this.patientAccessService.isPlatformAdmin(req.user) ||
      (patientId &&
        (await this.patientAccessService.canReadPatient(req.user, patientId))) ||
      (prescription.clinicId &&
        (await this.patientAccessService.canAccessClinic(
          req.user,
          prescription.clinicId,
        ))) ||
      prescription.doctorId === req.user.sub;
    if (!canRead) {
      throw new ForbiddenException(
        'You do not have permission to access this resource',
      );
    }
  }

  // ─── Revocation Flow ────────────────────────────────────────

  @Scope({ kind: 'prescription' })
  @Patch(':id/revoke')
  @Roles(role_type.DOCTOR, role_type.ADMIN)
  async revoke(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ) {
    // A doctor (or an owner acting as this clinic's doctor) may revoke only his own prescriptions
    const doctorId =
      req.user.role === role_type.DOCTOR || (req.user as any).actsAsDoctor ? req.user.sub : undefined;
    return this.signingService.revokePrescription(id, doctorId);
  }
}
