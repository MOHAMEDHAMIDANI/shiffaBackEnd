import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { MedicalCatalogService } from 'src/medical_catalog/medical_catalog.service';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ParseUUIDPipe } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { MedicationCatalogService } from './medication_catalog.service';
import { CreateMedicationCatalogDto } from './dto/create-medication_catalog.dto';
import { UpdateMedicationCatalogDto } from './dto/update-medication_catalog.dto';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('medication-catalog')
@UseGuards(AuthGuard)
@AuthorizedInHandler('shared reference catalog, clinic-private items via resolveClinicId (membership)')
export class MedicationCatalogController {
  constructor(
    private readonly service: MedicationCatalogService,
    /** Same "does this user belong to this facility" rule as the medical catalog */
    private readonly access: MedicalCatalogService,
  ) {}

  /** Global catalog: platform admins only. */
  @Post()
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  create(@Body() dto: CreateMedicationCatalogDto) {
    return this.service.create(dto);
  }

  @Post('private')
  async createPrivate(
    @Req() req: any,
    @Body() dto: any,
    @Query('clinicId') clinicId: string,
  ) {
    const id = await this.access.resolveClinicId(req.user?.sub, clinicId);
    return this.service.createPrivate(id, req.user?.sub, dto);
  }

  @Get('private/all')
  async findAllPrivate(@Req() req: any, @Query('clinicId') clinicId: string) {
    const id = await this.access.resolveClinicId(req.user?.sub, clinicId);
    return this.service.findAllPrivate(id);
  }

  @Patch('private/:id')
  async updatePrivate(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: any,
    @Query('clinicId') clinicId: string,
  ) {
    const cid = await this.access.resolveClinicId(req.user?.sub, clinicId);
    return this.service.updatePrivate(id, cid, dto);
  }

  @Delete('private/:id')
  async removePrivate(
    @Req() req: any,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('clinicId') clinicId: string,
  ) {
    const cid = await this.access.resolveClinicId(req.user?.sub, clinicId);
    return this.service.removePrivate(id, cid);
  }

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Get('search')
  async search(
    @Req() req: any,
    @Query('q') query: string,
    @Query('limit') limit?: number,
    @Query('clinicId') clinicId?: string,
  ) {
    // A clinic's private medications only for its members (else the shared catalog only).
    const verifiedClinicId = clinicId
      ? await this.access.resolveClinicId(req.user?.sub, clinicId).catch(() => undefined)
      : undefined;
    return this.service.search(
      query || '',
      limit ? Number(limit) : undefined,
      verifiedClinicId,
    );
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMedicationCatalogDto,
  ) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
