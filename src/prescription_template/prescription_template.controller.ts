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
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Scope } from 'src/common/scope/scope.decorator';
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
  constructor(
    private readonly service: PrescriptionTemplateService,
    private readonly dataSource: DataSource,
  ) {}

  /** Only the doctor who wrote a template (or a platform admin) may change it. */
  private async assertAuthor(id: string, user: any) {
    if (user?.role === role_type.ADMIN || user?.role === role_type.SUPER_ADMIN) return;
    const rows = await this.dataSource.query(
      `SELECT 1 FROM prescription_template t
         JOIN doctor d ON d.id::text = t.created_by_doctor_id
        WHERE t.id = $1 AND d.user_id = $2 LIMIT 1`,
      [id, user?.sub],
    );
    if (!rows.length) throw new ForbiddenException('You can only change your own templates');
  }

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

  @Scope({ kind: 'clinic' })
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
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdatePrescriptionTemplateDto,
    @Req() req: any,
  ) {
    await this.assertAuthor(id, req.user);
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @Roles(role_type.DOCTOR, role_type.ADMIN)
  async remove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: any,
  ) {
    await this.assertAuthor(id, req.user);
    return this.service.remove(id);
  }
}
