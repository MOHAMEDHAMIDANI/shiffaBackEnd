import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  Query,
  Req,
} from '@nestjs/common';
import { LaboratoryService } from './laboratory.service';
import { Public } from 'src/common/decorators/public.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import {
  lab_request_status,
  role_type,
  ALL_CLINIC_ROLES,
} from 'src/common/enum/all.enum';

@Controller('laboratory')
@Roles(
  role_type.LAB_OWNER,
  role_type.LAB_TECHNICIAN,
  role_type.DOCTOR,
  role_type.PATIENT,
  ...ALL_CLINIC_ROLES,
)
export class LaboratoryController {
  constructor(private readonly labService: LaboratoryService) {}

  // ─── Lab Management ──────────────────────────────────────

  @Post()
  async createLab(@Req() req: any, @Body() body: any) {
    return this.labService.createLab(req.user.id, body);
  }

  @Get('my')
  async getMyLabs(@Req() req: any) {
    return this.labService.findLabsByOwner(req.user.id);
  }

  @Post(':labId/branches')
  async createBranch(@Param('labId') labId: string, @Body() body: any) {
    return this.labService.createBranch(labId, body);
  }

  @Get(':labId/branches')
  async getBranches(@Param('labId') labId: string) {
    return this.labService.findBranchesByLab(labId);
  }

  @Get('search')
  @Public()
  async searchLabs(
    @Query('q') q: string,
    @Query('latitude') lat?: string,
    @Query('longitude') lng?: string,
    @Query('radius') radius?: string,
    @Query('limit') limit?: string,
  ) {
    return this.labService.searchLabs(
      q,
      lat ? Number(lat) : undefined,
      lng ? Number(lng) : undefined,
      radius ? Number(radius) : 10,
      limit ? Number(limit) : 20,
    );
  }

  @Get(':id')
  @Public()
  async findLabById(@Param('id') id: string) {
    return this.labService.findLabById(id);
  }

  @Put(':id')
  async updateLab(@Param('id') id: string, @Body() body: any) {
    return this.labService.updateLab(id, body);
  }

  // ─── Lab Requests ────────────────────────────────────────

  @Post('request')
  async createRequest(@Body() body: any) {
    return this.labService.createRequest(body);
  }

  @Get('request/:id')
  async getRequest(@Param('id') id: string) {
    return this.labService.findRequestById(id);
  }

  @Get(':labId/requests')
  async getRequestsForLab(
    @Param('labId') labId: string,
    @Query('status') status?: lab_request_status,
  ) {
    return this.labService.getRequestsForLab(labId, status);
  }

  @Get('patient/:patientId/requests')
  async getRequestsForPatient(@Param('patientId') patientId: string) {
    return this.labService.getRequestsForPatient(patientId);
  }

  @Get('doctor/:doctorId/requests')
  async getRequestsForDoctor(@Param('doctorId') doctorId: string) {
    return this.labService.getRequestsForDoctor(doctorId);
  }

  @Put('request/:id/status')
  async updateRequestStatus(
    @Param('id') id: string,
    @Body() body: { status: lab_request_status; estimatedCompletion?: string },
  ) {
    return this.labService.updateRequestStatus(
      id,
      body.status,
      body.estimatedCompletion ? new Date(body.estimatedCompletion) : undefined,
    );
  }

  // ─── Lab Results ─────────────────────────────────────────

  @Post('result')
  async createResult(@Body() body: any) {
    return this.labService.createResult(body);
  }

  @Get('request/:requestId/result')
  async getResultForRequest(@Param('requestId') requestId: string) {
    return this.labService.findResultByRequestId(requestId);
  }

  @Get('patient/:patientId/results')
  async getResultsForPatient(@Param('patientId') patientId: string) {
    return this.labService.getResultsForPatient(patientId);
  }
}
