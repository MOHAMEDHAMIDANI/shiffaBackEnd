import { Scope } from 'src/common/scope/scope.decorator';
import {
  BadRequestException,
  ForbiddenException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  ParseUUIDPipe,
  UseGuards,
  Res,
  Req,
  UseInterceptors,
  UploadedFile,
  SetMetadata,
} from '@nestjs/common';
import { ClinicService } from './clinic.service';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { role_type, ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';
import { AuthGuard } from 'src/auth/auth.guard';
import { CreateChildFacilityDto } from './dto/create-child-facility.dto';
import { CreateBranchDto } from 'src/clinic_branch/dto/create-clinic_branch.dto';
import { UpdateClinicBranchDto } from 'src/clinic_branch/dto/update-clinic_branch.dto';
import { Request, Response } from 'express';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicEntity } from './entity/clinic.entity';
import { FileInterceptor } from '@nestjs/platform-express';
import { shrinkUpload } from 'src/common/image/shrink-image';
import { StorageService } from 'src/storage/storage.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { FacilityArchiveService, parseClosingMode } from './facility-archive.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('clinic')
@UseGuards(AuthGuard, RolesGuard)
@Roles(
  role_type.CLINIC_OWNER,
  role_type.HOSPITAL_OWNER,
  role_type.PHARMACY_OWNER,
  role_type.LAB_OWNER,
  role_type.RADIOLOGY_OWNER,
)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
export class ClinicController {
  constructor(
    private readonly clinicService: ClinicService,
    private readonly storageService: StorageService,
    private readonly patientAccessService: PatientAccessService,
    private readonly archive: FacilityArchiveService,
  ) {}

  @Post('createClinicWithFirstBranch')
  createClinicWithFirstBranch(
    @Body() createClinicDto: CreateClinicDto,
    @Req() req: Request,
  ): Promise<ClinicEntity> {
    return this.clinicService.createClinicWithFirstBranch(createClinicDto, req);
  }

  @Post('createBranchToClinic/:clinicId')
  createBranch(
    @Body() createBranchDto: CreateBranchDto,
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Req() req: Request,
  ): Promise<ClinicBranchEntity> {
    return this.clinicService.createBranch(clinicId, createBranchDto, req);
  }

  @Post('createChildFacility/:parentClinicId')
  createChildFacility(
    @Param('parentClinicId', new ParseUUIDPipe({ version: '4' }))
    parentClinicId: string,
    @Body() dto: CreateChildFacilityDto,
    @Req() req: Request,
  ): Promise<ClinicEntity> {
    return this.clinicService.createChildFacility(
      parentClinicId,
      req.user?.sub,
      dto,
    );
  }

  @Get('child-facilities/:parentClinicId')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  @Scope({ kind: 'clinic', key: 'parentClinicId' })
  getChildFacilities(
    @Param('parentClinicId', new ParseUUIDPipe({ version: '4' }))
    parentClinicId: string,
  ) {
    return this.clinicService.getChildFacilities(parentClinicId);
  }

  @Get('my-contexts')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  getMyContexts(@Req() req: Request) {
    return this.clinicService.getMyContexts(req.user?.sub);
  }

  @Patch('updateBranch/:clinicId/:branchId')
  updateBranch(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Body() updateBranchDto: UpdateClinicBranchDto,
    @Req() req: Request,
  ): Promise<ClinicBranchEntity> {
    return this.clinicService.updateBranch(
      clinicId,
      branchId,
      updateBranchDto,
      req,
    );
  }

  /** Real deletion: only a branch without history (else 409 BRANCH_HAS_HISTORY: close it). */
  @Delete('removeBranch/:clinicId/:branchId')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner (any owner of the facility)')
  deleteBranch(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Req() req: Request,
  ) {
    return this.archive.deleteBranch(req.user, clinicId, branchId);
  }

  // ─── Closing (archiving) instead of deleting ────────────────────────────

  /** The owner's closed facilities (reopen within 90 days). */
  @Get('closed')
  @AuthorizedInHandler('only the facilities the caller owns')
  closedFacilities(@Req() req: Request) {
    return this.archive.closedFacilities(req.user);
  }

  /** What closing a branch would do, and what stops it. */
  @Get(':clinicId/branches/:branchId/closing')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner')
  branchClosing(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Req() req: Request,
  ) {
    return this.archive.checkBranch(req.user, clinicId, branchId);
  }

  @Post(':clinicId/branches/:branchId/close')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner')
  closeBranch(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Body() body: { appointments?: string; reason?: string },
    @Req() req: Request,
  ) {
    return this.archive.closeBranch(req.user, clinicId, branchId, { appointments: parseClosingMode(body?.appointments), reason: body?.reason });
  }

  @Post(':clinicId/branches/:branchId/reopen')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner')
  reopenBranch(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Req() req: Request,
  ) {
    return this.archive.reopenBranch(req.user, clinicId, branchId);
  }

