import { BadRequestException, ForbiddenException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { san } from 'src/common/pdf/pdf-theme';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { staff_permission } from 'src/common/enum/all.enum';
import { PharmacyContext, requireBranch } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import { PricingService } from '../pricing/pricing.service';
import { LedgerTx, StockLedgerService, todayIso } from '../stock/stock-ledger.service';
import { MovementSourceType, MovementType } from '../stock/entity/pharmacy-stock-movement.entity';
import { PharmacyProductEntity, PriceMode, ProductStatus } from '../products/entity/pharmacy-product.entity';
import { LotStatus, PharmacyLotEntity } from '../products/entity/pharmacy-lot.entity';
import { CashService } from '../cash/cash.service';
import { CashMethod, CashMovementType } from '../cash/entity/cash.entity';
import {
  CustomerReturnEntity,
  CustomerReturnItemEntity,
  HeldSaleEntity,
  PaymentMethod,
  PharmacySaleEntity,
  PharmacySaleItemEntity,
  PharmacySalePaymentEntity,
  RefundMethod,
  SaleStatus,
  SaleType,
} from './entity/sale.entity';
import { checkPayments, saleLine, saleTotals, splitByQty } from './sales-math';
import { ChifaLineSplit, chifaLineSplit, chifaTotals } from '../chifa/chifa-math';
import { PatientInsuranceEntity, SaleClaimStatus } from '../chifa/entity/chifa.entity';
import { CreditLedgerService } from '../credits/credit-ledger.service';
import { CreditEntryType, CustomerAccountEntity } from '../credits/entity/credit.entity';
import { CreateCustomerReturnDto, CreateSaleDto, QuoteSaleDto, SaleLineDto, SaleQueryDto } from './dto/sales.dto';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

const CASH_METHODS: Record<string, CashMethod> = {
  [PaymentMethod.CASH]: CashMethod.CASH,
  [PaymentMethod.CARD]: CashMethod.CARD,
  [PaymentMethod.CHEQUE]: CashMethod.CHEQUE,
};

interface PricedLine {
  input: SaleLineDto;
  product: PharmacyProductEntity;
  lot: PharmacyLotEntity | null;
  unitPrice: number;
  discountRate: number;
  tvaRate: number;
  available: number;
  warnings: string[];
}

@Injectable()
export class SalesService {
  constructor(
    @InjectRepository(PharmacySaleEntity) private readonly sales: Repository<PharmacySaleEntity>,
    @InjectRepository(HeldSaleEntity) private readonly held: Repository<HeldSaleEntity>,
    @InjectRepository(CustomerReturnEntity) private readonly returns: Repository<CustomerReturnEntity>,
    private readonly dataSource: DataSource,
    private readonly ledger: StockLedgerService,
    private readonly cash: CashService,
    private readonly sequences: PharmacySequenceService,
    private readonly settings: PharmacySettingsService,
    private readonly pricing: PricingService,
    private readonly qr: QrBarcodeService,
    private readonly credit: CreditLedgerService,
  ) {}

  // ── Quote (live cart totals, no write) ──────────────────────────────────

  async quote(ctx: PharmacyContext, dto: QuoteSaleDto) {
    const settings = await this.settings.get(ctx.clinicId);
    const priced = await this.priceLines(this.dataSource.manager, ctx, dto.lines, settings, SaleType.COUNTER, false);
    const totals = saleTotals(priced.map((p) => ({ qty: p.input.qty, unitPrice: p.unitPrice, discountRate: p.discountRate, tvaRate: p.tvaRate })));
    const chifa = await this.chifaSplit(this.dataSource.manager, ctx, dto.patientInsuranceId, priced, settings);
    return {
      ...totals,
      patientTotal: chifa ? chifa.totals.patientTotal : totals.total,
      payerTotal: chifa ? chifa.totals.payerTotal : 0,
      lines: priced.map((p, i) => ({
        productId: p.product.id,
        lotId: p.lot?.id ?? null,
        name: p.product.name,
        qty: p.input.qty,
        unitPrice: p.unitPrice,
        discountRate: p.discountRate,
        lineTotal: saleLine({ qty: p.input.qty, unitPrice: p.unitPrice, discountRate: p.discountRate }).totalCents / 100,
        available: p.available,
        requiresPrescription: p.product.requiresPrescription,
        isPsychotrope: p.product.isPsychotrope,
        payerShare: chifa ? chifa.splits[i]!.payerCents / 100 : 0,
        rateApplied: chifa ? chifa.splits[i]!.rate : null,
        warnings: p.warnings,
      })),
    };
  }

  /**
   * Chifa / CNAS tiers payant (plan step 12): insurer and patient share of each
   * priced line. Null when the sale has no insurance.
   */
  private async chifaSplit(
    manager: EntityManager,
    ctx: PharmacyContext,
    insuranceId: string | undefined,
    priced: PricedLine[],
    settings: Awaited<ReturnType<PharmacySettingsService['get']>>,
  ): Promise<{ insurance: PatientInsuranceEntity; splits: ChifaLineSplit[]; totals: { payerTotal: number; patientTotal: number } } | null> {
    if (!insuranceId) return null;
    if (!settings.chifaEnabled) throw new BadRequestException({ code: 'CHIFA_DISABLED', message: 'Enable Chifa (tiers payant) in the pharmacy settings' });
    const insurance = await manager.findOne(PatientInsuranceEntity, { where: { id: insuranceId, clinicId: ctx.clinicId } });
    if (!insurance || !insurance.isActive) throw new BadRequestException({ code: 'INSURANCE_NOT_FOUND', message: 'Unknown insurance' });
    if (insurance.validUntil && insurance.validUntil < todayIso()) {
      throw new BadRequestException({ code: 'INSURANCE_EXPIRED', message: 'The insurance rights have expired' });
    }
    const policy = { defaultRate: insurance.defaultRate, isChronic: insurance.isChronic, shpReimbursed: settings.shpReimbursed };
    const splits = priced.map((p) =>
      chifaLineSplit(
        {
          qty: p.input.qty,
          unitPrice: p.unitPrice,
          lineTotalCents: saleLine({ qty: p.input.qty, unitPrice: p.unitPrice, discountRate: p.discountRate }).totalCents,
          isReimbursable: !!p.product.isChifa,
          tarifReference: p.product.tarifReference === null || p.product.tarifReference === undefined ? null : Number(p.product.tarifReference),
          ppa: p.lot?.ppaOnBox ? Number(p.lot.ppaOnBox) : p.product.ppa === null || p.product.ppa === undefined ? null : Number(p.product.ppa),
          shp: p.product.shp === null || p.product.shp === undefined ? Number(settings.shpAmount) || 0 : Number(p.product.shp),
          productRate: p.product.reimbursementRate === null || p.product.reimbursementRate === undefined ? null : Number(p.product.reimbursementRate),
          chronic: p.input.chronic,
        },
        policy,
      ),
    );
    return { insurance, splits, totals: chifaTotals(splits) };
  }

  // ── Create ──────────────────────────────────────────────────────────────

  async create(ctx: PharmacyContext, dto: CreateSaleDto, type: SaleType = SaleType.COUNTER) {
    requireBranch(ctx);
    const saleId = await this.ledger.transaction(async (tx) => (await this.createInTx(tx, ctx, dto, type)).id, ctx.branchId);
    return this.get(ctx.clinicId, saleId);
  }

  /**
   * Creates a sale inside the caller's ledger transaction (used by counter
   * sales and by prescription dispensing, which must commit atomically with
   * the prescription update). Lines may carry `prescriptionItemId`.
   */
  async createInTx(
    tx: LedgerTx,
    ctx: PharmacyContext,
    dto: CreateSaleDto,
    type: SaleType = SaleType.COUNTER,
    extra: { dispenseId?: string | null } = {},
  ): Promise<PharmacySaleEntity> {
    const settings = await this.settings.get(ctx.clinicId);
    for (const p of dto.payments) {
      if (p.method === PaymentMethod.CHIFA) {
        throw new BadRequestException('The Chifa share is computed from the patient insurance (patientInsuranceId), not entered as a payment');
      }

    }
    {
      const { manager } = tx;
      const session = await this.cash.findOpenSession(manager, ctx.clinicId, ctx.userId);
      if (!session && settings.requireCashSessionForSale) {
        throw new BadRequestException({ code: 'CASH_SESSION_REQUIRED', message: 'Open the cash register before selling' });
      }

      const priced = await this.priceLines(manager, ctx, dto.lines, settings, type, true);
      const totals = saleTotals(priced.map((p) => ({ qty: p.input.qty, unitPrice: p.unitPrice, discountRate: p.discountRate, tvaRate: p.tvaRate })));
      const chifa = await this.chifaSplit(manager, ctx, dto.patientInsuranceId, priced, settings);
      const patientTotal = chifa ? chifa.totals.patientTotal : totals.total;
      const payerTotal = chifa ? chifa.totals.payerTotal : 0;
      // The customer pays only their share; the insurer share is claimed later (bordereau)
      const payCheck = checkPayments(Math.round(patientTotal * 100), dto.payments);
      if (payCheck.ok === false) {
        const reason = (payCheck as { reason: string }).reason;
        throw new BadRequestException({ code: reason, message: `Payment does not match the total (${reason})`, total: patientTotal });
      }

      // Customer credit (plan step 13): account, status and limit
      const creditCents = dto.payments.filter((p) => p.method === PaymentMethod.CREDIT).reduce((s, p) => s + Math.round(p.amount * 100), 0);
      let account: CustomerAccountEntity | null = null;
      let creditNote: string | null = null;
      if (creditCents > 0 || dto.customerAccountId) {
        if (!dto.customerAccountId) throw new BadRequestException({ code: 'ACCOUNT_REQUIRED', message: 'Choose the customer account for a credit sale' });
        account = await this.credit.lockAccount(manager, ctx.clinicId, dto.customerAccountId);
        if (creditCents > 0) creditNote = this.credit.assertCanCharge(ctx, account, creditCents / 100, dto.creditOverrideReason);
      }

      const number = await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.SALE);
      const sale = await manager.save(
        PharmacySaleEntity,
        manager.create(PharmacySaleEntity, {
          clinicId: ctx.clinicId,
          number,
          branchId: ctx.branchId,
          cashSessionId: session?.id ?? null,
          soldById: ctx.userId,
          type,
          patientId: dto.patientId ?? null,
          dispenseId: extra.dispenseId ?? null,
          customerAccountId: account?.id ?? null,
          customerName: dto.customerName?.trim() || account?.name || null,
          customerPhone: dto.customerPhone?.trim() || null,
          notes: dto.notes ?? null,
          ...totals,
          patientTotal,
          payerTotal,
          patientInsuranceId: chifa?.insurance.id ?? null,
          chifaOrganismId: chifa?.insurance.organismId ?? null,
          chifaClaimStatus: payerTotal > 0 ? SaleClaimStatus.UNCLAIMED : SaleClaimStatus.NONE,
          status: SaleStatus.COMPLETED,
          createdById: ctx.userId,
          updatedById: ctx.userId,
        }),
      );

      // Stock out — stable order (by product) to avoid lock-order deadlocks
      const source = { type: MovementSourceType.SALE, id: sale.id, number };
      const movementType = type === SaleType.COUNTER ? MovementType.SALE : MovementType.DISPENSE;
      let costCents = 0;
      const items: PharmacySaleItemEntity[] = [];
      const splitOf = new Map(priced.map((p, i) => [p, chifa?.splits[i] ?? null]));
      for (const p of [...priced].sort((a, b) => a.product.id.localeCompare(b.product.id))) {
        const allocations = await this.ledger.out(tx, {
          clinicId: ctx.clinicId,
          userId: ctx.userId,
          type: movementType,
          source,
          lines: [{ productId: p.product.id, lotId: p.lot?.id ?? null, qty: p.input.qty, unitPrice: p.unitPrice }],
        });
        const line = saleLine({ qty: p.input.qty, unitPrice: p.unitPrice, discountRate: p.discountRate, tvaRate: p.tvaRate });
        const totalParts = splitByQty(line.totalCents, allocations.map((a) => a.qty));
        const discountParts = splitByQty(line.discountCents, allocations.map((a) => a.qty));
        const split = splitOf.get(p) ?? null;
        const payerParts = splitByQty(split?.payerCents ?? 0, allocations.map((a) => a.qty));
        allocations.forEach((a, i) => {
          costCents += Math.round(a.qty * a.unitCost * 100);
          items.push(
            manager.create(PharmacySaleItemEntity, {
              saleId: sale.id,
              productId: p.product.id,
              lotId: a.lotId,
              productName: p.product.name,
              qty: a.qty,
              unitPrice: p.unitPrice,
              discountRate: p.discountRate,
              discountAmount: discountParts[i]! / 100,
              tvaRate: p.tvaRate,
              lineTotal: totalParts[i]! / 100,
              unitCost: a.unitCost,
              patientShare: (totalParts[i]! - payerParts[i]!) / 100,
              payerShare: payerParts[i]! / 100,
              reimbursementBase: split ? split.baseCents / 100 : null,
              rateApplied: split ? split.rate : null,
              prescriptionItemId: p.input.prescriptionItemId ?? null,
            }),
          );
        });
      }
      await manager.save(PharmacySaleItemEntity, items);

      // Payments + cash register
      let changeLeft = (payCheck as { changeCents: number }).changeCents;
      for (const p of dto.payments) {
        const tendered = p.method === PaymentMethod.CASH && p.tendered ? p.tendered : null;
        const change = tendered ? Math.min(changeLeft, Math.round(tendered * 100) - Math.round(p.amount * 100)) : 0;
        changeLeft -= change;
        await manager.save(
          PharmacySalePaymentEntity,
          manager.create(PharmacySalePaymentEntity, {
            saleId: sale.id,
            method: p.method,
            amount: p.amount,
            reference: p.reference ?? null,
            tendered,
            changeGiven: tendered ? change / 100 : null,
          }),
        );
        if (session && CASH_METHODS[p.method]) {
          await this.cash.recordMovement(manager, {
            clinicId: ctx.clinicId,
            sessionId: session.id,
            type: CashMovementType.SALE,
            method: CASH_METHODS[p.method]!,
            amount: p.amount,
            userId: ctx.userId,
            source: { type: 'SALE', id: sale.id, number },
          });
        }
      }

      if (account && creditCents > 0) {
        await this.credit.post(manager, ctx, account, {
          type: CreditEntryType.DEBIT_SALE,
          amount: creditCents / 100,
          saleId: sale.id,
          saleNumber: number,
          note: creditNote,
        });
      }

      // Insurer share: recorded as a CHIFA payment (receivable), not cash
      if (payerTotal > 0) {
        await manager.save(
          PharmacySalePaymentEntity,
          manager.create(PharmacySalePaymentEntity, { saleId: sale.id, method: PaymentMethod.CHIFA, amount: payerTotal, reference: chifa!.insurance.insuredNumber, tendered: null, changeGiven: null }),
        );
      }

      sale.costTotal = costCents / 100;
      await manager.save(PharmacySaleEntity, sale);
      if (dto.heldSaleId) await manager.delete(HeldSaleEntity, { id: dto.heldSaleId, clinicId: ctx.clinicId });
      tx.events.push({ name: 'pharmacy_sale.completed', payload: { clinicId: ctx.clinicId, saleId: sale.id, total: totals.total } });
      return sale;
    }
  }

  /**
   * Resolves products, lots and prices for each cart line and applies the
   * counter-sale rules (discount ceiling, price override, controlled drugs).
   */
  /**
   * The unit price a sale would charge for this product and lot (same rule as priceLines):
   * PPA computed from the box when the product is priced PPA/SHP and the lot has its PPA,
   * else the product's sale price. Used to show the real price before dispensing.
   */
  async unitPriceFor(clinicId: string, product: any, lot: any | null): Promise<number> {
    if (product.priceMode === PriceMode.PPA_SHP && lot?.ppaOnBox) {
      const settings = await this.settings.get(clinicId);
      return this.pricing.computeSalePrice(product, settings, lot);
    }
    return Number(product.salePrice) || 0;
  }

  private async priceLines(
    manager: EntityManager,
    ctx: PharmacyContext,
    lines: SaleLineDto[],
    settings: Awaited<ReturnType<PharmacySettingsService['get']>>,
    type: SaleType,
    strict: boolean,
  ): Promise<PricedLine[]> {
    const productIds = [...new Set(lines.map((l) => l.productId))];
    const products = await manager.find(PharmacyProductEntity, { where: { id: In(productIds), clinicId: ctx.clinicId } });
    const byId = new Map(products.map((p) => [p.id, p]));
    const lotIds = lines.map((l) => l.lotId).filter(Boolean) as string[];
    const lots = lotIds.length ? await manager.find(PharmacyLotEntity, { where: { id: In(lotIds), clinicId: ctx.clinicId } }) : [];
    const lotById = new Map(lots.map((l) => [l.id, l]));
    const canPrice = ctx.isOwner || ctx.permissions.has(staff_permission.PHARMACY_PRICING);

    return lines.map((input) => {
      const product = byId.get(input.productId);
      if (!product) throw new BadRequestException('Unknown product in the cart');
      const warnings: string[] = [];
      if (product.status !== ProductStatus.ACTIVE) {
        if (strict) throw new BadRequestException(`${product.name} is not for sale (${product.status})`);
        warnings.push('INACTIVE');
      }
      if (type === SaleType.COUNTER && product.isPsychotrope) {
        if (strict) throw new BadRequestException({ code: 'PSYCHOTROPE_COUNTER', message: `${product.name} must be dispensed on prescription` });
        warnings.push('PSYCHOTROPE');
      }
      if (type === SaleType.COUNTER && product.requiresPrescription) warnings.push('PRESCRIPTION_REQUIRED');

      const lot = input.lotId ? lotById.get(input.lotId) ?? null : null;
      if (input.lotId && !lot) throw new BadRequestException('Unknown lot');
      if (lot && (lot.status === LotStatus.QUARANTINE || lot.status === LotStatus.EXPIRED || (lot.expiryDate && lot.expiryDate < todayIso()))) {
        if (strict) throw new BadRequestException(`Lot ${lot.batchNumber} cannot be sold`);
        warnings.push('LOT_UNSELLABLE');
      }

      let unitPrice =
        product.priceMode === PriceMode.PPA_SHP && lot?.ppaOnBox ? this.pricing.computeSalePrice(product, settings, lot) : Number(product.salePrice);
      if (input.unitPrice !== undefined && Math.round(input.unitPrice * 100) !== Math.round(unitPrice * 100)) {
        if (!canPrice) throw new ForbiddenException('Changing a price requires PHARMACY_PRICING');
        unitPrice = input.unitPrice;
      }
      if (!(unitPrice > 0) && strict) throw new BadRequestException(`${product.name} has no sale price`);
      const discountRate = Number(input.discountRate) || 0;
      if (discountRate > Number(settings.maxCounterDiscount) && !canPrice) {
        throw new ForbiddenException(`Maximum discount is ${settings.maxCounterDiscount}%`);
      }
      const available = lot ? lot.quantity - lot.reservedQty : product.totalQuantity - product.reservedQuantity;
      if (available < input.qty) warnings.push('INSUFFICIENT_STOCK');
      return { input, product, lot, unitPrice, discountRate, tvaRate: Number(product.tvaRate) || 0, available, warnings };
    });
  }

  // ── Void (same shift only) ──────────────────────────────────────────────

  async void(ctx: PharmacyContext, id: string, reason: string) {
    if (!ctx.isOwner && ctx.role !== 'PHARMACIST') throw new ForbiddenException('Only a pharmacist can void a sale');
    await this.ledger.transaction(async (tx) => {
      const { manager } = tx;
      const sale = await this.lockSale(manager, ctx.clinicId, id);
      if (sale.status !== SaleStatus.COMPLETED) throw new BadRequestException('Only completed sales without returns can be voided');
      if ([SaleClaimStatus.IN_CLAIM, SaleClaimStatus.PAID].includes(sale.chifaClaimStatus as SaleClaimStatus)) {
        throw new BadRequestException({ code: 'IN_CHIFA_CLAIM', message: 'This sale is in a Chifa bordereau and cannot be voided' });
      }
      const session = await this.cash.findOpenSession(manager, ctx.clinicId, ctx.userId);
      if (!ctx.isOwner && (!session || session.id !== sale.cashSessionId)) {
        throw new BadRequestException('A sale can only be voided during the cash session it was made in');
      }
      const items = await manager.find(PharmacySaleItemEntity, { where: { saleId: id } });
      await this.restock(tx, ctx, items.map((i) => ({ item: i, qty: i.qty })), { type: MovementSourceType.SALE, id: sale.id, number: sale.number }, `Annulation ${sale.number}`);
      const payments = await manager.find(PharmacySalePaymentEntity, { where: { saleId: id } });
      const refundSession = session ?? (sale.cashSessionId ? { id: sale.cashSessionId } : null);
      if (refundSession) {
        for (const p of payments) {
          if (!CASH_METHODS[p.method]) continue;
          await this.cash.recordMovement(manager, {
            clinicId: ctx.clinicId,
            sessionId: refundSession.id,
            type: CashMovementType.REFUND,
            method: CASH_METHODS[p.method]!,
            amount: -p.amount,
            userId: ctx.userId,
            label: `Annulation ${sale.number}`,
            source: { type: 'SALE_VOID', id: sale.id, number: sale.number },
          });
        }
      }
      const creditPaid = payments.filter((p) => p.method === PaymentMethod.CREDIT).reduce((s, p) => s + Math.round(Number(p.amount) * 100), 0);
      if (creditPaid > 0 && sale.customerAccountId) {
        const account = await this.credit.lockAccount(manager, ctx.clinicId, sale.customerAccountId);
        await this.credit.post(manager, ctx, account, {
          type: CreditEntryType.CREDIT_RETURN,
          amount: -creditPaid / 100,
          saleId: sale.id,
          saleNumber: sale.number,
          note: `Annulation ${sale.number}`,
        });
      }
      Object.assign(sale, { status: SaleStatus.VOIDED, voidReason: reason.trim(), voidedById: ctx.userId, voidedAt: new Date(), updatedById: ctx.userId });
      if (sale.chifaClaimStatus === SaleClaimStatus.UNCLAIMED) sale.chifaClaimStatus = SaleClaimStatus.NONE;
      await manager.save(PharmacySaleEntity, sale);
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  // ── Customer returns ────────────────────────────────────────────────────

  async createReturn(ctx: PharmacyContext, dto: CreateCustomerReturnDto) {
    const settings = await this.settings.get(ctx.clinicId);
    const refundMethod = dto.refundMethod ?? RefundMethod.CASH;

    const returnId = await this.ledger.transaction(async (tx) => {
      const { manager } = tx;
      const sale = await this.lockSale(manager, ctx.clinicId, dto.saleId);
      if (sale.status === SaleStatus.VOIDED || sale.status === SaleStatus.RETURNED) throw new BadRequestException('Nothing left to return on this sale');
      if ([SaleClaimStatus.IN_CLAIM, SaleClaimStatus.PAID].includes(sale.chifaClaimStatus as SaleClaimStatus)) {
        throw new BadRequestException({ code: 'IN_CHIFA_CLAIM', message: 'This sale is in a Chifa bordereau: returns are not possible' });
      }
      const items = await manager.find(PharmacySaleItemEntity, { where: { saleId: sale.id }, relations: { product: true } });
      const byId = new Map(items.map((i) => [i.id, i]));

      const lines: Array<{ item: PharmacySaleItemEntity; qty: number; restock: boolean; amountCents: number; payerCents: number }> = [];
      for (const r of dto.items) {
        const item = byId.get(r.saleItemId);
        if (!item) throw new BadRequestException('Unknown sale line');
        if (r.qty > item.qty - item.qtyReturned) throw new BadRequestException(`${item.productName}: only ${item.qty - item.qtyReturned} can be returned`);
        if (item.product?.isPsychotrope) throw new BadRequestException(`${item.productName}: controlled drugs cannot be returned`);
        // Only the patient's share is refunded; the insurer share is simply no longer claimed
        const payerCents = Math.round((Math.round(Number(item.payerShare) * 100) * r.qty) / item.qty);
        const amountCents = Math.round((Math.round(item.lineTotal * 100) * r.qty) / item.qty) - payerCents;
        lines.push({ item, qty: r.qty, restock: r.restock !== false, amountCents, payerCents });
      }
      const totalCents = lines.reduce((s, l) => s + l.amountCents, 0);
      const session = await this.cash.findOpenSession(manager, ctx.clinicId, ctx.userId);
      if (refundMethod === RefundMethod.REDUCE_DEBT && !sale.customerAccountId) {
        throw new BadRequestException({ code: 'NO_ACCOUNT', message: 'This sale has no customer account: refund in cash' });
      }
      if (refundMethod === RefundMethod.CASH && !session && settings.requireCashSessionForSale && totalCents > 0) {
        throw new BadRequestException({ code: 'CASH_SESSION_REQUIRED', message: 'Open the cash register to refund' });
      }

      const number = await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.RET);
      const ret = await manager.save(
        CustomerReturnEntity,
        manager.create(CustomerReturnEntity, {
          clinicId: ctx.clinicId,
          number,
          saleId: sale.id,
          cashSessionId: session?.id ?? null,
          reason: dto.reason.trim(),
          refundMethod,
          total: totalCents / 100,
          createdById: ctx.userId,
          updatedById: ctx.userId,
        }),
      );
      await manager.save(
        CustomerReturnItemEntity,
        lines.map((l) =>
          manager.create(CustomerReturnItemEntity, {
            returnId: ret.id,
            saleItemId: l.item.id,
            productId: l.item.productId,
            productName: l.item.productName,
            lotId: l.item.lotId,
            qty: l.qty,
            restock: l.restock,
            amount: l.amountCents / 100,
          }),
        ),
      );
      await this.restock(
        tx,
        ctx,
        lines.filter((l) => l.restock).map((l) => ({ item: l.item, qty: l.qty })),
        { type: MovementSourceType.CUSTOMER_RETURN, id: ret.id, number },
        dto.reason,
      );
      for (const l of lines) {
        l.item.qtyReturned += l.qty;
        if (l.payerCents) l.item.payerShare = (Math.round(Number(l.item.payerShare) * 100) - l.payerCents) / 100;
        await manager.save(PharmacySaleItemEntity, l.item);
      }
      const payerReturned = lines.reduce((s, l) => s + l.payerCents, 0);
      if (payerReturned) {
        sale.payerTotal = (Math.round(Number(sale.payerTotal) * 100) - payerReturned) / 100;
        if (sale.payerTotal <= 0) sale.chifaClaimStatus = SaleClaimStatus.NONE;
      }
      const all = await manager.find(PharmacySaleItemEntity, { where: { saleId: sale.id } });
      sale.status = all.every((i) => i.qtyReturned >= i.qty) ? SaleStatus.RETURNED : SaleStatus.PARTIALLY_RETURNED;
      sale.updatedById = ctx.userId;
      await manager.save(PharmacySaleEntity, sale);

      if (refundMethod === RefundMethod.REDUCE_DEBT && totalCents > 0) {
        const account = await this.credit.lockAccount(manager, ctx.clinicId, sale.customerAccountId!);
        await this.credit.post(manager, ctx, account, {
          type: CreditEntryType.CREDIT_RETURN,
          amount: -totalCents / 100,
          saleId: sale.id,
          saleNumber: sale.number,
          returnId: ret.id,
          note: `Retour ${number}`,
        });
      } else if (session && totalCents > 0) {
        await this.cash.recordMovement(manager, {
          clinicId: ctx.clinicId,
          sessionId: session.id,
          type: CashMovementType.REFUND,
          method: CashMethod.CASH,
          amount: -totalCents / 100,
          userId: ctx.userId,
          label: `Retour ${sale.number}`,
          source: { type: 'CUSTOMER_RETURN', id: ret.id, number },
        });
      }
      return ret.id;
    }, ctx.branchId);
    return this.getReturn(ctx.clinicId, returnId);
  }

  private async restock(
    tx: LedgerTx,
    ctx: PharmacyContext,
    lines: Array<{ item: PharmacySaleItemEntity; qty: number }>,
    source: { type: MovementSourceType; id: string; number: string },
    reason: string,
  ) {
    for (const { item, qty } of [...lines].sort((a, b) => a.item.productId.localeCompare(b.item.productId))) {
      if (qty <= 0) continue;
      await this.ledger.in(tx, {
        clinicId: ctx.clinicId,
        userId: ctx.userId,
        type: MovementType.CUSTOMER_RETURN,
        source,
        productId: item.productId,
        lotId: item.lotId,
        qty,
        unitCost: Number(item.unitCost) || 0,
        reason: reason.slice(0, 255),
      });
    }
  }

  async listReturns(clinicId: string, q: { from?: string; to?: string; page?: number }) {
    const qb = this.returns
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.sale', 's')
      .leftJoinAndSelect('r.items', 'i')
      .where('r.clinic_id = :clinicId', { clinicId });
    if (q.from) qb.andWhere('r.created_at >= CAST(:from AS date)', { from: q.from });
    if (q.to) qb.andWhere('r.created_at < CAST(:to AS date) + 1', { to: q.to });
    qb.orderBy('r.createdAt', 'DESC').addOrderBy('r.id', 'DESC');
    const page = q.page ?? 1;
    const [items, total] = await qb.skip((page - 1) * 25).take(25).getManyAndCount();
    return { items, total, page, limit: 25 };
  }

  async getReturn(clinicId: string, id: string) {
    const r = await this.returns.findOne({ where: { id, clinicId }, relations: { items: true, sale: true } });
    if (!r) throw new NotFoundException('Return not found');
    return r;
  }

  // ── Held carts ──────────────────────────────────────────────────────────

  async hold(ctx: PharmacyContext, cart: Record<string, unknown>, label?: string) {
    const count = await this.held.count({ where: { clinicId: ctx.clinicId, userId: ctx.userId } });
    if (count >= 20) throw new BadRequestException('Too many parked sales');
    return this.held.save(this.held.create({ clinicId: ctx.clinicId, userId: ctx.userId, cart, label: label?.slice(0, 100) ?? null }));
  }
  listHeld(ctx: PharmacyContext) {
    return this.held.find({ where: { clinicId: ctx.clinicId, userId: ctx.userId }, order: { createdAt: 'DESC' } });
  }
  async deleteHeld(ctx: PharmacyContext, id: string) {
    await this.held.delete({ id, clinicId: ctx.clinicId, userId: ctx.userId });
    return { deleted: true };
  }

  // ── Queries ─────────────────────────────────────────────────────────────

  /** Filters shared by the list, the export and the KPI query. */
  private filteredSales(ctx: PharmacyContext, q: SaleQueryDto, withPayments: boolean) {
    const canSeeAll = ctx.isOwner || ctx.permissions.has(staff_permission.PHARMACY_REPORTS);
    const qb = this.sales.createQueryBuilder('s').where('s.clinic_id = :clinicId', { clinicId: ctx.clinicId });
    if (withPayments) qb.leftJoinAndSelect('s.payments', 'p');
    if (ctx.branchId) qb.andWhere('s.branch_id = :branchId', { branchId: ctx.branchId });
    if (!canSeeAll) qb.andWhere('s.sold_by_id = :me', { me: ctx.userId });
    else if (q.userId) qb.andWhere('s.sold_by_id = :uid', { uid: q.userId });
    if (q.from) qb.andWhere('s.created_at >= CAST(:from AS date)', { from: q.from });
    if (q.to) qb.andWhere('s.created_at < CAST(:to AS date) + 1', { to: q.to });
    if (q.type) qb.andWhere('s.type = :type', { type: q.type });
    if (q.status) qb.andWhere('s.status = :status', { status: q.status });
    if (q.cashSessionId) qb.andWhere('s.cash_session_id = :cs', { cs: q.cashSessionId });
    if (q.method) qb.andWhere('EXISTS (SELECT 1 FROM pharmacy_sale_payment x WHERE x.sale_id = s.id AND x.method = :m)', { m: q.method });
    if (q.q?.trim()) qb.andWhere('(s.number ILIKE :like OR s.customer_name ILIKE :like OR s.customer_phone ILIKE :like)', { like: `%${q.q.trim()}%` });
    return qb;
  }

  async list(ctx: PharmacyContext, q: SaleQueryDto) {
    const qb = this.filteredSales(ctx, q, true).orderBy('s.createdAt', 'DESC').addOrderBy('s.id', 'DESC');

    if (q.format) {
      const rows = await qb.take(50000).getMany();
      return buildExport(
        rows,
        [
          { header: 'N°', value: (r) => r.number },
          { header: 'Date', value: (r) => new Date(r.createdAt).toISOString().replace('T', ' ').slice(0, 16) },
          { header: 'Type', value: (r) => r.type },
          { header: 'Client', value: (r) => r.customerName },
          { header: 'Total TTC', value: (r) => r.total },
          { header: 'Remise', value: (r) => r.discountTotal },
          { header: 'TVA', value: (r) => r.tvaTotal },
          { header: 'Coût', value: (r) => r.costTotal },
          { header: 'Marge', value: (r) => Math.round((r.total - r.tvaTotal - r.costTotal) * 100) / 100 },
          { header: 'Paiements', value: (r) => (r.payments ?? []).map((p) => `${p.method} ${p.amount}`).join(' + ') },
          { header: 'Statut', value: (r) => r.status },
        ],
        `journal-ventes-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }

    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();

    // KPIs for the same filters (voided sales excluded; no join so nothing is double-counted)
    const k = await this.filteredSales(ctx, q, false)
      .andWhere(`s.status <> 'VOIDED'`)
      .select('COUNT(*)::int', 'count')
      .addSelect('COALESCE(SUM(s.total), 0)', 'revenue')
      .addSelect('COALESCE(SUM(s.total - s.tva_total - s.cost_total), 0)', 'margin')
      .getRawOne();
    const count = Number(k?.count ?? 0);
    const revenue = Number(k?.revenue ?? 0);
    return {
      items,
      total,
      page,
      limit,
      kpis: { count, revenue, margin: Number(k?.margin ?? 0), averageBasket: count ? Math.round((revenue / count) * 100) / 100 : 0 },
    };
  }

  async get(clinicId: string, id: string) {
    const sale = await this.sales.findOne({
      where: { id, clinicId },
      relations: { items: { lot: true }, payments: true },
    });
    if (!sale) throw new NotFoundException('Sale not found');
    const [seller] = await this.dataSource.query(
      `SELECT NULLIF(TRIM(CONCAT("firstName", ' ', "lastName")), '') AS name FROM "user" WHERE id = $1`,
      [sale.soldById],
    );
    const returns = await this.returns.find({ where: { saleId: id }, relations: { items: true }, order: { createdAt: 'ASC' } });
    return { ...sale, soldByName: seller?.name ?? null, returns };
  }

  async findByNumber(clinicId: string, number: string) {
    const sale = await this.sales.findOne({ where: { clinicId, number: number.trim().toUpperCase() } });
    if (!sale) throw new NotFoundException('Sale not found');
    return this.get(clinicId, sale.id);
  }

  /** 80 mm thermal ticket with a QR code for one-scan returns. */
  async ticket(clinicId: string, id: string): Promise<StreamableFile> {
    const sale = await this.get(clinicId, id);
    const settings = await this.settings.get(clinicId);
    const [clinic] = await this.dataSource.query(
      `SELECT c.name, b.address, b."phoneNumber" AS phone FROM clinic c
         LEFT JOIN LATERAL (SELECT address, "phoneNumber" FROM clinic_branch WHERE clinic_id = c.id LIMIT 1) b ON true
        WHERE c.id = $1`,
      [clinicId],
    );
    const qr = await this.qr.generateQrBuffer(`SHIFFA:SALE:${sale.number}`);
    const items = sale.items ?? [];
    const height = 260 + items.length * 26 + (sale.payments?.length ?? 0) * 12 + (settings.receiptHeader ? 30 : 0) + (settings.receiptFooter ? 30 : 0);
    const doc = embedFonts(new PDFDocument({ size: [226, Math.max(360, height)], margin: 10 }));
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
    const W = 206;
    const sep = () => { doc.moveDown(0.25); doc.moveTo(10, doc.y).lineTo(10 + W, doc.y).dash(2, { space: 2 }).strokeColor('#999').stroke().undash(); doc.moveDown(0.35); };
    const row = (l: string, r: string, bold = false, size = 8.5) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
      const y = doc.y;
      doc.text(san(l), 10, y, { width: 130 });
      doc.text(san(r), 140, y, { width: 76, align: 'right' });
    };

    doc.font('Helvetica-Bold').fontSize(11).text(san(clinic?.name ?? 'Pharmacie'), { width: W, align: 'center' });
    doc.font('Helvetica').fontSize(7.5);
    if (clinic?.address) doc.text(san(clinic.address), { width: W, align: 'center' });
    if (clinic?.phone) doc.text(san(`Tél. ${clinic.phone}`), { width: W, align: 'center' });
    if (settings.receiptHeader) doc.text(san(settings.receiptHeader), { width: W, align: 'center' });
    sep();
    doc.font('Helvetica').fontSize(8).text(san(`Ticket ${sale.number}`), 10, doc.y, { width: W });
    doc.text(san(`${fmtDateTime(sale.createdAt)}${sale.soldByName ? ` · ${sale.soldByName}` : ''}`), { width: W });
    if (sale.customerName) doc.text(san(`Client : ${sale.customerName}`), { width: W });
    if (sale.status === SaleStatus.VOIDED) doc.font('Helvetica-Bold').text('*** VENTE ANNULÉE ***', { width: W, align: 'center' });
    sep();

    // Merge lot lines back to one line per product for the customer
    const merged = new Map<string, { name: string; qty: number; unit: number; total: number; discount: number }>();
    for (const it of items) {
      const key = `${it.productId}:${it.unitPrice}:${it.discountRate}`;
      const m = merged.get(key) ?? { name: it.productName, qty: 0, unit: Number(it.unitPrice), total: 0, discount: Number(it.discountRate) };
      m.qty += it.qty;
      m.total += Number(it.lineTotal);
      merged.set(key, m);
    }
    for (const m of merged.values()) {
      doc.font('Helvetica').fontSize(8.5).text(san(m.name), 10, doc.y, { width: W });
      row(`  ${m.qty} x ${money(m.unit)}${m.discount ? ` (-${m.discount}%)` : ''}`, money(m.total));
      doc.moveDown(0.15);
    }
    sep();
    if (sale.discountTotal > 0) row('Remise', `-${money(sale.discountTotal)}`);
    row('TOTAL', `${money(sale.total)} DA`, true, 11);
    doc.moveDown(0.2);
    if (sale.tvaTotal > 0) row('dont TVA', money(sale.tvaTotal), false, 7.5);
    for (const p of sale.payments ?? []) {
      row(PAY_LABEL[p.method] ?? p.method, money(p.amount), false, 8);
      if (p.tendered) row('  Rendu', money(Number(p.changeGiven) || 0), false, 8);
    }
    sep();
    doc.image(qr, 10 + (W - 70) / 2, doc.y, { width: 70 });
    doc.y += 74;
    doc.font('Helvetica').fontSize(7).text(san(settings.receiptFooter || 'Merci de votre visite — conservez ce ticket pour tout retour.'), 10, doc.y, { width: W, align: 'center' });
    doc.end();
    return new StreamableFile(await done, { type: 'application/pdf', disposition: `inline; filename="${sale.number}.pdf"` });
  }

  private async lockSale(manager: EntityManager, clinicId: string, id: string) {
    const sale = await manager
      .getRepository(PharmacySaleEntity)
      .createQueryBuilder('s')
      .setLock('pessimistic_write')
      .where('s.id = :id AND s.clinic_id = :clinicId', { id, clinicId })
      .getOne();
    if (!sale) throw new NotFoundException('Sale not found');
    return sale;
  }
}

const PAY_LABEL: Record<string, string> = { CASH: 'Espèces', CARD: 'Carte', CHEQUE: 'Chèque', CHIFA: 'Part CNAS', CREDIT: 'Crédit', OTHER: 'Autre' };
function money(n: number) {
  return (Number(n) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ');
}
function fmtDateTime(d: Date | string) {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}`;
}
