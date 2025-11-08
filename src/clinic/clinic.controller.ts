import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  ParseUUIDPipe,
  UseGuards,
  Res,
  Req,
} from '@nestjs/common';
import { ClinicService } from './clinic.service';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';
import { Roles } from 'src/common/decorators/roles.decorator';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { role_type } from 'src/common/enum/all.enum';
import { AuthGuard } from 'src/auth/auth.guard';
import { CreateBranchDto } from 'src/clinic_branch/dto/create-clinic_branch.dto';
import { UpdateClinicBranchDto } from 'src/clinic_branch/dto/update-clinic_branch.dto';
import { Request } from 'express';

@Controller('clinic')
@UseGuards(AuthGuard)
export class ClinicController {
  constructor(private readonly clinicService: ClinicService) { }

  @Post('createClinicWithFirstBranch')
  @UseGuards(RolesGuard)
  @Roles(role_type.CLINIC_OWNER)
  createClinicWithFirstBranch(@Body() createClinicDto: CreateClinicDto, @Req() req: Request) {
    return this.clinicService.createClinicWithFirstBranch(createClinicDto, req);
  }
  @Post('createBranchToClinic/:clinicId')
  @UseGuards(RolesGuard)
  @Roles(role_type.CLINIC_OWNER)
  createBranch(@Body() createBranchDto: CreateBranchDto, @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string, @Req() req : Request) {
    return this.clinicService.createBranch(clinicId, createBranchDto, req);
  }
  @Patch('updateBranch/:clinicId/:branchId')
  @UseGuards(RolesGuard)
  @Roles(role_type.CLINIC_OWNER)
  updateBranch(
    @Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string,
    @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string,
    @Body() updateBranchDto: UpdateClinicBranchDto,
    @Req() req : Request,
  ) {
    return this.clinicService.updateBranch(clinicId, branchId, updateBranchDto, req);
  }
  @Delete('removeBranch/:clinicId/:branchId')
  @UseGuards(RolesGuard)
  @Roles(role_type.CLINIC_OWNER)
  deleteBranch(@Param('clinicId', new ParseUUIDPipe({ version: '4' })) clinicId: string, @Param('branchId', new ParseUUIDPipe({ version: '4' })) branchId: string, @Req() req : Request) {
    return this.clinicService.deleteBranch(clinicId, branchId, req);
  }
  @Get()
  findAll() {
    return this.clinicService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.clinicService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateClinicDto,
  ) {
    return this.clinicService.update(id, dto);
  }

  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.clinicService.remove(id);
  }
}
