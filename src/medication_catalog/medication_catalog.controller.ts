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

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Get('search')
  search(@Query('q') query: string, @Query('limit') limit?: number) {
    return this.service.search(query || '', limit ? Number(limit) : undefined);
  }

  @Get('therapeutic-class/:className')
  findByTherapeuticClass(@Param('className') className: string) {
    return this.service.findByTherapeuticClass(className);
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
