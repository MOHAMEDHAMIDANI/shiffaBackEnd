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
  Res,
  SetMetadata,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import { diskStorage } from 'multer';
import { tmpdir } from 'os';
import { randomUUID } from 'crypto';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { AdminAuditInterceptor } from 'src/admin/audit/admin-audit.interceptor';
import { APP_RELEASE_MAX_BYTES, AppReleaseService } from './app-release.service';

/** APKs go to a temp file first (never 200 MB in memory), then are streamed to storage. */
const APK_UPLOAD = {
  storage: diskStorage({
    destination: tmpdir(),
    filename: (_req, _file, cb) => cb(null, `shiffa-apk-${randomUUID()}.upload`),
  }),
  limits: { fileSize: APP_RELEASE_MAX_BYTES, files: 1 },
};

/** Platform admins upload the Android builds that the site offers for download. */
@ApiTags('Admin')
@ApiBearerAuth()
@Controller('admin/app-releases')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.SUPER_ADMIN, role_type.ADMIN)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
@UseInterceptors(AdminAuditInterceptor)
export class AdminAppReleaseController {
  constructor(private readonly releases: AppReleaseService) {}

  @Get()
  list() {
    return this.releases.list();
  }

  @Post()
  @UseInterceptors(FileInterceptor('file', APK_UPLOAD))
  create(@UploadedFile() file: any, @Body() body: any, @Req() req: any) {
    return this.releases.create(file, body, req.user?.sub);
  }

  /** The server downloads the APK from the EAS "Download build" link (no browser upload). */
  @Post('from-url')
  createFromUrl(@Body() body: any, @Req() req: any) {
    return this.releases.createFromUrl(body?.url, body, req.user?.sub);
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    return this.releases.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.releases.remove(id);
  }
}

/** What the site's download page and the installed app read. */
@ApiTags('Public')
@Controller('public/app')
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
export class PublicAppReleaseController {
  constructor(private readonly releases: AppReleaseService) {}

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('latest')
  async latest(@Query('platform') platform?: string) {
    return { release: await this.releases.latest(platform === 'android' || !platform ? 'android' : platform) };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Get('download/:id')
  async download(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { release, stream, size } = await this.releases.download(id);
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', `attachment; filename="shiffa-${release.versionName}.apk"`);
    if (size) res.setHeader('Content-Length', String(size));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-SHA256', release.sha256);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }
}
