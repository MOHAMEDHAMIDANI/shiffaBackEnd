import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  SetMetadata,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { AdminCatalogService } from './admin-catalog.service';
import { AdminAuditInterceptor } from './audit/admin-audit.interceptor';

/** Global catalogs shared by every facility. Platform admins only. */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/catalogs')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.SUPER_ADMIN, role_type.ADMIN)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@UseInterceptors(AdminAuditInterceptor)
export class AdminCatalogController {
  constructor(private readonly catalogs: AdminCatalogService) {}

  @Get('stats')
  stats() {
    return this.catalogs.stats();
  }

  @Get('medications')
  medications(@Query() q: any) {
    return this.catalogs.listMedications(q);
  }

  @Post('medications')
  createMedication(@Body() body: any) {
    return this.catalogs.createMedication(body);
  }

  @Patch('medications/:id')
  updateMedication(@Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.catalogs.updateMedication(id, body);
  }

  @Get('medical')
  medical(@Query() q: any) {
    return this.catalogs.listMedical(q);
  }

  @Post('medical')
  createMedical(@Body() body: any) {
    return this.catalogs.createMedical(body);
  }

  @Patch('medical/:id')
  updateMedical(@Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.catalogs.updateMedical(id, body);
  }
}
