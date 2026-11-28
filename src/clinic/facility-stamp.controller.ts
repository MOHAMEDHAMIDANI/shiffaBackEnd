import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Scope } from 'src/common/scope/scope.decorator';
import { ALL_CLINIC_ROLES, role_type } from 'src/common/enum/all.enum';
import { SIGNATURE_ASSET_MAX_BYTES } from 'src/common/signature-assets/image-asset';
import { FacilityStampService } from './facility-stamp.service';

/** Facility stamp (cachet de l'établissement): owner / director manage it. */
@Controller('clinic/:clinicId/stamp')
@UseGuards(RolesGuard)
@Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
export class FacilityStampController {
  constructor(private readonly stamps: FacilityStampService) {}

  @Scope({ kind: 'clinic' })
  @Get()
  status(@Param('clinicId', ParseUUIDPipe) clinicId: string) {
    return this.stamps.status(clinicId);
  }

  @Scope({ kind: 'clinic', level: 'manage' })
  @Get('image')
  async image(@Param('clinicId', ParseUUIDPipe) clinicId: string, @Res() res: Response) {
    const { buffer, mime } = await this.stamps.read(clinicId);
    res.set({ 'Content-Type': mime, 'Cache-Control': 'private, no-store' });
    res.end(buffer);
  }

  @Scope({ kind: 'clinic', level: 'manage' })
  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: SIGNATURE_ASSET_MAX_BYTES } }))
  upload(@Param('clinicId', ParseUUIDPipe) clinicId: string, @UploadedFile() file: Express.Multer.File) {
    return this.stamps.upload(clinicId, file);
  }

  @Scope({ kind: 'clinic', level: 'manage' })
  @Delete()
  remove(@Param('clinicId', ParseUUIDPipe) clinicId: string) {
    return this.stamps.remove(clinicId);
  }
}
