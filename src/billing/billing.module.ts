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
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { BillingService } from './billing.service';
import { InvoicePdfService } from './invoice-pdf.service';
import { BillingReportsService } from './billing-reports.service';
import { OverdueTrackingJob } from './overdue-tracking.job';
import { BillingController } from './billing.controller';
import { VisitBillingController } from './visit-billing.controller';
import { VisitBillingService } from './visit-billing.service';
import { ReceiptPdfService } from './receipt-pdf.service';
// StorageModule is @Global() — no need to import it explicitly here
import { ConfigModule } from '@nestjs/config';
import { PatientModule } from 'src/patient/patient.module';
import { forwardRef } from '@nestjs/common';
import { PrescriptionPrintConfigModule } from 'src/prescription_print_config/prescription_print_config.module';

@Module({
  imports: [
    PrescriptionPrintConfigModule,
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
      PatientEntity,
    ]),
    JwtModule,
    ConfigModule,
    forwardRef(() => PatientModule),
  ],
  controllers: [BillingController, VisitBillingController],
  providers: [
    BillingService,
    InvoicePdfService,
    BillingReportsService,
    OverdueTrackingJob,
    VisitBillingService,
    ReceiptPdfService,
  ],
  exports: [BillingService, InvoicePdfService, BillingReportsService, VisitBillingService],
})
export class BillingModule {}
