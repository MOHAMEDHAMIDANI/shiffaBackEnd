import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { InvoiceEntity } from './entity/invoice.entity';
import { InvoiceItemEntity } from './entity/invoice_item.entity';
import { PriceListEntity } from './entity/price_list.entity';
import { BillingPaymentEntity } from './entity/payment.entity';
import { InsuranceProviderEntity } from './entity/insurance_provider.entity';
import { InsurancePlanEntity } from './entity/insurance_plan.entity';
import { PatientInsuranceEntity } from './entity/patient_insurance.entity';
import { CorporateAccountEntity } from './entity/corporate_account.entity';
import { InvoiceSequenceEntity } from './entity/invoice_sequence.entity';
import { RefundEntity } from './entity/refund.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { BillingService } from './billing.service';
import { InvoicePdfService } from './invoice-pdf.service';
import { BillingReportsService } from './billing-reports.service';
import { OverdueTrackingJob } from './overdue-tracking.job';
import { BillingController } from './billing.controller';
import { SupabaseModule } from 'src/supabase/supabase.module';
import { ConfigModule } from '@nestjs/config';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      InvoiceEntity,
      InvoiceItemEntity,
      PriceListEntity,
      BillingPaymentEntity,
      InsuranceProviderEntity,
      InsurancePlanEntity,
      PatientInsuranceEntity,
      CorporateAccountEntity,
      InvoiceSequenceEntity,
      RefundEntity,
      AncillaryOrderEntity,
    ]),
    JwtModule,
    SupabaseModule,
    ConfigModule,
  ],
  controllers: [BillingController],
  providers: [
    BillingService,
    InvoicePdfService,
    BillingReportsService,
    OverdueTrackingJob,
  ],
  exports: [BillingService, InvoicePdfService, BillingReportsService],
})
export class BillingModule {}
