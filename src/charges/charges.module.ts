import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { ChargeEntity } from './charge.entity';
import { ChargeItemEntity } from './charge-item.entity';
import { ChargePaymentEntity } from './charge-payment.entity';
import { ChargePresetEntity } from './charge-preset.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ChargesService } from './charges.service';
import { ChargesController } from './charges.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ChargeEntity,
      ChargeItemEntity,
      ChargePaymentEntity,
      ChargePresetEntity,
      ClinicEntity,
    ]),
    JwtModule.register({}),
    ConfigModule,
  ],
  controllers: [ChargesController],
  providers: [ChargesService],
  exports: [ChargesService], // export so analytics module can hook in
})
export class ChargesModule {}
