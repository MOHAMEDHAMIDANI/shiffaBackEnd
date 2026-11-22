import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Query,
  SetMetadata,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsString } from 'class-validator';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { AdminModerationService } from './admin-moderation.service';
import { AdminAuditInterceptor } from './audit/admin-audit.interceptor';

class HiddenDto {
  @IsBoolean()
  hidden: boolean;
}

class StatusDto {
  @IsString()
  status: string;
}

/** Reviews and community requests posted by users. Platform admins only. */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/moderation')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.SUPER_ADMIN, role_type.ADMIN)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@UseInterceptors(AdminAuditInterceptor)
export class AdminModerationController {
  constructor(private readonly moderation: AdminModerationService) {}

  @Get('reviews')
  reviews(@Query() q: any) {
    return this.moderation.listReviews(q);
  }

  @Patch('reviews/:id')
  setHidden(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HiddenDto) {
    return this.moderation.setReviewHidden(id, dto.hidden);
  }

  @Delete('reviews/:id')
  deleteReview(@Param('id', ParseUUIDPipe) id: string) {
    return this.moderation.deleteReview(id);
  }

  @Get('community')
  community(@Query() q: any) {
    return this.moderation.listCommunity(q);
  }

  @Get('community/:id/responses')
  responses(@Param('id', ParseUUIDPipe) id: string) {
    return this.moderation.communityResponses(id);
  }

  @Patch('community/:id')
  setStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.moderation.setCommunityStatus(id, dto.status);
  }

  @Delete('community/:id')
  deleteCommunity(@Param('id', ParseUUIDPipe) id: string) {
    return this.moderation.deleteCommunity(id);
  }
}
