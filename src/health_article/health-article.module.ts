import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthArticleEntity } from './entity/health-article.entity';
import { HealthArticleService } from './health-article.service';
import { HealthArticleController } from './health-article.controller';

@Module({
  imports: [TypeOrmModule.forFeature([HealthArticleEntity])],
  controllers: [HealthArticleController],
  providers: [HealthArticleService],
  exports: [HealthArticleService],
})
export class HealthArticleModule {}
