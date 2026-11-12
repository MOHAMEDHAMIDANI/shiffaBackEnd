import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { MedicationCatalogEntity } from 'src/medication_catalog/entity/medication_catalog.entity';
import { decimalTransformer } from '../../common/decimal.transformer';
import { PharmacyLotEntity } from './pharmacy-lot.entity';

export enum ProductFamily {
  MEDICAMENT = 'MEDICAMENT',
  PARAPHARMACIE = 'PARAPHARMACIE',
  DISPOSITIF_MEDICAL = 'DISPOSITIF_MEDICAL',
  COSMETIQUE = 'COSMETIQUE',
  ORTHOPEDIE = 'ORTHOPEDIE',
  LAIT_BEBE = 'LAIT_BEBE',
  AUTRE = 'AUTRE',
}

export enum PriceMode {
  /** Regulated drugs: PPA (box sticker) + SHP */
  PPA_SHP = 'PPA_SHP',
  /** Free-priced items: average cost × (1 + margin) × (1 + TVA) */
  MARGIN = 'MARGIN',
  MANUAL = 'MANUAL',
}

export enum ProductStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  DISCONTINUED = 'DISCONTINUED',
}

/** Mirrors the existing `stock_status` values used by clinic stock. */
export enum ProductStockStatus {
  IN_STOCK = 'IN_STOCK',
  LOW_STOCK = 'LOW_STOCK',
  OUT_OF_STOCK = 'OUT_OF_STOCK',
  EXPIRED = 'EXPIRED',
  DISCONTINUED = 'DISCONTINUED',
}

/**
 * Product card (fiche produit) — XpertPharm plan step 02.
 * Quantities live on lots; `totalQuantity`, `nearestExpiry` and `stockStatus`
 * are denormalized and maintained ONLY by StockLedgerService.
 */
@Entity('pharmacy_product')
@Index('IDX_pharmacy_product_clinic_medication', ['clinicId', 'medicationId'])
@Index('IDX_pharmacy_product_clinic_status', ['clinicId', 'stockStatus'])
export class PharmacyProductEntity extends BaseClinicScopedEntity {
  /** null = shared by all branches */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', name: 'medication_id', nullable: true })
  medicationId: string | null;

  @ManyToOne(() => MedicationCatalogEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'medication_id' })
  medication?: MedicationCatalogEntity | null;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Index()
  @Column({ type: 'varchar', length: 255, nullable: true })
  dci: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  dosage: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  form: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  packaging: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  laboratory: string | null;

  @Column({ type: 'varchar', length: 30, default: ProductFamily.MEDICAMENT })
  family: ProductFamily;

  /** EAN-13 / GTIN-14 codes (several per product). GIN-indexed in the migration. */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  barcodes: string[];

  @Column({ type: 'varchar', length: 50, name: 'internal_code', nullable: true })
  internalCode: string | null;

  /** Code from the previous software, used by imports to update instead of duplicating. */
  @Index()
  @Column({ type: 'varchar', length: 100, name: 'legacy_code', nullable: true })
  legacyCode: string | null;

  // ── Pricing ───────────────────────────────────────────────
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'purchase_price_ht', default: 0, transformer: decimalTransformer })
  purchasePriceHT: number;

  /** Weighted average cost (PMP), updated on every receipt. */
  @Column({ type: 'decimal', precision: 12, scale: 4, name: 'average_cost', default: 0, transformer: decimalTransformer })
  averageCost: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: decimalTransformer })
  ppa: number | null;

  /** Overrides pharmacy_settings.shpAmount when set */
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: decimalTransformer })
  shp: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'sale_price', default: 0, transformer: decimalTransformer })
  salePrice: number;

  @Column({ type: 'varchar', length: 10, name: 'price_mode', default: PriceMode.PPA_SHP })
  priceMode: PriceMode;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'margin_rate', nullable: true, transformer: decimalTransformer })
  marginRate: number | null;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'tva_rate', default: 0, transformer: decimalTransformer })
  tvaRate: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'tarif_reference', nullable: true, transformer: decimalTransformer })
  tarifReference: number | null;

  @Column({ type: 'boolean', name: 'is_chifa', default: false })
  isChifa: boolean;

  @Column({ type: 'smallint', name: 'reimbursement_rate', nullable: true })
  reimbursementRate: number | null;

  // ── Regulation ────────────────────────────────────────────
  @Column({ type: 'boolean', name: 'requires_prescription', default: false })
  requiresPrescription: boolean;

  @Column({ type: 'boolean', name: 'is_psychotrope', default: false })
  isPsychotrope: boolean;

  @Column({ type: 'varchar', length: 30, name: 'psychotrope_list', nullable: true })
  psychotropeList: string | null;

  // ── Thresholds & location ────────────────────────────────
  @Column({ type: 'int', name: 'min_stock', default: 0 })
  minStock: number;

  @Column({ type: 'int', name: 'max_stock', nullable: true })
  maxStock: number | null;

  @Column({ type: 'int', name: 'reorder_qty', nullable: true })
  reorderQty: number | null;

  @Column({ type: 'varchar', length: 50, name: 'shelf_location', nullable: true })
  shelfLocation: string | null;

  @Column({ type: 'uuid', name: 'default_supplier_id', nullable: true })
  defaultSupplierId: string | null;

  @Column({ type: 'varchar', length: 15, default: ProductStatus.ACTIVE })
  status: ProductStatus;

  // ── Denormalized (StockLedgerService only) ───────────────
  @Column({ type: 'int', name: 'total_quantity', default: 0 })
  totalQuantity: number;

  @Column({ type: 'int', name: 'reserved_quantity', default: 0 })
  reservedQuantity: number;

  @Column({ type: 'date', name: 'nearest_expiry', nullable: true })
  nearestExpiry: string | null;

  @Column({ type: 'varchar', length: 15, name: 'stock_status', default: ProductStockStatus.OUT_OF_STOCK })
  stockStatus: ProductStockStatus;

  @OneToMany(() => PharmacyLotEntity, (lot) => lot.product)
  lots?: PharmacyLotEntity[];
}
