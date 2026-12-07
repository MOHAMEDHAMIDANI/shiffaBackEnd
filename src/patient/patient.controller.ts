import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import {
  Controller,
  Post,
  Get,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  BadRequestException,
  ForbiddenException,
  Req,
  ParseUUIDPipe,
  SetMetadata,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PatientService } from './patient.service';
import { PatientAccessService } from './patient-access.service';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdateClinicPatientDto, IDENTITY_FIELDS } from './dto/update-clinic-patient.dto';
import { CreatePatientAccountDto } from './dto/create-patient-account.dto';
import { PatientListStatus } from './patient.repository';
import { CreateClinicPatientDto } from './dto/create-clinic-patient.dto';
import { CreatePatientWithUserDto } from './dto/create-patient-with-user.dto';
import { LinkPatientToUserDto } from './dto/link-patient-to-user.dto';
import { PatientEntity } from './entity/patient.entity';
import { AuthGuard } from 'src/auth/auth.guard';
import { Request } from 'express';
import { PatientAccessGuard, PatientAccess } from './patient-access.guard';
import { ClinicAccessGuard, ClinicAccess } from './clinic-access.guard';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

function parseListStatus(status?: string): PatientListStatus {
  return status === 'archived' || status === 'all' ? status : 'active';
}

@Controller('patient')
@UseGuards(AuthGuard)
@AuthorizedInHandler('canAccessClinic / canReadPatient / canLinkAccount / canAccessDoctorPatients / assertMayLinkDoctor, own profile for POST /patient')
export class PatientController {
  constructor(
    private readonly patientService: PatientService,
    private readonly patientAccessService: PatientAccessService,
  ) {}

  /**
   * A doctor link gives that doctor read access to the record, so the doctor must be the
   * caller (standalone doctor) or work at the facility the request targets (front desk).
   */
  private async assertMayLinkDoctor(user: any, doctorId: string | undefined, target: string | undefined) {
    if (!doctorId || this.patientAccessService.isPlatformAdmin(user)) return;
    const links = await this.patientAccessService.getDoctorLinks(doctorId);
    if (links.userId && links.userId === user?.sub) return;
    if (target) {
      const clinicId = await this.patientAccessService.resolveToClinicId(target);
      if (links.clinicIds.includes(clinicId)) return;
    }
    throw new ForbiddenException('This doctor does not work at this facility');
  }

  /**
   * Create a patient record linked to a user
   * POST /patient
   */
  @Post()
  async createPatient(
    @Body() createPatientDto: CreatePatientDto,
    @Req() req: Request,
  ): Promise<PatientEntity> {
    // Your own patient profile only: the service also sets the account's role to PATIENT,
    // so a foreign userId would let anyone demote another account. Platform admins excepted.
    const callerId = req.user?.sub;
    if (!callerId) throw new ForbiddenException('Not authenticated');
    if (!createPatientDto.userId || !this.patientAccessService.isPlatformAdmin(req.user as any)) {
      if (createPatientDto.userId && createPatientDto.userId !== callerId) {
        throw new ForbiddenException('You can only create your own patient profile');
      }
      createPatientDto.userId = callerId;
    }
    return this.patientService.createPatient(createPatientDto);
  }

