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
} from '@nestjs/common';
import { ReportTemplateService } from './report-template.service';
import {
  CreateReportTemplateDto,
  UpdateReportTemplateDto,
  ApplyTemplateDto,
} from './dto/report_template.dto';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('report-templates')
@UseGuards(AuthGuard)
export class ReportTemplateController {
  constructor(private readonly templateService: ReportTemplateService) {}

  @Get()
  async findAll(@Query('modalityType') modalityType: string, @Req() req: any) {
    const clinicId = req.user?.clinicId;
    return this.templateService.findAll(clinicId, modalityType);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: any) {
    const clinicId = req.user?.clinicId;
    return this.templateService.findOne(id, clinicId);
  }

  @Post()
  async create(@Body() dto: CreateReportTemplateDto, @Req() req: any) {
    const clinicId = req.user?.clinicId;
    return this.templateService.create(clinicId, dto);
  }

  @Put(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateReportTemplateDto,
    @Req() req: any,
  ) {
    const clinicId = req.user?.clinicId;
    return this.templateService.update(id, clinicId, dto);
  }

  @Delete(':id')
  async delete(@Param('id') id: string, @Req() req: any) {
    const clinicId = req.user?.clinicId;
    await this.templateService.delete(id, clinicId);
    return { ok: true };
  }

  @Post('apply')
  async apply(@Body() dto: ApplyTemplateDto, @Req() req: any) {
    const clinicId = req.user?.clinicId;
    const template = await this.templateService.findOne(
      dto.templateId,
      clinicId,
    );
    return this.templateService.applyTemplate(template, dto.values);
  }
}
