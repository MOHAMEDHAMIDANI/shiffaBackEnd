import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServiceUnitEntity } from './entity/service_unit.entity';
import { ServiceUnitService } from './service-unit.service';
import { ServiceUnitController } from './service-unit.controller';
import { SubscriptionModule } from 'src/subscription/subscription.module';

@Module({
  imports: [TypeOrmModule.forFeature([ServiceUnitEntity]), SubscriptionModule],
  providers: [ServiceUnitService],
  controllers: [ServiceUnitController],
  exports: [ServiceUnitService],
})
export class ServiceUnitModule {}

