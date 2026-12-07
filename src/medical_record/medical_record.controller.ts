import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  BadRequestException,
  ForbiddenException,
  ParseIntPipe,
  DefaultValuePipe,
  UseGuards,
  Req,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { MedicalRecordService } from './medical_record.service';
import { CreateMedicalRecordDto } from './dto/create-medical_record.dto';
import { UpdateMedicalRecordDto } from './dto/update-medical_record.dto';
import { MedicalRecordEntity } from './entity/medical_record.entity';
import { PatientService } from '../patient/patient.service';
import { PatientAccessGuard, PatientAccess } from '../patient/patient-access.guard';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('medical-records')
@UseGuards(AuthGuard)
export class MedicalRecordController {
  constructor(
    private readonly recordService: MedicalRecordService,
    private readonly patientService: PatientService,
  ) {}

  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'body', paramName: 'patientId' })
  @Post()
  async createRecord(
    @Body() createDto: CreateMedicalRecordDto,
    @Req() req: Request,
  ): Promise<MedicalRecordEntity> {
    if (req.user?.sub) {
      createDto.createdBy = req.user.sub;
    }
    return this.recordService.createRecord(createDto);
  }

  @Get('my-records')
  @ActingPatientAware('VIEW')
  async getMyRecords(
    @Req() req: Request,
    @ActingPatientId() actingPatientId: string | undefined,
    @Query('branchId') branchId?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    const userId = req.user?.sub;
    if (!userId) {
      throw new BadRequestException('User ID not found in token');
    }

    if (actingPatientId) {
      const member = await this.patientService.getPatientById(actingPatientId);
      return this.recordService.getPatientRecords(member.id, member.userId ?? undefined, page, limit, branchId);
    }

    const patient = await this.patientService.getPatientByUserId(userId);
    if (!patient) {
      return { data: [], total: 0 };
    }

    return this.recordService.getPatientRecords(
      patient.id,
      userId,
      page,
      limit,
      branchId,
    );
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'id', via: 'record' })
  @Get(':id')
  async getRecord(@Param('id') recordId: string): Promise<MedicalRecordEntity> {
    if (!recordId) {
      throw new BadRequestException('Record ID is required');
    }
    return this.recordService.getRecordById(recordId);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId')
  async getUserRecords(
    @Param('userId') userId: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.getUserRecords(userId, page, limit);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
  @Get('patient/:patientId')
  async getPatientRecords(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.getPatientRecords(
      patientId,
      undefined,
      page,
      limit,
      branchId,
    );
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/timeline')
  async getRecordTimeline(
    @Param('userId') userId: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number = 20,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.getRecordTimeline(userId, page, limit);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/type/:recordType')
  async getRecordsByType(
    @Param('userId') userId: string,
    @Param('recordType') recordType: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.getRecordsByType(userId, recordType, page, limit);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/date-range')
  async getRecordsByDateRange(
    @Param('userId') userId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.getRecordsByDateRange(
      userId,
      new Date(startDate),
      new Date(endDate),
      page,
      limit,
    );
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/search')
  async searchRecords(
    @Param('userId') userId: string,
    @Query('search') searchTerm: string,
    @Query('recordType') recordType?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.searchRecords(
      userId,
      searchTerm,
      recordType,
      page,
      limit,
    );
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/types')
  async getRecordTypes(@Param('userId') userId: string): Promise<string[]> {
    return this.recordService.getRecordTypes(userId);
  }

  @AuthorizedInHandler('own records only (or platform admin)')
  @Get('creator/:createdBy')
  async getRecordsByCreator(
    @Param('createdBy') createdBy: string,
    @Req() req: Request,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    const isSelf = req.user?.sub === createdBy;
    const isPlatformAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role ?? '');
    if (!isSelf && !isPlatformAdmin) {
      throw new ForbiddenException('You do not have permission to access these records');
    }
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.getRecordsByCreator(createdBy, page, limit);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('clinical', { source: 'param', paramName: 'id', via: 'record' })
  @Patch(':id')
  async updateRecord(
    @Req() req: Request,
    @Param('id') recordId: string,
    @Body() updateDto: UpdateMedicalRecordDto,
  ): Promise<MedicalRecordEntity> {
    const userId = req.user?.sub;
    if (!userId) {
      throw new BadRequestException('User ID not found in token');
    }
    return this.recordService.updateRecord(recordId, updateDto, userId);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('manage', { source: 'param', paramName: 'id', via: 'record' })
  @Delete(':id')
  async deleteRecord(
    @Req() req: Request,
    @Param('id') recordId: string,
  ): Promise<{ message: string }> {
    const userId = req.user?.sub;
    if (!userId) {
      throw new BadRequestException('User ID not found in token');
    }
    await this.recordService.deleteRecord(recordId, userId);
    return { message: 'Record deleted successfully' };
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/type/:recordType/count')
  async getRecordCountByType(
    @Param('userId') userId: string,
    @Param('recordType') recordType: string,
  ): Promise<{ count: number }> {
    return { count: await this.recordService.getRecordCountByType(userId, recordType) };
  }
}
