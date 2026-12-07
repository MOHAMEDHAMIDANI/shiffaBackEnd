import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { RolesGuard } from 'src/common/guards/roles.guard';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { MedicalCatalogService } from './medical_catalog.service';
import { catalog_item_type } from 'src/common/enum/all.enum';
import { CreateClinicCatalogItemDto } from './dto/create-clinic-catalog-item.dto';
import { UpdateClinicCatalogItemDto } from './dto/update-clinic-catalog-item.dto';
import { CreateMedicalCatalogDto } from './dto/create-medical-catalog.dto';
import { MergeClinicCatalogItemDto } from './dto/merge-clinic-catalog-item.dto';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('medical-catalog')
@UseGuards(AuthGuard)
@AuthorizedInHandler('shared reference catalog, clinic items via MedicalCatalogService.resolveClinicId (membership)')
export class MedicalCatalogController {
  constructor(private readonly service: MedicalCatalogService) {}

  private extractClinicId(
    req: any,
    queryClinicId?: string,
  ): string | undefined {
    return (
      queryClinicId ||
      req.headers?.['x-clinic-id'] ||
      req.headers?.['X-Clinic-Id'] ||
      req.user?.activeFacilityId ||
      undefined
    );
  }

  @Get('search')
  search(
    @Req() req: any,
    @Query('type') type: catalog_item_type,
    @Query('q') query?: string,
    @Query('limit') limit?: number,
    @Query('category') category?: string,
    @Query('clinicId') clinicId?: string,
  ) {
    const userId = req.user?.sub;
    const resolvedClinicId = this.extractClinicId(req, clinicId);
    return this.service.search(
      query || '',
      type,
      userId,
      resolvedClinicId,
      limit ? Number(limit) : 15,
      category,
    );
  }

  @Get('clinic/all')
  findAllClinicItems(
    @Req() req: any,
    @Query('type') type?: catalog_item_type,
    @Query('clinicId') clinicId?: string,
  ) {
    const userId = req.user?.sub;
    const resolvedClinicId = this.extractClinicId(req, clinicId);
    return this.service.findAllClinicItems(userId, type, resolvedClinicId);
  }

  @Post('clinic')
  createClinicItem(
    @Req() req: any,
    @Body() dto: CreateClinicCatalogItemDto,
    @Query('clinicId') clinicId?: string,
    @Query('force') force?: string,
  ) {
    const userId = req.user?.sub;
    const resolvedClinicId = this.extractClinicId(req, clinicId);
    const isForce = force === 'true' || force === '1';
    return this.service.createClinicItem(
      userId,
      dto,
      resolvedClinicId,
      isForce,
    );
  }

  @Patch('clinic/:id')
  updateClinicItem(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicCatalogItemDto,
    @Query('clinicId') clinicId?: string,
  ) {
    const userId = req.user?.sub;
    const resolvedClinicId = this.extractClinicId(req, clinicId);
    return this.service.updateClinicItem(userId, id, dto, resolvedClinicId);
  }

  @Delete('clinic/:id')
  deleteClinicItem(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('clinicId') clinicId?: string,
  ) {
    const userId = req.user?.sub;
    const resolvedClinicId = this.extractClinicId(req, clinicId);
    return this.service.deleteClinicItem(userId, id, resolvedClinicId);
  }

  @Post('clinic/merge')
  mergeClinicItems(
    @Req() req: any,
    @Body() dto: MergeClinicCatalogItemDto,
    @Query('clinicId') clinicId?: string,
  ) {
    const userId = req.user?.sub;
    const resolvedClinicId = this.extractClinicId(req, clinicId);
    return this.service.mergeClinicItems(
      userId,
      dto.sourceId,
      dto.targetId,
      resolvedClinicId,
    );
  }

  @Post('usage/:id')
  incrementUsage(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('isClinic') isClinic?: string,
  ) {
    return this.service.incrementUsage(id, isClinic !== 'false');
  }

  /** Global catalog: platform admins only. */
  @Post('global')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  createGlobal(@Body() dto: CreateMedicalCatalogDto) {
    return this.service.createGlobal(dto);
  }
}
