import { BadRequestException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { san } from 'src/common/pdf/pdf-theme';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import { PharmacyProductEntity } from '../products/entity/pharmacy-product.entity';
import { PharmacySupplierEntity } from './entity/supplier.entity';
import { PurchaseOrderEntity, PurchaseOrderItemEntity, PurchaseOrderStatus } from './entity/purchase-order.entity';
import { documentTotals, lineTotals, suggestedQuantity } from './purchasing-math';
import { PurchaseOrderQueryDto, SavePurchaseOrderDto, SendPurchaseOrderDto } from './dto/purchasing.dto';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

const EDITABLE = [PurchaseOrderStatus.DRAFT];
const OPEN = [PurchaseOrderStatus.SENT, PurchaseOrderStatus.PARTIALLY_RECEIVED];

@Injectable()
export class PurchaseOrdersService {
  constructor(
    @InjectRepository(PurchaseOrderEntity)
    private readonly orders: Repository<PurchaseOrderEntity>,
    @InjectRepository(PurchaseOrderItemEntity)
    private readonly orderItems: Repository<PurchaseOrderItemEntity>,
    private readonly dataSource: DataSource,
    private readonly sequences: PharmacySequenceService,
    private readonly settings: PharmacySettingsService,
  ) {}

  async list(clinicId: string, q: PurchaseOrderQueryDto) {
    const qb = this.orders
      .createQueryBuilder('o')
      .leftJoinAndSelect('o.supplier', 's')
      .where('o.clinic_id = :clinicId AND o.deleted_at IS NULL', { clinicId });
    if (q.status) qb.andWhere('o.status = :status', { status: q.status });
    if (q.supplierId) qb.andWhere('o.supplier_id = :sid', { sid: q.supplierId });
    if (q.q?.trim()) qb.andWhere('(o.number ILIKE :like OR s.name ILIKE :like)', { like: `%${q.q.trim()}%` });
    qb.orderBy('o.createdAt', 'DESC').addOrderBy('o.id', 'DESC');

    if (q.format) {
      const rows = await qb.take(10000).getMany();
      return buildExport(
        rows,
        [
          { header: 'N°', value: (r) => r.number },
          { header: 'Date', value: (r) => r.orderDate },
          { header: 'Fournisseur', value: (r) => r.supplier?.name },
          { header: 'Statut', value: (r) => r.status },
          { header: 'Total HT', value: (r) => r.totalHT },
          { header: 'Total TTC', value: (r) => r.totalTTC },
        ],
        `bons-de-commande-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }
    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    const counts = await this.dataSource.query(
      `SELECT status, COUNT(*)::int AS n FROM pharmacy_purchase_order WHERE clinic_id = $1 AND deleted_at IS NULL GROUP BY status`,
      [clinicId],
    );
    return {
      items,
      total,
      page,
      limit,
      counts: Object.fromEntries(counts.map((r: any) => [r.status, Number(r.n)])),
    };
  }

  async get(clinicId: string, id: string) {
    const order = await this.orders.findOne({
      where: { id, clinicId },
      relations: { supplier: true, items: { product: true } },
      order: { items: { position: 'ASC' } },
    });
    if (!order) throw new NotFoundException('Purchase order not found');
    return order;
  }

  async create(ctx: PharmacyContext, dto: SavePurchaseOrderDto) {
    return this.dataSource.transaction(async (manager) => {
      await this.assertSupplier(manager, ctx.clinicId, dto.supplierId);
      const number = await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.PO);
      const order = manager.create(PurchaseOrderEntity, {
        clinicId: ctx.clinicId,
        number,
        supplierId: dto.supplierId,
        branchId: dto.branchId ?? null,
        status: PurchaseOrderStatus.DRAFT,
        orderDate: dto.orderDate ?? today(),
        expectedDate: dto.expectedDate ?? null,
        notes: dto.notes ?? null,
        createdById: ctx.userId,
        updatedById: ctx.userId,
      });
      order.items = await this.buildItems(manager, ctx.clinicId, dto);
      Object.assign(order, documentTotals(order.items.map(toLine)));
      const saved = await manager.save(PurchaseOrderEntity, order);
      return saved.id;
    }).then((id) => this.get(ctx.clinicId, id));
  }

  async update(ctx: PharmacyContext, id: string, dto: SavePurchaseOrderDto) {
    await this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(PurchaseOrderEntity, { where: { id, clinicId: ctx.clinicId } });
      if (!order) throw new NotFoundException('Purchase order not found');
      if (!EDITABLE.includes(order.status)) throw new BadRequestException('Only draft orders can be edited');
      await this.assertSupplier(manager, ctx.clinicId, dto.supplierId);
      await manager.delete(PurchaseOrderItemEntity, { orderId: id });
      const items = await this.buildItems(manager, ctx.clinicId, dto);
      Object.assign(order, {
        supplierId: dto.supplierId,
        branchId: dto.branchId ?? order.branchId,
        orderDate: dto.orderDate ?? order.orderDate,
        expectedDate: dto.expectedDate ?? null,
        notes: dto.notes ?? null,
        updatedById: ctx.userId,
        ...documentTotals(items.map(toLine)),
      });
      await manager.save(PurchaseOrderEntity, order);
      await manager.save(PurchaseOrderItemEntity, items.map((i) => ({ ...i, orderId: id })));
    });
    return this.get(ctx.clinicId, id);
  }

  async send(ctx: PharmacyContext, id: string, dto: SendPurchaseOrderDto) {
    const order = await this.get(ctx.clinicId, id);
    if (order.status !== PurchaseOrderStatus.DRAFT && order.status !== PurchaseOrderStatus.SENT) {
      throw new BadRequestException('This order cannot be sent');
    }
    order.status = PurchaseOrderStatus.SENT;
    order.sentAt = new Date();
    order.sentVia = dto.via ?? 'PRINT';
    order.updatedById = ctx.userId;
    await this.orders.save(order);
    return this.get(ctx.clinicId, id);
  }

  async cancel(ctx: PharmacyContext, id: string) {
    const order = await this.get(ctx.clinicId, id);
    if (order.status === PurchaseOrderStatus.RECEIVED || order.status === PurchaseOrderStatus.CANCELLED) {
      throw new BadRequestException('This order cannot be cancelled');
    }
    // A partially received order is closed: received lines stay in stock.
    order.status = PurchaseOrderStatus.CANCELLED;
    order.updatedById = ctx.userId;
    await this.orders.save(order);
    return this.get(ctx.clinicId, id);
  }

  async remove(ctx: PharmacyContext, id: string) {
    const order = await this.get(ctx.clinicId, id);
    if (order.status !== PurchaseOrderStatus.DRAFT) throw new BadRequestException('Only drafts can be deleted');
    await this.orders.softDelete({ id, clinicId: ctx.clinicId });
    return { deleted: true };
  }

  /**
   * Suggested order (plan step 04 §2): products under their minimum or whose
   * 90-day sales velocity exceeds the stock for `coverDays`, minus open orders.
   */
  async suggestions(clinicId: string, supplierId?: string) {
    const settings = await this.settings.get(clinicId);
    const params: unknown[] = [clinicId];
    let supplierFilter = '';
    if (supplierId) {
      params.push(supplierId);
      supplierFilter = `AND (p.default_supplier_id = $2 OR p.default_supplier_id IS NULL)`;
    }
    const rows = await this.dataSource.query(
      `WITH sales AS (
         SELECT product_id, -SUM(qty_delta)::numeric / 90 AS avg_daily
           FROM pharmacy_stock_movement
          WHERE clinic_id = $1 AND type IN ('SALE','DISPENSE') AND created_at >= now() - interval '90 days'
          GROUP BY product_id
       ), on_order AS (
         SELECT i.product_id, SUM(GREATEST(i.qty_ordered - i.qty_received, 0))::int AS qty
           FROM pharmacy_purchase_order_item i
           JOIN pharmacy_purchase_order o ON o.id = i.order_id
          WHERE o.clinic_id = $1 AND o.status IN ('SENT','PARTIALLY_RECEIVED') AND o.deleted_at IS NULL
          GROUP BY i.product_id
       )
       SELECT p.id, p.name, p.dci, p.total_quantity AS stock, p.min_stock, p.max_stock, p.reorder_qty,
              p.purchase_price_ht, p.tva_rate, p.default_supplier_id,
              COALESCE(s.avg_daily, 0) AS avg_daily, COALESCE(oo.qty, 0) AS on_order,
              sup.name AS supplier_name
         FROM pharmacy_product p
         LEFT JOIN sales s ON s.product_id = p.id
         LEFT JOIN on_order oo ON oo.product_id = p.id
         LEFT JOIN pharmacy_supplier sup ON sup.id = p.default_supplier_id
        WHERE p.clinic_id = $1 AND p.deleted_at IS NULL AND p.status = 'ACTIVE' ${supplierFilter}
          AND (p.total_quantity <= p.min_stock OR COALESCE(s.avg_daily, 0) * ${Number(settings.coverDays)} > p.total_quantity)`,
      params,
    );

    const items = rows
      .map((r: any) => {
        const qty = suggestedQuantity({
          stock: Number(r.stock),
          minStock: Number(r.min_stock),
          maxStock: r.max_stock === null ? null : Number(r.max_stock),
          reorderQty: r.reorder_qty === null ? null : Number(r.reorder_qty),
          avgDaily: Number(r.avg_daily),
          coverDays: settings.coverDays,
          onOrder: Number(r.on_order),
        });
        return {
          productId: r.id,
          name: r.name,
          dci: r.dci,
          stock: Number(r.stock),
          minStock: Number(r.min_stock),
          avgDaily: Math.round(Number(r.avg_daily) * 100) / 100,
          onOrder: Number(r.on_order),
          suggestedQty: qty,
          unitPriceHT: Number(r.purchase_price_ht) || 0,
          tvaRate: Number(r.tva_rate) || 0,
          supplierId: r.default_supplier_id,
          supplierName: r.supplier_name,
        };
      })
      .filter((i: { suggestedQty: number }) => i.suggestedQty > 0)
      .sort((a: any, b: any) => a.stock - b.stock || a.name.localeCompare(b.name));

    // Grouped by default supplier (null = no default supplier yet)
    const groups = new Map<string, { supplierId: string | null; supplierName: string | null; items: typeof items }>();
    for (const item of items) {
      const key = item.supplierId ?? 'none';
      if (!groups.has(key)) groups.set(key, { supplierId: item.supplierId, supplierName: item.supplierName, items: [] });
      groups.get(key)!.items.push(item);
    }
    return { coverDays: settings.coverDays, groups: [...groups.values()] };
  }

  /** A4 purchase order to print / send to the supplier. */
  async pdf(clinicId: string, id: string): Promise<StreamableFile> {
    const order = await this.get(clinicId, id);
    // Address / phone are stored on the branch: use the order's branch, else the first one.
    const [clinic] = await this.dataSource.query(
      `SELECT c.name, c.facility_config AS config, b.address, b.wilaya, b."phoneNumber" AS phone
         FROM clinic c
         LEFT JOIN LATERAL (
           SELECT address, wilaya, "phoneNumber" FROM clinic_branch
            WHERE clinic_id = c.id AND ($2::uuid IS NULL OR id = $2::uuid)
            ORDER BY (id = $2::uuid) DESC NULLS LAST LIMIT 1
         ) b ON true
        WHERE c.id = $1`,
      [clinicId, order.branchId],
    );

    const doc = embedFonts(new PDFDocument({ size: 'A4', margin: 40 }));
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

    const navy = '#272A37';
    const muted = '#6B7280';
    const W = doc.page.width - 80;

    doc.fillColor(navy).font('Helvetica-Bold').fontSize(16).text(san(clinic?.name ?? 'Pharmacie'), 40, 40);
    doc.font('Helvetica').fontSize(9).fillColor(muted);
    if (clinic?.address) doc.text(san([clinic.address, clinic.wilaya].filter(Boolean).join(', ')));
    if (clinic?.phone) doc.text(san(`Tél. ${clinic.phone}`));
    if (clinic?.config?.licenseNumber) doc.text(san(`Agrément ${clinic.config.licenseNumber}`));

    doc.font('Helvetica-Bold').fontSize(14).fillColor(navy).text('BON DE COMMANDE', 40, 40, { width: W, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor(muted)
      .text(san(`N° ${order.number}`), { width: W, align: 'right' })
      .text(san(`Date : ${fmtDate(order.orderDate)}`), { width: W, align: 'right' });
    if (order.expectedDate) doc.text(san(`Livraison souhaitée : ${fmtDate(order.expectedDate)}`), { width: W, align: 'right' });

    const s = order.supplier!;
    let y = 130;
    doc.roundedRect(40, y, W, 62, 8).strokeColor('#E4E8F0').stroke();
    doc.font('Helvetica-Bold').fontSize(10).fillColor(navy).text(san(s.name), 52, y + 10);
    doc.font('Helvetica').fontSize(8.5).fillColor(muted)
      .text(san([s.address, s.commune, s.wilaya].filter(Boolean).join(', ')), 52, y + 25, { width: W - 24 })
      .text(san([s.phone && `Tél. ${s.phone}`, s.nif && `NIF ${s.nif}`, s.rc && `RC ${s.rc}`].filter(Boolean).join('   ·   ')), 52, y + 39, { width: W - 24 });

    y += 80;
    const cols = [
      { label: 'Désignation', x: 40, w: 230, align: 'left' as const },
      { label: 'Qté', x: 270, w: 50, align: 'right' as const },
      { label: 'P.U. HT', x: 320, w: 75, align: 'right' as const },
      { label: 'Remise', x: 395, w: 50, align: 'right' as const },
      { label: 'Total HT', x: 445, w: 110, align: 'right' as const },
    ];
    const header = () => {
      doc.rect(40, y, W, 20).fill('#F4F7FD');
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(navy);
      cols.forEach((c) => doc.text(c.label, c.x + 6, y + 6, { width: c.w - 12, align: c.align }));
      y += 24;
    };
    header();
    doc.font('Helvetica').fontSize(9).fillColor('#111827');
    for (const item of order.items ?? []) {
      if (y > doc.page.height - 120) { doc.addPage(); y = 40; header(); doc.font('Helvetica').fontSize(9).fillColor('#111827'); }
      const name = san(item.product?.name ?? '');
      const h = Math.max(16, doc.heightOfString(name, { width: cols[0]!.w - 12 }) + 4);
      doc.text(name, cols[0]!.x + 6, y, { width: cols[0]!.w - 12 });
      doc.text(String(item.qtyOrdered), cols[1]!.x + 6, y, { width: cols[1]!.w - 12, align: 'right' });
      doc.text(money(item.unitPriceHT), cols[2]!.x + 6, y, { width: cols[2]!.w - 12, align: 'right' });
      doc.text(item.discountRate ? `${item.discountRate}%` : '—', cols[3]!.x + 6, y, { width: cols[3]!.w - 12, align: 'right' });
      doc.text(money(item.lineTotalHT), cols[4]!.x + 6, y, { width: cols[4]!.w - 12, align: 'right' });
      y += h;
      doc.moveTo(40, y).lineTo(40 + W, y).strokeColor('#F3F4F6').stroke();
      y += 4;
    }

    y += 10;
    const totals: Array<[string, number, boolean]> = [
      ['Total HT', order.totalHT, false],
      ['TVA', order.totalTVA, false],
      ['Total TTC', order.totalTTC, true],
    ];
    for (const [label, value, bold] of totals) {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9).fillColor(navy);
      doc.text(label, 360, y, { width: 85, align: 'right' });
      doc.text(`${money(value)} DA`, 445, y, { width: 110, align: 'right' });
      y += bold ? 18 : 14;
    }
    if (order.notes) {
      y += 12;
      doc.font('Helvetica-Bold').fontSize(9).fillColor(navy).text('Observations', 40, y);
      doc.font('Helvetica').fontSize(9).fillColor(muted).text(san(order.notes), 40, y + 13, { width: W });
    }
    doc.end();
    const buffer = await done;
    return new StreamableFile(buffer, { type: 'application/pdf', disposition: `inline; filename="${order.number}.pdf"` });
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private async buildItems(manager: any, clinicId: string, dto: SavePurchaseOrderDto): Promise<PurchaseOrderItemEntity[]> {
    const ids = [...new Set(dto.items.map((i) => i.productId))];
    if (ids.length !== dto.items.length) throw new BadRequestException('Each product can appear only once');
    const products: PharmacyProductEntity[] = await manager.find(PharmacyProductEntity, { where: { id: In(ids), clinicId } });
    if (products.length !== ids.length) throw new BadRequestException('Unknown product in the order');
    const byId = new Map(products.map((p) => [p.id, p]));
    return dto.items.map((i, position) => {
      const p = byId.get(i.productId)!;
      const unitPriceHT = i.unitPriceHT ?? Number(p.purchasePriceHT) ?? 0;
      const tvaRate = i.tvaRate ?? Number(p.tvaRate) ?? 0;
      const discountRate = i.discountRate ?? 0;
      return manager.create(PurchaseOrderItemEntity, {
        productId: p.id,
        qtyOrdered: i.qtyOrdered,
        qtyReceived: 0,
        unitPriceHT,
        tvaRate,
        discountRate,
        lineTotalHT: lineTotals({ qty: i.qtyOrdered, unitPriceHT, discountRate, tvaRate }).htCents / 100,
        position,
      });
    });
  }

  private async assertSupplier(manager: any, clinicId: string, supplierId: string) {
    const s = await manager.findOne(PharmacySupplierEntity, { where: { id: supplierId, clinicId } });
    if (!s) throw new BadRequestException('Unknown supplier');
    if (!s.isActive) throw new BadRequestException('This supplier is inactive');
  }

  /** Remaining quantities to receive, used to pre-fill a receipt. */
  async remaining(clinicId: string, id: string) {
    const order = await this.get(clinicId, id);
    if (!OPEN.includes(order.status) && order.status !== PurchaseOrderStatus.DRAFT) {
      throw new BadRequestException('This order is closed');
    }
    return order;
  }
}

function toLine(i: PurchaseOrderItemEntity) {
  return { qty: i.qtyOrdered, unitPriceHT: i.unitPriceHT, discountRate: i.discountRate, tvaRate: i.tvaRate };
}
function today() {
  return new Date().toISOString().slice(0, 10);
}
function fmtDate(d: string | null) {
  if (!d) return '';
  const [y, m, day] = d.slice(0, 10).split('-');
  return `${day}/${m}/${y}`;
}
function money(n: number) {
  return (Number(n) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ');
}
