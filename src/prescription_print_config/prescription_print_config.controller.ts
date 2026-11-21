import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ParseUUIDPipe } from '@nestjs/common';
import { Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { Scope } from 'src/common/scope/scope.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';
import { PrescriptionPrintConfigService } from './prescription_print_config.service';
import { PrescriptionPrintConfigTemplateService } from './prescription_print_config_template.service';
import { CreatePrescriptionPrintConfigDto } from './dto/create-print-config.dto';
import { UpdatePrescriptionPrintConfigDto } from './dto/update-print-config.dto';

/** Allowed image MIME types for logo uploads. */
const ALLOWED_LOGO_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/svg+xml',
]);
/** Maximum logo size: 500 KB */
const MAX_LOGO_BYTES = 500 * 1024;

@Controller('prescription-print-config')
@UseGuards(AuthGuard, RolesGuard)
export class PrescriptionPrintConfigController {
  constructor(
    private readonly service: PrescriptionPrintConfigService,
    private readonly templateService: PrescriptionPrintConfigTemplateService,
  ) {}

  /**
   * GET /prescription-print-config/effective?doctorId=<uuid>
   * Returns the resolved fieldMap for a doctor (with system-default fallback).
   */
  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId', level: 'access' })
  @Get('effective')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  getEffective(
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    return this.service.findEffectiveConfig(doctorId);
  }

  /**
   * GET /prescription-print-config/doctor/:doctorId
   * Returns the doctor's saved config merged with the resolved clinic/branch logo.
   */
  @Scope({ kind: 'doctor', key: 'doctorId', level: 'access' })
  @Get('doctor/:doctorId')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  async getByDoctor(
    @Param('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    const config = await this.service.findByDoctor(doctorId);
    const clinicLogoUrl = await this.service.resolveClinicLogo(doctorId);
    return {
      ...(config ? { ...config } : {}),
      clinicLogoUrl,
      effectiveLogoUrl: config?.logoUrl || clinicLogoUrl || null,
    };
  }

  /**
   * POST /prescription-print-config/reset?doctorId=<uuid>
   * Resets all print customizations to defaults and deletes stored template & custom logo files.
   */
  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId' })
  @Post('reset')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  async resetConfig(
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    return this.templateService.resetConfig(doctorId);
  }

  /**
   * POST /prescription-print-config/upload-logo
   * Accepts multipart/form-data with:
   *   - file: image (PNG/JPG/SVG, ≤ 500 KB)
   *   - doctorId: UUID
   * Uploads the logo to the 'profile' bucket and saves the CDN URL to the config.
   */
  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId' })
  @Post('upload-logo')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  @UseInterceptors(FileInterceptor('file'))
  async uploadLogo(
    @UploadedFile() file: Express.Multer.File,
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    if (!file) {
      throw new BadRequestException('A file must be provided.');
    }
    if (!ALLOWED_LOGO_MIMES.has(file.mimetype)) {
      throw new BadRequestException(
        `Invalid file type "${file.mimetype}". Allowed: PNG, JPEG, SVG.`,
      );
    }
    if (file.size > MAX_LOGO_BYTES) {
      throw new BadRequestException(
        `Logo file too large (${Math.round(file.size / 1024)} KB). Maximum: 500 KB.`,
      );
    }
    return this.templateService.uploadLogo(doctorId, file);
  }

  /**
   * DELETE /prescription-print-config/logo?doctorId=<uuid>
   * Deletes the custom logo from storage and removes it from config.
   */
  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId' })
  @Delete('logo')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  async deleteLogo(
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    return this.templateService.removeLogo(doctorId);
  }

  /**
   * POST /prescription-print-config/upload-letterhead
   * Accepts multipart/form-data with:
   *   - file: image (PNG/JPG/WEBP, ≤ 3 MB)
   *   - doctorId: UUID
   * Uploads the full-page letterhead background template and saves the URL to config.
   */
  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId' })
  @Post('upload-letterhead')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  @UseInterceptors(FileInterceptor('file'))
  async uploadLetterhead(
    @UploadedFile() file: Express.Multer.File,
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    if (!file) {
      throw new BadRequestException('A file must be provided.');
    }
    const allowed = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (!allowed.has(file.mimetype)) {
      throw new BadRequestException(
        `Invalid file type "${file.mimetype}". Allowed: PNG, JPEG, WEBP.`,
      );
    }
    if (file.size > 3 * 1024 * 1024) {
      throw new BadRequestException('Letterhead file too large. Maximum: 3 MB.');
    }
    return this.templateService.uploadLetterhead(doctorId, file);
  }

  /**
   * DELETE /prescription-print-config/letterhead?doctorId=<uuid>
   * Deletes the custom letterhead template from storage and removes it from config.
   */
  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId' })
  @Delete('letterhead')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  async deleteLetterhead(
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
  ) {
    return this.templateService.removeLetterhead(doctorId);
  }

  /**
   * GET /prescription-print-config/preview?doctorId=<uuid>&docType=<type>
   * Generates a preview PDF using the doctor's current config and dummy data.
   * Returns application/pdf.
   *
   * docType: 'prescription' | 'order' | 'letter' | 'report'
   */
  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId', level: 'access' })
  @Get('preview')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  async previewPdf(
    @Query('doctorId', new ParseUUIDPipe({ version: '4' })) doctorId: string,
    @Query('docType') docType: string,
    @Res() res: Response,
  ) {
    const validTypes = ['prescription', 'order', 'letter', 'report'];
    if (!validTypes.includes(docType)) {
      throw new BadRequestException(
        `Invalid docType. Must be one of: ${validTypes.join(', ')}`,
      );
    }

    const buffer = await this.templateService.generatePreview(
      doctorId,
      docType as any,
    );

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="preview-${docType}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Scope({ kind: 'doctor', in: 'body', key: 'doctorId' })
  @Post()
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  create(@Body() dto: CreatePrescriptionPrintConfigDto) {
    return this.service.create(dto);
  }

  @Scope({ kind: 'print_config' })
  @Patch(':id')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdatePrescriptionPrintConfigDto,
  ) {
    return this.service.update(id, dto);
  }

  @Scope({ kind: 'print_config' })
  @Delete(':id')
  @Roles(role_type.DOCTOR, role_type.ADMIN, ...ALL_CLINIC_ROLES)
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
