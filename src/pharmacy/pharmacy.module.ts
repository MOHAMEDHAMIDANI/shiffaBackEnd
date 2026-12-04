import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicStaffModule } from 'src/clinic_staff/clinic_staff.module';
import { MedicationCatalogEntity } from 'src/medication_catalog/entity/medication_catalog.entity';
import { PharmacyAccessGuard } from './common/pharmacy-access.guard';
import { PharmacySequenceEntity } from './sequence/pharmacy-sequence.entity';
import { PharmacySequenceService } from './sequence/pharmacy-sequence.service';
import { PharmacySettingsEntity } from './settings/pharmacy-settings.entity';
import { PharmacySettingsService } from './settings/pharmacy-settings.service';
import { PharmacySettingsController } from './settings/pharmacy-settings.controller';
import { PricingService } from './pricing/pricing.service';
import { PharmacyProductEntity } from './products/entity/pharmacy-product.entity';
import { PharmacyLotEntity } from './products/entity/pharmacy-lot.entity';
import { ProductsService } from './products/products.service';
import { ProductsController } from './products/products.controller';
import { PharmacyStockMovementEntity } from './stock/entity/pharmacy-stock-movement.entity';
import { StockLedgerService } from './stock/stock-ledger.service';
import { StockService } from './stock/stock.service';
import { StockController } from './stock/stock.controller';
import { PharmacyStockAlertListener } from './stock/pharmacy-stock-alert.listener';
import { PharmacyExpiryScheduler } from './stock/pharmacy-expiry.scheduler';
import { CreditReminderScheduler } from './credits/credit-reminder.scheduler';
import { LegacyStockMigrationService } from './import/legacy-stock-migration.service';
import { ImportController } from './import/import.controller';
import { PharmacySupplierEntity, SupplierLedgerEntryEntity } from './purchasing/entity/supplier.entity';
import { PurchaseOrderEntity, PurchaseOrderItemEntity } from './purchasing/entity/purchase-order.entity';
import { GoodsReceiptEntity, GoodsReceiptItemEntity } from './purchasing/entity/goods-receipt.entity';
import { SupplierReturnEntity, SupplierReturnItemEntity } from './purchasing/entity/supplier-return.entity';
import { SupplierLedgerService } from './purchasing/supplier-ledger.service';
import { SuppliersService } from './purchasing/suppliers.service';
import { PurchaseOrdersService } from './purchasing/purchase-orders.service';
import { GoodsReceiptsService } from './purchasing/goods-receipts.service';
import { SupplierReturnsService } from './purchasing/supplier-returns.service';
import { PurchasingController } from './purchasing/purchasing.controller';
import { ImportJobEntity } from './import/import-job.entity';
import { FileImportService } from './import/file-import.service';
import { CashMovementEntity, CashRegisterEntity, CashSessionEntity } from './cash/entity/cash.entity';
import { CashService } from './cash/cash.service';
import { CashController } from './cash/cash.controller';
import {
  CustomerReturnEntity,
  CustomerReturnItemEntity,
  HeldSaleEntity,
  PharmacySaleEntity,
  PharmacySaleItemEntity,
  PharmacySalePaymentEntity,
} from './sales/entity/sale.entity';
import { SalesService } from './sales/sales.service';
import { SalesController } from './sales/sales.controller';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { PrescriptionModule } from 'src/prescription/prescription.module';
import {
  ExternalPrescriptionEntity,
  ExternalPrescriptionItemEntity,
  PrescriptionAccessLogEntity,
  PrescriptionDispenseEntity,
  PrescriptionDispenseItemEntity,
  PsychotropeRegisterEntryEntity,
} from './dispensing/entity/dispensing.entity';
import { DispensingService } from './dispensing/dispensing.service';
import { DispensingController } from './dispensing/dispensing.controller';
import { PharmacyRxCopyEntity } from './rx-copy/rx-copy.entity';
import { PharmacyRxCopyService } from './rx-copy/rx-copy.service';
import { PharmacyRxCopyController } from './rx-copy/rx-copy.controller';
import { PharmacyChatService } from './chat/pharmacy-chat.service';
import { PharmacyChatController } from './chat/pharmacy-chat.controller';
import { ChatSystemModule } from 'src/chat_message/chat_system.module';
import { PatientAddressEntity, PatientFavoritePharmacyEntity, RxPromptEntity, RxRequestEntity } from './rx-journey/entity/rx-journey.entity';
import { PharmacyMatchingService } from './matching/pharmacy-matching.service';
import { PharmacyBranchStockEntity } from './stock/entity/pharmacy-branch-stock.entity';
import { RxJourneyListeners } from './rx-journey/rx-journey.listeners';
import { RxRequestNotifier } from './rx-journey/rx-request-notifier';
import { PatientRxService } from './rx-journey/patient-rx.service';
import { PatientRxController } from './rx-journey/patient-rx.controller';
import { DoctorRxController } from './rx-journey/doctor-rx.controller';
import { PharmacyRxRequestsService } from './rx-journey/pharmacy-rx-requests.service';
import { PharmacyRxRequestsController } from './rx-journey/pharmacy-rx-requests.controller';
import { RxRequestScheduler } from './rx-journey/rx-request.scheduler';
import { DeliveryTrackingPointEntity, PharmacyDeliveryEntity } from './delivery/entity/pharmacy-delivery.entity';
import { DELIVERY_PROVIDERS, InternalCourierProvider } from './delivery/delivery-provider';
import { DeliveriesService } from './delivery/deliveries.service';
import { DeliveriesController } from './delivery/deliveries.controller';
import { PharmacyAvailabilityController } from './matching/pharmacy-availability.controller';
import { ChifaClaimEntity, ChifaClaimLineEntity, InsuranceOrganismEntity, PatientInsuranceEntity } from './chifa/entity/chifa.entity';
import { ChifaService } from './chifa/chifa.service';
import { ChifaController } from './chifa/chifa.controller';
import { CreditLedgerEntryEntity, CustomerAccountEntity } from './credits/entity/credit.entity';
import { CreditLedgerService } from './credits/credit-ledger.service';
import { CreditsService } from './credits/credits.service';
import { CreditsController, PatientBalancesController } from './credits/credits.controller';
import { InventoryCountEntity, InventorySessionEntity } from './inventory/entity/inventory.entity';
import { InventoryService } from './inventory/inventory.service';
import { InventoryController } from './inventory/inventory.controller';
import { PharmacyAnalyticsService } from './analytics/analytics.service';
import { PharmacyReportsService } from './analytics/pharmacy-reports.service';
import { PharmacyAnalyticsController } from './analytics/analytics.controller';

