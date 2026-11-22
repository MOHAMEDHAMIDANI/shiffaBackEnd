import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { NavCountsController } from './nav-counts.controller';

@Module({
  imports: [ConfigModule, JwtModule.register({})],
  controllers: [NavCountsController],
})
export class NavCountsModule {}
