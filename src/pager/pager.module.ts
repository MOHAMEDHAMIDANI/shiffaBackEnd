import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PageAlertEntity } from './page-alert.entity';
import { PagerService } from './pager.service';
import { PagerController } from './pager.controller';

/** NotificationModule (gateway) and PgBossModule are global. */
@Module({
  imports: [TypeOrmModule.forFeature([PageAlertEntity])],
  controllers: [PagerController],
  providers: [PagerService],
  exports: [PagerService],
})
export class PagerModule {}
