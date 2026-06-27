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

@Controller('medical-records')
@UseGuards(AuthGuard)
export class MedicalRecordController {
  constructor(
    private readonly recordService: MedicalRecordService,
    private readonly patientService: PatientService,
  ) {}

  @Post()
  async createRecord(
    @Body() createDto: CreateMedicalRecordDto,
  ): Promise<MedicalRecordEntity> {
    return this.recordService.createRecord(createDto);
  }

  @Get('my-records')
  async getMyRecords(
    @Req() req: Request,
    @Query('branchId') branchId?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    const userId = req.user?.sub;
    if (!userId) {
      throw new BadRequestException('User ID not found in token');
    }

    const patient = await this.patientService.getPatientByUserId(userId);
    if (!patient) {
      return { data: [], total: 0 };
    }

    // Attempt to get patient profile if available, otherwise just query by userId
    // Note: To match EXACTLY what store does, we just need the backend to return records
    // where either the `userId` matches, OR the `patientId` matches.
    // Let's rely on the service to lookup the user.
    // Pass both patient profile ID and user ID to ensure all records (shared or own) are found
    return this.recordService.getPatientRecords(
      patient.id,
      userId,
      page,
      limit,
      branchId,
    );
  }

  @Get(':id')
  async getRecord(@Param('id') recordId: string): Promise<MedicalRecordEntity> {
    if (!recordId) {
      throw new BadRequestException('Record ID is required');
    }
    return this.recordService.getRecordById(recordId);
  }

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

  @Get('user/:userId/types')
  async getRecordTypes(@Param('userId') userId: string): Promise<string[]> {
    return this.recordService.getRecordTypes(userId);
  }

  @Get('creator/:createdBy')
  async getRecordsByCreator(
    @Param('createdBy') createdBy: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.recordService.getRecordsByCreator(createdBy, page, limit);
  }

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

  @Get('user/:userId/type/:recordType/count')
  async getRecordCountByType(
    @Param('userId') userId: string,
    @Param('recordType') recordType: string,
  ): Promise<{ count: number }> {
    const count = await this.recordService.getRecordCountByType(
      userId,
      recordType,
    );
    return { count };
  }
}
