import {
  Body,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { DoctorLeaveService } from './doctor_leave.service';
import { CreateDoctorLeaveRequestDto } from './dto/create-doctor_leave.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, leave_request_status } from 'src/common/enum/all.enum';
import { Request } from 'express';
import { ReviewDoctorLeaveRequestDto } from './dto/review-doctor_leave.dto';

@Controller('doctor-leave')
@UseGuards(AuthGuard, RolesGuard)
export class DoctorLeaveController {
  constructor(private readonly service: DoctorLeaveService) {}

  @Post()
  create(@Req() req: Request, @Body() dto: CreateDoctorLeaveRequestDto) {
    return this.service.create(dto, req.user);
  }

  @Get()
  @Roles(role_type.CLINIC_OWNER)
  findForOwner(
    @Req() req: Request,
    @Query(
      'status',
      new ParseEnumPipe(leave_request_status, { optional: true }),
    )
    status?: leave_request_status,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedPage = page ? parseInt(page, 10) : undefined;
    const parsedLimit = limit ? parseInt(limit, 10) : undefined;

    return this.service.findForOwner(req.user?.sub, {
      status,
      page: Number.isNaN(parsedPage) ? undefined : parsedPage,
      limit: Number.isNaN(parsedLimit) ? undefined : parsedLimit,
    });
  }

  @Patch(':id/approve')
  @Roles(role_type.CLINIC_OWNER)
  approve(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.service.approve(id, req.user?.sub);
  }

  @Patch(':id/reject')
  @Roles(role_type.CLINIC_OWNER)
  reject(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
    @Body() dto: ReviewDoctorLeaveRequestDto,
  ) {
    return this.service.reject(id, req.user?.sub, dto);
  }
}
