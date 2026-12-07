import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { LeavePolicyEntity } from './leave-policy.entity';
import { LeaveBalanceService } from './leave-balance.service';
import { LeaveController } from './leave.controller';

/** Leave policy per facility and the balance engine shared by doctors and staff. */
@Module({
  imports: [TypeOrmModule.forFeature([LeavePolicyEntity]), JwtModule],
  controllers: [LeaveController],
  providers: [LeaveBalanceService],
  exports: [LeaveBalanceService],
})
export class LeaveModule {}
