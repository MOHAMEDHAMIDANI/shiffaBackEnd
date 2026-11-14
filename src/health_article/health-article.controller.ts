import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { HealthArticleService } from './health-article.service';
import { CreateHealthArticleDto } from './dto/create-health-article.dto';
import { UpdateHealthArticleDto } from './dto/update-health-article.dto';
import { QueryHealthArticleDto } from './dto/query-health-article.dto';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { AuthGuard } from '../auth/auth.guard';
import { role_type } from '../common/enum/all.enum';

@Controller()
export class HealthArticleController {
  constructor(private readonly articleService: HealthArticleService) {}

  // ─── Public Endpoints ─────────────────────────────────────────────────────────

  @Public()
  @Get('health-library')
  getPublishedArticles(@Query() query: QueryHealthArticleDto) {
    return this.articleService.findPublished(query);
  }

  @Public()
  @Get('health-library/:slug')
  getArticleBySlug(@Param('slug') slug: string) {
    return this.articleService.findBySlug(slug);
  }

  // ─── Admin Endpoints ──────────────────────────────────────────────────────────

  @Get('admin/health-library')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  adminGetArticles(@Query() query: QueryHealthArticleDto) {
    return this.articleService.findAll(query);
  }

  @Get('admin/health-library/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  adminGetArticle(@Param('id') id: string) {
    return this.articleService.findOne(id);
  }

  @Post('admin/health-library')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  adminCreateArticle(
    @Req() req: any,
    @Body() dto: CreateHealthArticleDto,
  ) {
    const adminId = req.user?.sub || req.user?.id;
    return this.articleService.create(dto, adminId);
  }

  @Patch('admin/health-library/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  adminUpdateArticle(
    @Param('id') id: string,
    @Body() dto: UpdateHealthArticleDto,
  ) {
    return this.articleService.update(id, dto);
  }

  @Delete('admin/health-library/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  adminDeleteArticle(@Param('id') id: string) {
    return this.articleService.remove(id);
  }

  @Patch('admin/health-library/:id/publish')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  adminTogglePublish(@Param('id') id: string) {
    return this.articleService.togglePublish(id);
  }
}
