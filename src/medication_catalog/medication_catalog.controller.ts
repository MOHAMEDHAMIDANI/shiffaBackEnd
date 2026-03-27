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

@Controller('medication-catalog')
@UseGuards(AuthGuard)
export class MedicationCatalogController {
  constructor(private readonly service: MedicationCatalogService) {}

  @Post()
  create(@Body() dto: CreateMedicationCatalogDto) {
    return this.service.create(dto);
  }

  @Post('private')
  createPrivate(
    @Req() req: any,
    @Body() dto: any,
    @Query('clinicId') clinicId: string,
  ) {
    return this.service.createPrivate(clinicId, req.user?.sub, dto);
  }

  @Get('private/all')
  findAllPrivate(@Query('clinicId') clinicId: string) {
    return this.service.findAllPrivate(clinicId);
  }

  @Patch('private/:id')
  updatePrivate(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: any,
    @Query('clinicId') clinicId: string,
  ) {
    return this.service.updatePrivate(id, clinicId, dto);
  }

  @Delete('private/:id')
  removePrivate(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('clinicId') clinicId: string,
  ) {
    return this.service.removePrivate(id, clinicId);
  }

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Get('search')
  search(
    @Query('q') query: string,
    @Query('limit') limit?: number,
    @Query('clinicId') clinicId?: string,
  ) {
    return this.service.search(
      query || '',
      limit ? Number(limit) : undefined,
      clinicId,
    );
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateMedicationCatalogDto,
  ) {
    return this.service.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
