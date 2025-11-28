import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { DoctorService } from './doctor.service';
import { CreateDoctorDto } from './dto/create-doctor.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { Request } from 'express';

@Controller('doctor')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.CLINIC_OWNER)
export class DoctorController {
  constructor(private readonly service: DoctorService) {}

  @Post()
  create(@Req() req: Request, @Body() dto: CreateDoctorDto) {
    const ownerId = req.user?.sub;
    return this.service.create(dto, ownerId);
  }

  @Post('raw')
  createRaw(@Body() payload: Record<string, any>) {
    return this.service.createRaw(payload);
  }

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
    @Body() dto: UpdateDoctorDto,
  ) {
    const ownerId = req.user?.sub;
    return this.service.update(id, dto, ownerId);
  }

  @Patch('raw/:id')
  updateRaw(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() payload: Record<string, any>,
  ) {
    return this.service.updateRaw(id, payload);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
  }
}