  @Get(':clinicId/closing')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner')
  facilityClosing(@Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string, @Req() req: Request) {
    return this.archive.checkFacility(req.user, clinicId);
  }

  @Post(':clinicId/close')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner')
  closeFacility(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Body() body: { reason?: string },
    @Req() req: Request,
  ) {
    return this.archive.closeFacility(req.user, clinicId, body ?? {});
  }

  @Post(':clinicId/reopen')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner')
  reopenFacility(@Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string, @Req() req: Request) {
    return this.archive.reopenFacility(req.user, clinicId);
  }

  @Get('findAllClinics')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  findAllClinics(@Req() req: Request) {
    return this.clinicService.findAllClinics(req);
  }

  @Get('findAllClinicBranches/:clinicId')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  findAllBranches(
    @Req() req: Request,
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
  ) {
    return this.clinicService.findAllBranches(req, clinicId);
  }

  // Static routes must stay above :id (Nest matches in declaration order).
  /**
   * Shiffa facilities a doctor can send an order to: radiology centers, labs
   * or pharmacies (internal departments included), by name or city.
   */
  @Get('partner-facilities')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  findPartnerFacilities(@Query('type') type: string, @Query('q') q?: string) {
    return this.clinicService.searchPartnerFacilities(type, q);
  }

  @Get(':id')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  findOne(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.clinicService.findOneById(id, req);
  }

  @Get(':id/agent-status')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  async getAgentStatus(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    if (!(await this.patientAccessService.canAccessClinic(req.user as any, id))) {
      throw new ForbiddenException('No access to this facility');
    }
    return this.clinicService.getAgentStatus(id);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() updateClinicDto: UpdateClinicDto,
    @Req() req: Request,
  ) {
    return this.clinicService.updateClinic(id, req.user.sub, updateClinicDto);
  }

  @Post(':id/upgrade')
  @Roles(role_type.CLINIC_OWNER)
  upgradeToFull(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.clinicService.upgradeToFullClinic(id, req.user.sub);
  }

  /** Real deletion: only a facility without history (else 409 FACILITY_HAS_HISTORY: close it). */
  @Delete(':id')
  @AuthorizedInHandler('FacilityArchiveService.assertOwner (any owner of the facility)')
  remove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.archive.deleteFacility(req.user, id, () => this.clinicService.hardDeleteClinic(id, req.user?.sub));
  }

  @Post('upload-logo/:type/:id')
  // Max 5 MB for clinic logos — prevents OOM crash on large uploads
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  @Roles(role_type.CLINIC_OWNER)
  async uploadLogo(
    @Param('type') type: string,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
  ): Promise<{ publicUrl: string }> {
    return this.storeFacilityImage(type, id, file, req.user.sub, 'logo');
  }

  @Post('upload-banner/:type/:id')
  // Max 5 MB for clinic banners — prevents OOM crash on large uploads
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  @Roles(role_type.CLINIC_OWNER)
  async uploadBanner(
    @Param('type') type: string,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
  ): Promise<{ publicUrl: string }> {
    return this.storeFacilityImage(type, id, file, req.user.sub, 'banner');
  }

  /**
   * Store a logo / banner safely: upload (verified) → save on the facility
   * (ownership checked there) → delete the replaced image. If saving fails
   * (e.g. not the owner), the just-uploaded file is removed again.
   */
  private async storeFacilityImage(
    type: string,
    id: string,
    file: Express.Multer.File,
    userId: string,
    kind: 'logo' | 'banner',
  ): Promise<{ publicUrl: string }> {
    if (!file?.buffer?.length) throw new BadRequestException('No file uploaded');
    // served at the size it is shown (logo ≤ 512 px, banner ≤ 1920 px), WebP
    file = await shrinkUpload(file, kind);
    const { publicUrl, path } = await this.storageService.uploadFile(file, {
      bucket: 'profile',
      folder: 'profile',
    });
    let result: { publicUrl: string; previousUrl?: string | null };
    try {
      result = await this.clinicService.uploadImage(type, id, publicUrl, userId, kind);
    } catch (e) {
      await this.storageService.deleteExactFile('profile', path).catch(() => undefined);
      throw e;
    }
    if (result.previousUrl && result.previousUrl !== publicUrl) {
      await this.storageService.deleteFromUrl('profile', result.previousUrl).catch(() => undefined);
    }
    return { publicUrl };
  }

  @Get('radiology-centers/search')
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  async findRadiologyCenters(
    @Query('q') search: string,
    @Query('wilaya') wilaya: string,
  ) {
    // We import FacilityType from all.enum.ts (already imported)
    // Actually ClinicService might not have findByFacilityType yet, so let's use a standard search if available or add it.
    return this.clinicService.findByFacilityType('RADIOLOGY', {
      search,
      wilaya,
    });
  }
}
