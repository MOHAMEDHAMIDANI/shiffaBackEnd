import { Controller, Get, Param, UseGuards, Req } from '@nestjs/common';
import { PatientClinicRepository } from './patient-clinic.repository';
import { PatientService } from './patient.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { Request } from 'express';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

@Controller('patient-clinic')
@UseGuards(AuthGuard)
export class PatientClinicController {
  constructor(
    private readonly patientClinicRepository: PatientClinicRepository,
    private readonly patientService: PatientService,
  ) {}

  /**
   * Get all clinics a patient has visited (by patientId param)
   * GET /patient-clinic/patient/:patientId/clinics
   */
  @Get('patient/:patientId/clinics')
  async getClinicsForPatient(
    @Param('patientId') patientId: string,
  ): Promise<ClinicBranchEntity[]> {
    return this.patientClinicRepository.getClinicsForPatient(patientId);
  }

  /**
   * Get all clinics for the current user (from token)
   * GET /patient-clinic/my-clinics
   */
  @Get('my-clinics')
  async getMyClinics(@Req() req: Request): Promise<ClinicBranchEntity[]> {
    const userId = req.user?.sub;
    if (!userId) return [];
    const patient = await this.patientService.getPatientByUserId(userId);
    if (!patient) return [];
    // Every facility type: clinics, radiology centers, labs, pharmacies
    return this.patientClinicRepository.getFacilitiesForPatient(patient.id, userId);
  }
}
