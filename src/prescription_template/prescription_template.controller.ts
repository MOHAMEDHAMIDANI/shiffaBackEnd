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
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Scope } from 'src/common/scope/scope.decorator';
import { ParseUUIDPipe } from '@nestjs/common';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, medical_specialty } from 'src/common/enum/all.enum';
import { PrescriptionTemplateService } from './prescription_template.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';
import { CreatePrescriptionTemplateDto } from './dto/create-prescription_template.dto';
import { UpdatePrescriptionTemplateDto } from './dto/update-prescription_template.dto';

@Controller('prescription-templates')
@UseGuards(AuthGuard, RolesGuard)
export class PrescriptionTemplateController {
  constructor(
    private readonly service: PrescriptionTemplateService,
    private readonly dataSource: DataSource,
    private readonly access: PatientAccessService,
  ) {}

  /** Shared (global) templates only: a clinic's own templates are listed through clinic/:clinicId. */
  private globalOnly<T extends { isGlobal?: boolean }>(rows: T[]): T[] {
    return (rows ?? []).filter((t) => t.isGlobal !== false);
  }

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

  @AuthorizedInHandler('shared (global) templates only')
  @Get()
  async findAll() {
    return this.globalOnly(await this.service.findAll());
  }

  @AuthorizedInHandler('shared (global) templates only')
  @Get('search')
  async search(@Query('q') query: string) {
    return this.globalOnly(await this.service.search(query || ''));
  }

  @AuthorizedInHandler('shared (global) templates only')
  @Get('specialty/:specialty')
  async findBySpecialty(@Param('specialty') specialty: medical_specialty) {
    return this.globalOnly(await this.service.findBySpecialty(specialty));
  }

  /** The doctor themself, or a member of one of their facilities. */
  @Scope({ kind: 'doctor', key: 'doctorId', level: 'access' })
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

  @AuthorizedInHandler('global template, its author, or a member of its clinic')
  @Get(':id')
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Req() req: any) {
    const template = await this.service.findOne(id);
    if (template && template.isGlobal === false && !this.access.isPlatformAdmin(req.user)) {
      const [author] = await this.dataSource.query(
        `SELECT 1 FROM doctor WHERE id::text = $1 AND user_id = $2 LIMIT 1`,
        [template.createdByDoctorId ?? '', req.user?.sub],
      );
      const member = template.clinicId
        ? await this.access.canAccessClinic(req.user, template.clinicId).catch(() => false)
        : false;
      if (!author && !member) throw new NotFoundException('Template not found');
    }
    return template;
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
