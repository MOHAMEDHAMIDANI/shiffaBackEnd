import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  Headers,
  BadRequestException,
  ForbiddenException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ReportTemplateService } from './report-template.service';
import {
  CreateReportTemplateDto,
  UpdateReportTemplateDto,
  ApplyTemplateDto,
} from './dto/report_template.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

/**
 * Report templates belong to a facility. The facility comes from the
 * `x-clinic-id` header (selected facility in the portal), falling back to the
 * active facility in the token. Reading needs facility membership; writing
 * needs reporting rights (owner/manager, radiologist, affiliated doctor).
 */
@Controller('report-templates')
@UseGuards(AuthGuard)
@AuthorizedInHandler('forRead / forWrite verify the facility in every handler')
export class ReportTemplateController {
  constructor(
    private readonly templateService: ReportTemplateService,
    private readonly access: PatientAccessService,
  ) {}

  private resolveClinicId(req: any, headerA?: string, headerB?: string, query?: string): string {
    const id = headerA || headerB || query || req.user?.activeFacilityId;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      throw new BadRequestException('Facility (x-clinic-id) is required');
    }
    return id;
  }

  private async forRead(req: any, a?: string, b?: string, q?: string) {
    const clinicId = this.resolveClinicId(req, a, b, q);
    if (!(await this.access.canAccessClinic(req.user, clinicId))) {
      throw new ForbiddenException('No access to this facility');
    }
    return clinicId;
  }

  private async forWrite(req: any, a?: string, b?: string, q?: string) {
    const clinicId = this.resolveClinicId(req, a, b, q);
    if (!(await this.access.canActOnImagingFacility(req.user, clinicId, 'report'))) {
      throw new ForbiddenException('Only the reporting team can manage templates');
    }
    return clinicId;
  }

  @Get()
  async findAll(
    @Req() req: any,
    @Query('modalityType') modalityType?: string,
    @Query('clinicId') qClinic?: string,
    @Headers('x-clinic-id') hA?: string,
    @Headers('clinic-id') hB?: string,
  ) {
    const clinicId = await this.forRead(req, hA, hB, qClinic);
    return this.templateService.findAll(clinicId, modalityType);
  }

  @Get(':id')
  async findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: any,
    @Headers('x-clinic-id') hA?: string,
    @Headers('clinic-id') hB?: string,
  ) {
    const clinicId = await this.forRead(req, hA, hB);
    return this.templateService.findOne(id, clinicId);
  }

  @RequireFeature('radiology_templates')
  @Post()
  async create(
    @Body() dto: CreateReportTemplateDto,
    @Req() req: any,
    @Headers('x-clinic-id') hA?: string,
    @Headers('clinic-id') hB?: string,
  ) {
    const clinicId = await this.forWrite(req, hA, hB);
    return this.templateService.create(clinicId, dto);
  }

  @RequireFeature('radiology_templates')
  @Put(':id')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateReportTemplateDto,
    @Req() req: any,
    @Headers('x-clinic-id') hA?: string,
    @Headers('clinic-id') hB?: string,
  ) {
    const clinicId = await this.forWrite(req, hA, hB);
    return this.templateService.update(id, clinicId, dto);
  }

  @RequireFeature('radiology_templates')
  @Delete(':id')
  async delete(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: any,
    @Headers('x-clinic-id') hA?: string,
    @Headers('clinic-id') hB?: string,
  ) {
    const clinicId = await this.forWrite(req, hA, hB);
    await this.templateService.delete(id, clinicId);
    return { ok: true };
  }

  @RequireFeature('radiology_templates')
  @Post('apply')
  async apply(
    @Body() dto: ApplyTemplateDto,
    @Req() req: any,
    @Headers('x-clinic-id') hA?: string,
    @Headers('clinic-id') hB?: string,
  ) {
    const clinicId = await this.forRead(req, hA, hB);
    const template = await this.templateService.findOne(dto.templateId, clinicId);
    return this.templateService.applyTemplate(template, dto.values);
  }
}
