import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminModule } from 'src/admin/admin.module';
import { AppReleaseEntity } from './app-release.entity';
import { AppReleaseService } from './app-release.service';
import { AdminAppReleaseController, PublicAppReleaseController } from './app-release.controller';

/** Mobile app builds offered on the site (no app stores). */
@Module({
  imports: [TypeOrmModule.forFeature([AppReleaseEntity]), AdminModule],
  controllers: [AdminAppReleaseController, PublicAppReleaseController],
  providers: [AppReleaseService],
})
export class AppReleaseModule {}