/**
 * Pharmacy back office (XpertPharm plan, d:\XpertPharm). Submodules are added
 * sprint by sprint: S0 foundations, S1 products / lots / stock ledger,
 * S2 purchasing (suppliers, orders, receipts, returns) and imports, S3 cash + POS,
 * S4 dispensing + prescriber chat, S5 patient prescription journey, S6 Chifa,
 * S7 customer credits + physical inventory, S8 analytics + reports.
 */
@Module({
  imports: [
    ChatSystemModule,
    TypeOrmModule.forFeature([
      PharmacyBranchStockEntity,
      PharmacySequenceEntity,
      PharmacySettingsEntity,
      PharmacyProductEntity,
      PharmacyLotEntity,
      PharmacyStockMovementEntity,
      MedicationCatalogEntity,
      PharmacySupplierEntity,
      SupplierLedgerEntryEntity,
      PurchaseOrderEntity,
      PurchaseOrderItemEntity,
      GoodsReceiptEntity,
      GoodsReceiptItemEntity,
      SupplierReturnEntity,
      SupplierReturnItemEntity,
      ImportJobEntity,
      CashRegisterEntity,
      CashSessionEntity,
      CashMovementEntity,
      PharmacySaleEntity,
      PharmacySaleItemEntity,
      PharmacySalePaymentEntity,
      HeldSaleEntity,
      CustomerReturnEntity,
      CustomerReturnItemEntity,
      PrescriptionDispenseEntity,
      PharmacyRxCopyEntity,
      PrescriptionDispenseItemEntity,
      ExternalPrescriptionEntity,
      ExternalPrescriptionItemEntity,
      PsychotropeRegisterEntryEntity,
      PrescriptionAccessLogEntity,
      RxPromptEntity,
      RxRequestEntity,
      PatientFavoritePharmacyEntity,
      PatientAddressEntity,
      PharmacyDeliveryEntity,
      DeliveryTrackingPointEntity,
      InsuranceOrganismEntity,
      PatientInsuranceEntity,
      ChifaClaimEntity,
      ChifaClaimLineEntity,
      CustomerAccountEntity,
      CreditLedgerEntryEntity,
      InventorySessionEntity,
      InventoryCountEntity,
    ]),
    PatientModule,
    ClinicStaffModule,
    PrescriptionModule,
  ],
  controllers: [PharmacySettingsController, ProductsController, StockController, ImportController, PurchasingController, CashController, SalesController, DispensingController, PharmacyRxCopyController, PharmacyChatController, PatientRxController, DoctorRxController, PharmacyRxRequestsController, DeliveriesController, PharmacyAvailabilityController, ChifaController, CreditsController, PatientBalancesController, InventoryController, PharmacyAnalyticsController],
  providers: [
    PharmacyAccessGuard,
    PharmacySequenceService,
    PharmacySettingsService,
    PricingService,
    StockLedgerService,
    ProductsService,
    StockService,
    PharmacyStockAlertListener,
    PharmacyExpiryScheduler,
    CreditReminderScheduler,
    LegacyStockMigrationService,
    SupplierLedgerService,
    SuppliersService,
    PurchaseOrdersService,
    GoodsReceiptsService,
    SupplierReturnsService,
    FileImportService,
    CashService,
    SalesService,
    QrBarcodeService,
    DispensingService,
    PharmacyRxCopyService,
    PharmacyChatService,
    PharmacyMatchingService,
    RxJourneyListeners,
    RxRequestNotifier,
    PatientRxService,
    PharmacyRxRequestsService,
    RxRequestScheduler,
    InternalCourierProvider,
    // Register new delivery providers here (plan step 09 §3)
    { provide: DELIVERY_PROVIDERS, useFactory: (internal: InternalCourierProvider) => [internal], inject: [InternalCourierProvider] },
    DeliveriesService,
    ChifaService,
    CreditLedgerService,
    CreditsService,
    InventoryService,
    PharmacyAnalyticsService,
    PharmacyReportsService,
  ],
  exports: [
    PharmacyAccessGuard,
    PharmacySequenceService,
    PharmacySettingsService,
    PricingService,
    StockLedgerService,
    ProductsService,
    CashService,
    SalesService,
    DispensingService,
    PharmacyMatchingService,
  ],
})
export class PharmacyModule {}