  /**
   * Create a clinic-specific patient record
   * POST /patient/clinic
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('clinic')
  async createClinicPatient(
    @Body() createClinicPatientDto: CreateClinicPatientDto,
    @Req() req: Request,
  ): Promise<PatientEntity> {
    const target = createClinicPatientDto.clinicId || (createClinicPatientDto as any).branchId;
    if (target) {
      const allowed = await this.patientAccessService.canAccessClinic(req.user, target);
      if (!allowed) {
        throw new ForbiddenException('You do not have permission to add patients to this clinic');
      }
    }
    await this.assertMayLinkDoctor(req.user, createClinicPatientDto.doctorId, target);
    return this.patientService.createClinicPatient(createClinicPatientDto, req.user?.sub);
  }

  /**
   * Create a user and patient record simultaneously (used by clinics)
   * POST /patient/clinic/with-user
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('clinic/with-user')
  async createPatientWithUser(
    @Body() createPatientWithUserDto: CreatePatientWithUserDto,
    @Req() req: Request,
  ): Promise<{ user: any; patient: PatientEntity }> {
    const target = createPatientWithUserDto.clinicId || (createPatientWithUserDto as any).branchId;
    if (target) {
      const allowed = await this.patientAccessService.canAccessClinic(req.user, target);
      if (!allowed) {
        throw new ForbiddenException('You do not have permission to add patients to this clinic');
      }
    }
    await this.assertMayLinkDoctor(req.user, createPatientWithUserDto.doctorId, target);
    return this.patientService.createPatientWithUser(createPatientWithUserDto, req.user?.sub);
  }

  /**
   * Link an existing user (found globally) to a clinic
   * POST /patient/clinic/link-existing-user
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('clinic/link-existing-user')
  async linkExistingUserToClinic(
    @Body()
    body: {
      userId: string;
      clinicId?: string;
      branchId?: string;
      doctorId?: string;
    },
    @Req() req: Request,
  ): Promise<PatientEntity> {
    if (!body.userId) {
      throw new BadRequestException('userId is required');
    }
    const target = body.clinicId || body.branchId;
    if (target) {
      const allowed = await this.patientAccessService.canAccessClinic(req.user, target);
      if (!allowed) {
        throw new ForbiddenException('You do not have permission to link patients to this clinic');
      }
    }
    await this.assertMayLinkDoctor(req.user, body.doctorId, target);
    return this.patientService.linkExistingUserToClinic(
      body.userId,
      body.clinicId,
      body.branchId,
      body.doctorId,
      req.user?.sub,
    );
  }

  /**
   * Find a user by phone number or email (restricted to authenticated clinical staff / doctors)
   * GET /patient/find-user-by-contact?contact=...
   */
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('find-user-by-contact')
  async findUserByContact(
    @Query('contact') contact: string,
    @Req() req: Request,
  ) {
    if (!contact) {
      throw new BadRequestException('contact query param is required');
    }
    const allowedRoles = ['ADMIN', 'SUPER_ADMIN', 'DOCTOR', 'CLINIC_OWNER', 'CLINIC_ADMIN', 'NURSE', 'RECEPTIONIST'];
    if (!allowedRoles.includes(req.user?.role ?? '') && !req.user?.activeFacilityId) {
      throw new ForbiddenException('Access denied');
    }
    return this.patientService.findUserByContact(contact);
  }

  /**
   * Get patient by user ID
   * GET /patient/user
   */
  @Get('user')
  @ActingPatientAware('VIEW')
  async getPatientByUserId(
    @Req() req: Request,
    @ActingPatientId() actingPatientId?: string,
  ): Promise<PatientEntity> {
    if (actingPatientId) return this.patientService.getPatientById(actingPatientId);
    const userId = req.user?.sub;
    return this.patientService.getPatientByUserId(userId);
  }

  /**
   * Patient record of a given user account (chat → open the patient record).
   * Same read rule as GET /patient/:id.
   */
  @Get('by-user/:userId')
  async getPatientOfUser(
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() req: Request,
  ): Promise<PatientEntity> {
    const patient = await this.patientService.getPatientByUserId(userId);
    if (!(await this.patientAccessService.canReadPatient(req.user as any, patient.id))) {
      throw new ForbiddenException('You cannot view this patient');
    }
    return patient;
  }

