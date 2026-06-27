import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { PatientDoctorService } from './patient-doctor.service';
import {
  CreatePatientDoctorDto,
  PatientDoctorResponseDto,
  UpdatePatientDoctorDto,
} from './dto/patient-doctor.dto';

@Controller('patient-doctors')
export class PatientDoctorController {
  constructor(private readonly service: PatientDoctorService) {}

  @Post()
  async create(
    @Body() dto: CreatePatientDoctorDto,
  ): Promise<PatientDoctorResponseDto> {
    const relation = await this.service.create(dto);
    return PatientDoctorResponseDto.fromEntity(relation);
  }

  @Get('patient/:patientId')
  async findByPatient(
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ): Promise<PatientDoctorResponseDto[]> {
    const relations = await this.service.findAllForPatient(patientId);
    return relations.map(PatientDoctorResponseDto.fromEntity);
  }

  @Get('doctor/:doctorId')
  async findByDoctor(
    @Param('doctorId', ParseUUIDPipe) doctorId: string,
  ): Promise<PatientDoctorResponseDto[]> {
    const relations = await this.service.findAllForDoctor(doctorId);
    return relations.map(PatientDoctorResponseDto.fromEntity);
  }

  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<PatientDoctorResponseDto> {
    const relation = await this.service.findOne(id);
    return PatientDoctorResponseDto.fromEntity(relation);
  }

  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePatientDoctorDto,
  ): Promise<PatientDoctorResponseDto> {
    const relation = await this.service.update(id, dto);
    return PatientDoctorResponseDto.fromEntity(relation);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.service.remove(id);
  }
}
