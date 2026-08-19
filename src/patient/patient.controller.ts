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
  Req,
  ParseUUIDPipe,
  SetMetadata,
} from '@nestjs/common';
import { PatientService } from './patient.service';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { CreateClinicPatientDto } from './dto/create-clinic-patient.dto';
import { CreatePatientWithUserDto } from './dto/create-patient-with-user.dto';
import { LinkPatientToUserDto } from './dto/link-patient-to-user.dto';
import { PatientEntity } from './entity/patient.entity';
import { AuthGuard } from 'src/auth/auth.guard';
import { Request } from 'express';

@Controller('patient')
@UseGuards(AuthGuard)
export class PatientController {
  constructor(private readonly patientService: PatientService) {}

  /**
   * Create a patient record linked to a user
   * POST /patient
   */
  @Post()
  async createPatient(
    @Body() createPatientDto: CreatePatientDto,
  ): Promise<PatientEntity> {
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
  ): Promise<PatientEntity> {
    return this.patientService.createClinicPatient(createClinicPatientDto);
  }

  /**
   * Create a user and patient record simultaneously (used by clinics)
   * POST /patient/clinic/with-user
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  @Post('clinic/with-user')
  async createPatientWithUser(
    @Body() createPatientWithUserDto: CreatePatientWithUserDto,
  ): Promise<{ user: any; patient: PatientEntity }> {
    return this.patientService.createPatientWithUser(createPatientWithUserDto);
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
  ): Promise<PatientEntity> {
    if (!body.userId) {
      throw new BadRequestException('userId is required');
    }
    return this.patientService.linkExistingUserToClinic(
      body.userId,
      body.clinicId,
      body.branchId,
      body.doctorId,
    );
  }

  /**
   * Find a user by phone number or email (USER role only)
   * GET /patient/find-user-by-contact?contact=...
   */
  @Get('find-user-by-contact')
  async findUserByContact(@Query('contact') contact: string) {
    if (!contact)
      throw new BadRequestException('contact query param is required');
    return this.patientService.findUserByContact(contact);
  }

  /**
   * Get patient by user ID
   * GET /patient/user
   */
  @UseGuards(AuthGuard) // Ensure only authenticated users can access this endpoint
  @Get('user')
  async getPatientByUserId(@Req() req: Request): Promise<PatientEntity> {
    const userId = req.user?.sub;
    return this.patientService.getPatientByUserId(userId);
  }

  /**
   * Get patient by ID
   * GET /patient/:id
   */
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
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
  @UseGuards(AuthGuard) // Ensure only authenticated users can access this endpoint
  @Get('clinic/:clinicId')
  async getClinicPatients(
    @Param('clinicId') clinicId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('doctorId') doctorId?: string,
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
    );
  }

  /**
   * Update patient information
   * PUT /patient/:id
   */
  @Put(':id')
  @UseGuards(AuthGuard)
  async updatePatient(
    @Param('id', new ParseUUIDPipe()) patientId: string,
    @Body() updatePatientDto: UpdatePatientDto,
  ): Promise<PatientEntity> {
    return this.patientService.updatePatient(patientId, updatePatientDto);
  }

  /**
   * Archive (soft delete) a patient record
   * DELETE /patient/:id
   */
  @Delete(':id')
  @UseGuards(AuthGuard)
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
  @Post(':id/restore')
  @UseGuards(AuthGuard)
  async restorePatient(
    @Param('id', new ParseUUIDPipe()) patientId: string,
  ): Promise<{ message: string }> {
    await this.patientService.restorePatient(patientId);
    return { message: `Patient ${patientId} has been restored` };
  }

  /**
   * Link a clinic patient record to an existing user account
   * POST /patient/link-to-user
   *
   * Process:
   * 1. Validates clinic patient exists
   * 2. Checks user exists
   * 3. Ensures user doesn't already have a patient record
   * 4. Links clinic patient to user
   */
  @Post('link-to-user')
  async linkPatientToUser(
    @Body() linkPatientToUserDto: LinkPatientToUserDto,
  ): Promise<PatientEntity> {
    return this.patientService.linkPatientToUser(linkPatientToUserDto);
  }

  /**
   * Create a new user account for an existing clinic patient and link them
   * POST /patient/:patientId/create-account
   */
  @Post(':patientId/create-account')
  async createAccountForPatient(
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: { phoneNumber: string; email?: string },
  ) {
    return this.patientService.createAccountForPatient(
      patientId,
      body.phoneNumber,
      body.email,
    );
  }

  /**
   * Merge a clinic patient with an existing user's patient record
   * POST /patient/:clinicPatientId/merge-with-user
   *
   * This merges clinic patient data with the user's existing patient record
   * and archives the clinic patient record
   */
  @Post(':clinicPatientId/merge-with-user/:userId')
  async mergeClinicPatientWithUser(
    @Param('clinicPatientId', new ParseUUIDPipe()) clinicPatientId: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
  ): Promise<PatientEntity> {
    return this.patientService.mergeClinicPatientWithUser(
      clinicPatientId,
      userId,
    );
  }

  /**
   * Unlink a patient from a user
   * POST /patient/:id/unlink-from-user
   */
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
  @Get('clinic/:clinicId/search')
  async searchClinicPatients(
    @Param('clinicId') clinicId: string,
    @Query('searchTerm') searchTerm: string,
    @Query('limit') limit?: string,
    @Query('doctorId') doctorId?: string,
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
    );
  }

  /**
   * Link a patient to a doctor + branch (cross-clinic/cross-branch connection).
   * Creates both a patient_clinic and patient_doctor association.
   * Safe to call multiple times (idempotent).
   * Used when a patient books an appointment or starts a chat with a doctor
   * outside their currently registered branch.
   * POST /patient/:patientId/link-with-doctor
   */
  @Post(':patientId/link-with-doctor')
  async linkPatientWithDoctor(
    @Param('patientId', new ParseUUIDPipe()) patientId: string,
    @Body() body: { doctorId: string; branchId: string; relationship?: string },
  ) {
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
    @Param('doctorId') doctorId: string,
  ): Promise<PatientEntity[]> {
    return this.patientService.getDoctorPatients(doctorId);
  }
}