  /**
   * Get complete longitudinal EHR history for a patient across all clinics
   * Ordered last to first (newest to oldest)
   * GET /patient/:id/history
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id' })
  @Get(':id/history')
  async getPatientHistory(
    @Param('id', new ParseUUIDPipe()) patientId: string,
    @Query('types') types: string,
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Query('sort') sort: 'ASC' | 'DESC',
    @Query('source') source: 'all' | 'clinic' | 'external',
    @Query('searchTerm') searchTerm: string,
    @Req() req: Request,
  ) {
    const pageNum = page ? parseInt(page, 10) : undefined;
    const limitNum = limit ? parseInt(limit, 10) : undefined;
    return this.patientService.getPatientHistory(patientId, req.user, {
      types,
      page: pageNum,
      limit: limitNum,
      sort,
      source,
      searchTerm,
    });
  }

  /**
   * Get patient by ID
   * GET /patient/:id
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id' })
  @Get(':id')
  async getPatientById(
    @Param('id', new ParseUUIDPipe()) patientId: string,
  ): Promise<PatientEntity> {
    return this.patientService.getPatientById(patientId);
  }

  /**
   * Get all clinic patients with pagination support
   * GET /patient/clinic/:clinicId?page=1&limit=10
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @UseGuards(ClinicAccessGuard)
  @ClinicAccess('access', { source: 'param', paramName: 'clinicId' })
  @Get('clinic/:clinicId')
  async getClinicPatients(
    @Param('clinicId') clinicId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('doctorId') doctorId?: string,
    @Query('status') status?: string,
  ): Promise<{ data: PatientEntity[]; total?: number }> {
    const pageNum = page ? parseInt(page, 10) : undefined;
    const limitNum = limit ? parseInt(limit, 10) : undefined;

    if ((pageNum && isNaN(pageNum)) || (limitNum && isNaN(limitNum))) {
      throw new BadRequestException('page and limit must be valid numbers');
    }

    return this.patientService.getClinicPatients(
      clinicId,
      pageNum,
      limitNum,
      doctorId,
      parseListStatus(status),
    );
  }

  /**
   * Update patient information
   * PUT /patient/:id
   */
  @UseGuards(AuthGuard, PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id' })
  @Put(':id')
  async updatePatient(
    @Param('id', new ParseUUIDPipe()) patientId: string,
    @Body() updatePatientDto: UpdateClinicPatientDto,
    @Req() req: Request,
  ): Promise<PatientEntity> {
    const existing = await this.patientService.getPatientById(patientId);
    if (existing.userId) {
      const isSelf = existing.userId === req.user?.sub;
      const isPlatformAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role ?? '');
      const touched = IDENTITY_FIELDS.filter(
        (k) => {
          if (updatePatientDto[k] === undefined) return false;
          const norm = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? '' : String(v).slice(0, k === 'dateOfBirth' ? 10 : undefined));
          return norm(updatePatientDto[k]) !== norm((existing as any)[k]);
        },
      );
      if (touched.length && !isSelf && !isPlatformAdmin) {
        throw new ForbiddenException(
          `This patient has a Shiffa account and manages their own identity (${touched.join(', ')}).`,
        );
      }
    }
    return this.patientService.updatePatient(patientId, updatePatientDto as any, req.user?.sub);
  }

  /**
   * Archive (soft delete) a patient record
   * DELETE /patient/:id
   */
  @UseGuards(AuthGuard, PatientAccessGuard)
  @PatientAccess('manage', { source: 'param', paramName: 'id' })
  @Delete(':id')
  async archivePatient(
    @Param('id', new ParseUUIDPipe()) patientId: string,
  ): Promise<{ message: string }> {
    await this.patientService.archivePatient(patientId);
    return { message: `Patient ${patientId} has been archived` };
  }

  /**
   * Restore an archived patient record
   * POST /patient/:id/restore
   */
  @UseGuards(AuthGuard, PatientAccessGuard)
  @PatientAccess('manage', { source: 'param', paramName: 'id' })
  @Post(':id/restore')
  async restorePatient(
    @Param('id', new ParseUUIDPipe()) patientId: string,
  ): Promise<{ message: string }> {
    await this.patientService.restorePatient(patientId);
    return { message: `Patient ${patientId} has been restored` };
  }

  /**
   * Link a clinic patient record to an existing user account
   * POST /patient/link-to-user
   */
  @Post('link-to-user')
  async linkPatientToUser(
    @Body() linkPatientToUserDto: LinkPatientToUserDto,
    @Req() req: Request,
  ): Promise<PatientEntity> {
    const allowed = await this.patientAccessService.canLinkAccount(req.user, linkPatientToUserDto.patientId);
    if (!allowed) {
      throw new ForbiddenException('You do not have permission to link this patient record');
    }
    return this.patientService.linkPatientToUser(linkPatientToUserDto);
  }

  /**
   * Create a new user account for an existing clinic patient and link them
   * POST /patient/:patientId/create-account
   */
  @Post(':patientId/create-account')
  async createAccountForPatient(
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: CreatePatientAccountDto,
    @Req() req: Request,
  ) {
    const allowed = await this.patientAccessService.canLinkAccount(req.user, patientId);
    if (!allowed) {
      throw new ForbiddenException('You do not have permission to create an account for this patient');
    }
    return this.patientService.createAccountForPatient(
      patientId,
      body.phoneNumber,
      body.email,
    );
  }

  /**
   * Merge a clinic patient with an existing user's patient record
   * POST /patient/:clinicPatientId/merge-with-user/:userId
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('manage', { source: 'param', paramName: 'clinicPatientId' })
  @Post(':clinicPatientId/merge-with-user/:userId')
  async mergeClinicPatientWithUser(
    @Param('clinicPatientId', new ParseUUIDPipe()) clinicPatientId: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Req() req: Request,
  ): Promise<PatientEntity> {
    const isSelf = req.user?.sub === userId;
    const isPlatformAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role ?? '');
    if (!isSelf && !isPlatformAdmin) {
      const canManage = await this.patientAccessService.canManagePatient(req.user, clinicPatientId);
      if (!canManage) {
        throw new ForbiddenException('You do not have permission to merge this patient record');
      }
    }
    return this.patientService.mergeClinicPatientWithUser(
      clinicPatientId,
      userId,
    );
  }

  /**
   * Unlink a patient from a user
   * POST /patient/:id/unlink-from-user
   */
  @UseGuards(PatientAccessGuard)
  @PatientAccess('manage', { source: 'param', paramName: 'id' })
  @Post(':id/unlink-from-user')
  async unlinkPatientFromUser(
    @Param('id', new ParseUUIDPipe()) patientId: string,
  ): Promise<PatientEntity> {
    return this.patientService.unlinkPatientFromUser(patientId);
  }

  /**
   * Search patients in a clinic
   * GET /patient/clinic/:clinicId/search?searchTerm=john&limit=20
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @UseGuards(ClinicAccessGuard)
  @ClinicAccess('access', { source: 'param', paramName: 'clinicId' })
  @Get('clinic/:clinicId/search')
  async searchClinicPatients(
    @Param('clinicId') clinicId: string,
    @Query('searchTerm') searchTerm: string,
    @Query('limit') limit?: string,
    @Query('doctorId') doctorId?: string,
    @Query('status') status?: string,
  ): Promise<PatientEntity[]> {
    const limitNum = limit ? parseInt(limit, 10) : undefined;
    if (limitNum && isNaN(limitNum)) {
      throw new BadRequestException('limit must be a valid number');
    }
    return this.patientService.searchClinicPatients(
      clinicId,
      searchTerm,
      limitNum,
      doctorId,
      parseListStatus(status),
    );
  }

  /**
   * Link a patient to a doctor + branch (cross-clinic/cross-branch connection).
   * Verified by canLinkPatientWithDoctor (patient, doctor, or branch clinic affiliate).
   * POST /patient/:patientId/link-with-doctor
   */
  @Post(':patientId/link-with-doctor')
  async linkPatientWithDoctor(
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: { doctorId: string; branchId: string; relationship?: string },
    @Req() req: Request,
  ) {
    if (!body.doctorId || !body.branchId) {
      throw new BadRequestException('doctorId and branchId are required');
    }
    const allowed = await this.patientAccessService.canLinkPatientWithDoctor(
      req.user,
      patientId,
      body.doctorId,
      body.branchId,
    );
    if (!allowed) {
      throw new ForbiddenException(
        'You do not have permission to link this patient with this doctor at this branch',
      );
    }
    return this.patientService.linkPatientWithDoctor(
      patientId,
      body.doctorId,
      body.branchId,
      body.relationship,
    );
  }

  /**
   * Get all patients associated with a specific doctor (Global View)
   * GET /patient/doctor/:doctorId
   */
  @Get('doctor/:doctorId')
  async getDoctorPatients(
    @Param('doctorId', new ParseUUIDPipe()) doctorId: string,
    @Req() req: Request,
    @Query('status') status?: string,
  ): Promise<PatientEntity[]> {
    const allowed = await this.patientAccessService.canAccessDoctorPatients(
      req.user,
      doctorId,
    );
    if (!allowed) {
      throw new ForbiddenException('You do not have permission to access this doctor\'s patients');
    }
    return this.patientService.getDoctorPatients(doctorId, parseListStatus(status));
  }
}
