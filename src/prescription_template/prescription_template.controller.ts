import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ParseUUIDPipe } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, medical_specialty } from 'src/common/enum/all.enum';
import { PrescriptionTemplateService } from './prescription_template.service';
import { CreatePrescriptionTemplateDto } from './dto/create-prescription_template.dto';
import { UpdatePrescriptionTemplateDto } from './dto/update-prescription_template.dto';

@Controller('prescription-templates')
@UseGuards(AuthGuard, RolesGuard)
export class PrescriptionTemplateController {
  constructor(private readonly service: PrescriptionTemplateService) {}

  @Post()
  @Roles(role_type.DOCTOR, role_type.ADMIN)
  create(@Body() dto: CreatePrescriptionTemplateDto) {
    return this.service.create(dto);
  }

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Get('search')
  search(@Query('q') query: string) {
    return this.service.search(query || '');
  }

  @Get('specialty/:specialty')
  findBySpecialty(@Param('specialty') specialty: medical_specialty) {
    return this.service.findBySpecialty(specialty);
  }

  @Get('doctor/:doctorId')
  findByDoctor(
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    return this.service.findByDoctor(doctorId);
  }

  @Get('clinic/:clinicId')
  findByClinic(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
  ) {
    return this.service.findByClinic(clinicId);
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  @Roles(role_type.DOCTOR, role_type.ADMIN)
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdatePrescriptionTemplateDto,
  ) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @Roles(role_type.DOCTOR, role_type.ADMIN)
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
