import { BadRequestException, ConflictException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { Brackets, DataSource, EntityManager, In } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { san } from 'src/common/pdf/pdf-theme';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { PharmacySaleEntity, SaleStatus } from '../sales/entity/sale.entity';
import { agingBucket, claimStatusFromLines } from './chifa-math';
import {
  ChifaClaimEntity,
  ChifaClaimLineEntity,
  ChifaClaimStatus,
  ClaimLineStatus,
  InsuranceOrganismEntity,
  PatientInsuranceEntity,
  SaleClaimStatus,
} from './entity/chifa.entity';
import {
  ClaimPaymentDto,
  ClaimQueryDto,
  CreateClaimDto,
  InsuranceDto,
  InsuranceQueryDto,
  RejectedQueryDto,
  UnclaimedQueryDto,
  UpdateInsuranceDto,
} from './dto/chifa.dto';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

const BILLABLE_SALE = [SaleStatus.COMPLETED, SaleStatus.PARTIALLY_RETURNED];
const cents = (n: number | string | null | undefined) => Math.round((Number(n) || 0) * 100);

/**
 * Chifa / CNAS tiers payant (plan step 12): insured patients, unclaimed
 * insurer shares, bordereaux, payments and rejections. v1 does not talk to
 * CNAS systems: it computes, tracks and prints/exports for the pharmacy's
 * current submission channel.
 */
@Injectable()
export class ChifaService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sequences: PharmacySequenceService,
  ) {}

  // ── Organisms ──────────────────────────────────────────────────────────

  organisms() {
    return this.dataSource.getRepository(InsuranceOrganismEntity).find({ where: { isActive: true }, order: { name: 'ASC' } });
  }

  // ── Insured patients ───────────────────────────────────────────────────

  async insurances(ctx: PharmacyContext, q: InsuranceQueryDto) {
    const page = q.page ?? 1;
    const qb = this.dataSource
      .getRepository(PatientInsuranceEntity)
      .createQueryBuilder('i')
      .leftJoinAndSelect('i.organism', 'o')
      .where('i.clinicId = :clinicId', { clinicId: ctx.clinicId });
    const term = q.q?.trim();
    if (term) {
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('i.beneficiaryName ILIKE :t', { t: `%${term}%` })
            .orWhere('i.insuredName ILIKE :t', { t: `%${term}%` })
            .orWhere('i.insuredNumber ILIKE :p', { p: `${term.replace(/\s+/g, '')}%` })
            .orWhere('i.cardNumber ILIKE :p', { p: `${term.replace(/\s+/g, '')}%` }),
        ),
      );
    }
    const [items, total] = await qb
      .orderBy('i.isActive', 'DESC')
      .addOrderBy('i.updatedAt', 'DESC')
      .addOrderBy('i.id', 'ASC')
      .skip((page - 1) * 30)
      .take(30)
      .getManyAndCount();
    return { items, total, page, limit: 30 };
  }

  async createInsurance(ctx: PharmacyContext, dto: InsuranceDto) {
    await this.assertOrganism(dto.organismId);
    const repo = this.dataSource.getRepository(PatientInsuranceEntity);
    const insuredNumber = dto.insuredNumber.replace(/\s+/g, '');
    const duplicate = await repo.findOne({
      where: { clinicId: ctx.clinicId, insuredNumber, beneficiaryName: dto.beneficiaryName.trim(), isActive: true },
    });
    if (duplicate) throw new ConflictException({ code: 'INSURANCE_EXISTS', message: 'This insured person is already registered', id: duplicate.id });
    const saved = await repo.save(
      repo.create({
        clinicId: ctx.clinicId,
        ...this.clean(dto),
        insuredNumber,
      } as Partial<PatientInsuranceEntity>),
    );
    return repo.findOne({ where: { id: saved.id }, relations: { organism: true } });
  }

  async updateInsurance(ctx: PharmacyContext, id: string, dto: UpdateInsuranceDto) {
    const repo = this.dataSource.getRepository(PatientInsuranceEntity);
    const ins = await repo.findOne({ where: { id, clinicId: ctx.clinicId } });
    if (!ins) throw new NotFoundException('Insurance not found');
    if (dto.organismId) await this.assertOrganism(dto.organismId);
    Object.assign(ins, this.clean(dto));
    if (dto.insuredNumber) ins.insuredNumber = dto.insuredNumber.replace(/\s+/g, '');
    if (dto.isActive !== undefined) ins.isActive = dto.isActive;
    await repo.save(ins);
    return repo.findOne({ where: { id }, relations: { organism: true } });
  }

  /** Deactivates (kept for the history of past sales and claims). */
  async removeInsurance(ctx: PharmacyContext, id: string) {
    const res = await this.dataSource.getRepository(PatientInsuranceEntity).update({ id, clinicId: ctx.clinicId }, { isActive: false });
    if (!res.affected) throw new NotFoundException('Insurance not found');
    return { ok: true };
  }

  // ── Unclaimed sales ────────────────────────────────────────────────────

  async unclaimed(ctx: PharmacyContext, q: UnclaimedQueryDto) {
    const rows = await this.unclaimedQuery(this.dataSource.manager, ctx.clinicId, q.organismId, q.from, q.to).getMany();
    return this.saleRows(rows);
  }

  // ── Claims (bordereaux) ────────────────────────────────────────────────

  async listClaims(ctx: PharmacyContext, q: ClaimQueryDto) {
    const page = q.page ?? 1;
    const statuses = (q.status ?? '').split(',').filter((s) => (Object.values(ChifaClaimStatus) as string[]).includes(s));
    const qb = this.dataSource
      .getRepository(ChifaClaimEntity)
      .createQueryBuilder('c')
      .leftJoinAndSelect('c.organism', 'o')
      .where('c.clinicId = :clinicId', { clinicId: ctx.clinicId });
    if (statuses.length) qb.andWhere('c.status IN (:...statuses)', { statuses });
    if (q.organismId) qb.andWhere('c.organismId = :org', { org: q.organismId });
    const [items, total] = await qb
      .orderBy('c.createdAt', 'DESC')
      .addOrderBy('c.id', 'ASC')
      .skip((page - 1) * 25)
      .take(25)
      .getManyAndCount();
    return { items, total, page, limit: 25 };
  }

  async getClaim(ctx: PharmacyContext, id: string) {
    const claim = await this.dataSource.getRepository(ChifaClaimEntity).findOne({
      where: { id, clinicId: ctx.clinicId },
      relations: { organism: true, lines: true },
      order: { lines: { saleDate: 'ASC' } },
    });
    if (!claim) throw new NotFoundException('Bordereau not found');
    return claim;
  }

  /** Pulls every unclaimed insurer share of the organism and period into a DRAFT bordereau. */
  async createClaim(ctx: PharmacyContext, dto: CreateClaimDto) {
    if (dto.periodEnd < dto.periodStart) throw new BadRequestException('The period end is before its start');
    await this.assertOrganism(dto.organismId);
    const id = await this.dataSource.transaction(async (manager) => {
      const qb = this.unclaimedQuery(manager, ctx.clinicId, dto.organismId, dto.periodStart, dto.periodEnd).setLock('pessimistic_write', undefined, ['s']);
      if (dto.excludeSaleIds?.length) qb.andWhere('s.id NOT IN (:...ex)', { ex: dto.excludeSaleIds });
      const sales = await qb.getMany();
      if (!sales.length) throw new BadRequestException({ code: 'NOTHING_TO_CLAIM', message: 'No unclaimed Chifa sale for this organism and period' });

      const insurances = await manager.find(PatientInsuranceEntity, { where: { id: In([...new Set(sales.map((s) => s.patientInsuranceId!))]) } });
      const insById = new Map(insurances.map((i) => [i.id, i]));
      const rxNumbers = await this.prescriptionNumbers(manager, sales.map((s) => s.dispenseId).filter(Boolean) as string[]);

      const totalCents = sales.reduce((s, x) => s + cents(x.payerTotal), 0);
      const claim = await manager.save(
        manager.create(ChifaClaimEntity, {
          clinicId: ctx.clinicId,
          number: await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.CLAIM),
          organismId: dto.organismId,
          periodStart: dto.periodStart,
          periodEnd: dto.periodEnd,
          status: ChifaClaimStatus.DRAFT,
          lineCount: sales.length,
          totalClaimed: totalCents / 100,
          notes: dto.notes?.trim() || null,
          createdById: ctx.userId,
        }),
      );
      await manager.save(
        sales.map((s) => {
          const ins = insById.get(s.patientInsuranceId!);
          return manager.create(ChifaClaimLineEntity, {
            claimId: claim.id,
            clinicId: ctx.clinicId,
            saleId: s.id,
            saleNumber: s.number,
            saleDate: s.createdAt,
            prescriptionNumber: (s.dispenseId && rxNumbers.get(s.dispenseId)) || null,
            insuredNumber: ins?.insuredNumber ?? '—',
            cardNumber: ins?.cardNumber ?? null,
            beneficiaryName: ins?.beneficiaryName ?? s.customerName ?? '—',
            beneficiaryType: ins?.beneficiaryType ?? 'ASSURE',
            saleTotal: Number(s.total),
            amountClaimed: Number(s.payerTotal),
            status: ClaimLineStatus.PENDING,
          });
        }),
      );
      await manager.update(PharmacySaleEntity, { id: In(sales.map((s) => s.id)) }, { chifaClaimStatus: SaleClaimStatus.IN_CLAIM });
      return claim.id;
    });
    return this.getClaim(ctx, id);
  }

  /** A DRAFT bordereau can be deleted: its sales go back to "unclaimed". */
  async deleteClaim(ctx: PharmacyContext, id: string) {
    await this.dataSource.transaction(async (manager) => {
      const claim = await this.lockClaim(manager, ctx, id);
      if (claim.status !== ChifaClaimStatus.DRAFT) throw new BadRequestException('Only a draft bordereau can be deleted');
      const lines = await manager.find(ChifaClaimLineEntity, { where: { claimId: id } });
      if (lines.length) await manager.update(PharmacySaleEntity, { id: In(lines.map((l) => l.saleId)) }, { chifaClaimStatus: SaleClaimStatus.UNCLAIMED });
      await manager.delete(ChifaClaimEntity, { id });
    });
    return { ok: true };
  }

  /** Removes one sale from a DRAFT bordereau. */
  async removeLine(ctx: PharmacyContext, lineId: string) {
    const claimId = await this.dataSource.transaction(async (manager) => {
      const line = await manager.findOne(ChifaClaimLineEntity, { where: { id: lineId, clinicId: ctx.clinicId } });
      if (!line) throw new NotFoundException('Line not found');
      const claim = await this.lockClaim(manager, ctx, line.claimId);
      if (claim.status !== ChifaClaimStatus.DRAFT) throw new BadRequestException('Lines can only be removed from a draft bordereau');
      await manager.delete(ChifaClaimLineEntity, { id: lineId });
      await manager.update(PharmacySaleEntity, { id: line.saleId }, { chifaClaimStatus: SaleClaimStatus.UNCLAIMED });
      await this.recomputeTotals(manager, claim);
      return claim.id;
    });
    return this.getClaim(ctx, claimId);
  }

  async submit(ctx: PharmacyContext, id: string) {
    await this.dataSource.transaction(async (manager) => {
      const claim = await this.lockClaim(manager, ctx, id);
      if (claim.status !== ChifaClaimStatus.DRAFT) throw new BadRequestException('This bordereau was already submitted');
      if (!claim.lineCount) throw new BadRequestException('The bordereau is empty');
      claim.status = ChifaClaimStatus.SUBMITTED;
      claim.submittedAt = new Date();
      await manager.save(claim);
    });
    return this.getClaim(ctx, id);
  }

  /** Records what the insurer paid; listed lines can be marked rejected with a reason. */
  async recordPayment(ctx: PharmacyContext, id: string, dto: ClaimPaymentDto) {
    await this.dataSource.transaction(async (manager) => {
      const claim = await this.lockClaim(manager, ctx, id);
      if (![ChifaClaimStatus.SUBMITTED, ChifaClaimStatus.PARTIALLY_PAID].includes(claim.status)) {
        throw new BadRequestException('Submit the bordereau before recording a payment');
      }
      const lines = await manager.find(ChifaClaimLineEntity, { where: { claimId: id } });
      const byId = new Map((dto.lines ?? []).map((l) => [l.lineId, l]));
      for (const l of dto.lines ?? []) if (!lines.some((x) => x.id === l.lineId)) throw new BadRequestException('A line is not part of this bordereau');

      for (const line of lines) {
        if (line.status !== ClaimLineStatus.PENDING) continue;
        const input = byId.get(line.id);
        if (input?.status === 'REJECTED') {
          if (!input.rejectionReason) throw new BadRequestException('A rejected line needs a reason');
          line.status = ClaimLineStatus.REJECTED;
          line.amountPaid = 0;
          line.rejectionReason = input.rejectionReason;
          line.rejectionText = input.text?.trim() || null;
        } else {
          const paid = input?.amountPaid ?? Number(line.amountClaimed);
          if (cents(paid) > cents(line.amountClaimed)) throw new BadRequestException(`${line.saleNumber}: paid amount above the claimed amount`);
          line.status = ClaimLineStatus.PAID;
          line.amountPaid = paid;
        }
        await manager.save(line);
        await manager.update(PharmacySaleEntity, { id: line.saleId }, {
          chifaClaimStatus: line.status === ClaimLineStatus.PAID ? SaleClaimStatus.PAID : SaleClaimStatus.REJECTED,
        });
      }
      claim.paymentReference = dto.reference.trim();
      claim.paidAt = dto.paidAt;
      claim.status = claimStatusFromLines(lines.map((l) => ({ status: l.status, amountClaimed: Number(l.amountClaimed), amountPaid: Number(l.amountPaid) }))) as ChifaClaimStatus;
      await this.recomputeTotals(manager, claim, lines);
    });
    return this.getClaim(ctx, id);
  }

  /** Rejected line → corrected and put back in the next bordereau. */
  async reclaim(ctx: PharmacyContext, lineId: string) {
    return this.resolveRejected(ctx, lineId, ClaimLineStatus.RECLAIMED, SaleClaimStatus.UNCLAIMED, null);
  }

  /** Rejected line → given up (loss; moving it to the patient's credit comes with step 13). */
  async writeOff(ctx: PharmacyContext, lineId: string, reason: string) {
    return this.resolveRejected(ctx, lineId, ClaimLineStatus.WRITTEN_OFF, SaleClaimStatus.WRITTEN_OFF, reason);
  }

  async rejected(ctx: PharmacyContext, q: RejectedQueryDto) {
    const qb = this.dataSource
      .getRepository(ChifaClaimLineEntity)
      .createQueryBuilder('l')
      .innerJoinAndSelect('l.claim', 'c')
      .leftJoinAndSelect('c.organism', 'o')
      .where('l.clinicId = :clinicId AND l.status = :st', { clinicId: ctx.clinicId, st: ClaimLineStatus.REJECTED });
    if (q.organismId) qb.andWhere('c.organismId = :org', { org: q.organismId });
    return qb.orderBy('l.saleDate', 'DESC').addOrderBy('l.id', 'ASC').take(500).getMany();
  }

  /** Receivable by organism with aging, waiting payments, paid this month and rejection rate. */
  async summary(ctx: PharmacyContext) {
    const organisms = await this.organisms();
    const name = new Map(organisms.map((o) => [o.id, o.name]));
    const unclaimed = await this.dataSource
      .getRepository(PharmacySaleEntity)
      .createQueryBuilder('s')
      .select(['s.id', 's.payerTotal', 's.createdAt', 's.chifaOrganismId'])
      .where('s.clinicId = :clinicId AND s.chifaClaimStatus = :st', { clinicId: ctx.clinicId, st: SaleClaimStatus.UNCLAIMED })
      .andWhere('s.status IN (:...billable)', { billable: BILLABLE_SALE })
      .getMany();
    const pending: Array<{ organism_id: string; amount: string; sale_date: Date }> = await this.dataSource.query(
      `SELECT c.organism_id, l.amount_claimed AS amount, l.sale_date
         FROM pharmacy_chifa_claim_line l JOIN pharmacy_chifa_claim c ON c.id = l.claim_id
        WHERE l.clinic_id = $1 AND l.status = 'PENDING'`,
      [ctx.clinicId],
    );
    const [paidMonth] = await this.dataSource.query(
      `SELECT COALESCE(SUM(l.amount_paid), 0) AS total FROM pharmacy_chifa_claim_line l JOIN pharmacy_chifa_claim c ON c.id = l.claim_id
        WHERE l.clinic_id = $1 AND l.status = 'PAID' AND c.paid_at >= date_trunc('month', CURRENT_DATE)`,
      [ctx.clinicId],
    );
    const [rates] = await this.dataSource.query(
      `SELECT COUNT(*) FILTER (WHERE status IN ('REJECTED', 'RECLAIMED', 'WRITTEN_OFF'))::int AS rejected,
              COUNT(*) FILTER (WHERE status <> 'PENDING')::int AS decided
         FROM pharmacy_chifa_claim_line WHERE clinic_id = $1 AND sale_date >= CURRENT_DATE - INTERVAL '6 months'`,
      [ctx.clinicId],
    );

    type Row = { organismId: string; organism: string; unclaimed: number; pending: number; aging: Record<string, number> };
    const rows = new Map<string, Row>();
    const row = (id: string) => {
      if (!rows.has(id)) rows.set(id, { organismId: id, organism: name.get(id) ?? '—', unclaimed: 0, pending: 0, aging: { '0_30': 0, '30_60': 0, '60_90': 0, '90_plus': 0 } });
      return rows.get(id)!;
    };
    for (const s of unclaimed) {
      const r = row(s.chifaOrganismId ?? 'unknown');
      r.unclaimed += cents(s.payerTotal);
      r.aging[agingBucket(s.createdAt)] += cents(s.payerTotal);
    }
    for (const p of pending) {
      const r = row(p.organism_id);
      r.pending += cents(p.amount);
      r.aging[agingBucket(p.sale_date)] += cents(p.amount);
    }
    const byOrganism = [...rows.values()].map((r) => ({
      ...r,
      unclaimed: r.unclaimed / 100,
      pending: r.pending / 100,
      aging: Object.fromEntries(Object.entries(r.aging).map(([k, v]) => [k, v / 100])),
    }));
    return {
      unclaimedTotal: byOrganism.reduce((s, r) => s + cents(r.unclaimed), 0) / 100,
      unclaimedCount: unclaimed.length,
      pendingTotal: byOrganism.reduce((s, r) => s + cents(r.pending), 0) / 100,
      paidThisMonth: Number(paidMonth?.total ?? 0),
      rejectionRate: rates?.decided ? Math.round((rates.rejected / rates.decided) * 1000) / 10 : 0,
      byOrganism,
    };
  }

  // ── Print / export ─────────────────────────────────────────────────────

  async export(ctx: PharmacyContext, id: string, format: 'csv' | 'xlsx' | 'pdf') {
    const claim = await this.getClaim(ctx, id);
    return buildExport(
      claim.lines ?? [],
      [
        { header: 'N° vente', value: (l) => l.saleNumber },
        { header: 'Date', value: (l) => isoDate(l.saleDate) },
        { header: 'N° ordonnance', value: (l) => l.prescriptionNumber },
        { header: "N° d'immatriculation", value: (l) => l.insuredNumber },
        { header: 'N° carte Chifa', value: (l) => l.cardNumber },
        { header: 'Bénéficiaire', value: (l) => l.beneficiaryName },
        { header: 'Qualité', value: (l) => l.beneficiaryType },
        { header: 'Montant vente', value: (l) => Number(l.saleTotal) },
        { header: 'Part organisme', value: (l) => Number(l.amountClaimed) },
        { header: 'Payé', value: (l) => Number(l.amountPaid) },
        { header: 'Statut', value: (l) => l.status },
        { header: 'Motif de rejet', value: (l) => l.rejectionReason },
      ],
      `bordereau-${claim.number}`,
      format,
    );
  }

  async pdf(ctx: PharmacyContext, id: string): Promise<StreamableFile> {
    const claim = await this.getClaim(ctx, id);
    const [clinic] = await this.dataSource.query(
      `SELECT c.name, c.facility_config AS config, s.chifa_agreement_number AS agreement, b.address, b.wilaya, b."phoneNumber" AS phone
         FROM clinic c
         LEFT JOIN pharmacy_settings s ON s.clinic_id = c.id
         LEFT JOIN LATERAL (SELECT address, wilaya, "phoneNumber" FROM clinic_branch WHERE clinic_id = c.id ORDER BY "isMainBranch" DESC LIMIT 1) b ON true
        WHERE c.id = $1`,
      [ctx.clinicId],
    );

    const doc = embedFonts(new PDFDocument({ size: 'A4', layout: 'landscape', margin: 32 }));
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
    const navy = '#272A37';
    const muted = '#6B7280';
    const W = doc.page.width - 64;

    doc.fillColor(navy).font('Helvetica-Bold').fontSize(14).text(san(clinic?.name ?? 'Pharmacie'), 32, 32);
    doc.font('Helvetica').fontSize(8.5).fillColor(muted);
    if (clinic?.address) doc.text(san([clinic.address, clinic.wilaya].filter(Boolean).join(', ')));
    if (clinic?.agreement) doc.text(san(`N° convention : ${clinic.agreement}`));
    if (clinic?.config?.licenseNumber) doc.text(san(`Agrément ${clinic.config.licenseNumber}`));

    doc.font('Helvetica-Bold').fontSize(14).fillColor(navy).text('BORDEREAU DE TIERS PAYANT', 32, 32, { width: W, align: 'right' });
    doc.font('Helvetica').fontSize(9).fillColor(muted)
      .text(san(`N° ${claim.number} · ${claim.organism?.name ?? ''}`), { width: W, align: 'right' })
      .text(san(`Période du ${fmtDate(claim.periodStart)} au ${fmtDate(claim.periodEnd)}`), { width: W, align: 'right' });

    let y = 110;
    const cols = [
      { label: 'N°', w: 28, align: 'right' as const },
      { label: 'Date', w: 58, align: 'left' as const },
      { label: 'Vente', w: 92, align: 'left' as const },
      { label: 'Ordonnance', w: 92, align: 'left' as const },
      { label: 'Immatriculation', w: 92, align: 'left' as const },
      { label: 'Carte', w: 80, align: 'left' as const },
      { label: 'Bénéficiaire', w: 150, align: 'left' as const },
      { label: 'Montant vente', w: 75, align: 'right' as const },
      { label: 'Part organisme', w: 80, align: 'right' as const },
    ];
    const xs: number[] = [];
    cols.reduce((x, c) => (xs.push(x), x + c.w), 32);
    const header = () => {
      doc.rect(32, y, W, 18).fill('#F4F7FD');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor(navy);
      cols.forEach((c, i) => doc.text(san(c.label), xs[i]! + 4, y + 5, { width: c.w - 8, align: c.align }));
      y += 22;
    };
    header();
    doc.font('Helvetica').fontSize(8).fillColor('#111827');
    (claim.lines ?? []).forEach((l, idx) => {
      if (y > doc.page.height - 90) { doc.addPage(); y = 32; header(); doc.font('Helvetica').fontSize(8).fillColor('#111827'); }
      const values = [
        String(idx + 1),
        fmtDate(isoDate(l.saleDate)),
        l.saleNumber,
        l.prescriptionNumber ?? '—',
        l.insuredNumber,
        l.cardNumber ?? '—',
        `${l.beneficiaryName}${l.beneficiaryType !== 'ASSURE' ? ` (${l.beneficiaryType.toLowerCase()})` : ''}`,
        money(l.saleTotal),
        money(l.amountClaimed),
      ];
      values.forEach((v, i) => doc.text(san(v), xs[i]! + 4, y, { width: cols[i]!.w - 8, align: cols[i]!.align, lineBreak: false, ellipsis: true }));
      y += 14;
      doc.moveTo(32, y - 2).lineTo(32 + W, y - 2).strokeColor('#F3F4F6').stroke();
    });

    y += 10;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(navy)
      .text(san(`${claim.lineCount} ligne(s) — Total réclamé : ${money(claim.totalClaimed)} DA`), 32, y, { width: W, align: 'right' });
    y += 40;
    if (y > doc.page.height - 80) { doc.addPage(); y = 40; }
    doc.font('Helvetica').fontSize(9).fillColor(muted)
      .text('Cachet et signature du pharmacien', 32, y)
      .text("Visa de l'organisme", 32, y, { width: W, align: 'right' });
    doc.end();
    const buffer = await done;
    return new StreamableFile(buffer, { type: 'application/pdf', disposition: `inline; filename="${claim.number}.pdf"` });
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private unclaimedQuery(manager: EntityManager, clinicId: string, organismId?: string, from?: string, to?: string) {
    const qb = manager
      .getRepository(PharmacySaleEntity)
      .createQueryBuilder('s')
      .where('s.clinicId = :clinicId AND s.chifaClaimStatus = :st', { clinicId, st: SaleClaimStatus.UNCLAIMED })
      .andWhere('s.status IN (:...billable)', { billable: BILLABLE_SALE })
      .andWhere('s.payerTotal > 0');
    if (organismId) qb.andWhere('s.chifaOrganismId = :org', { org: organismId });
    if (from) qb.andWhere('s.createdAt >= :from', { from });
    if (to) qb.andWhere("s.createdAt < (CAST(:to AS date) + INTERVAL '1 day')", { to });
    return qb.orderBy('s.createdAt', 'ASC').addOrderBy('s.id', 'ASC');
  }

  private async saleRows(sales: PharmacySaleEntity[]) {
    if (!sales.length) return [];
    const insurances = await this.dataSource.getRepository(PatientInsuranceEntity).find({
      where: { id: In([...new Set(sales.map((s) => s.patientInsuranceId).filter(Boolean) as string[])]) },
      relations: { organism: true },
    });
    const byId = new Map(insurances.map((i) => [i.id, i]));
    return sales.map((s) => {
      const ins = s.patientInsuranceId ? byId.get(s.patientInsuranceId) : undefined;
      return {
        saleId: s.id,
        number: s.number,
        createdAt: s.createdAt,
        total: Number(s.total),
        payerTotal: Number(s.payerTotal),
        patientTotal: Number(s.patientTotal),
        organismId: s.chifaOrganismId,
        organism: ins?.organism?.name ?? null,
        beneficiaryName: ins?.beneficiaryName ?? s.customerName,
        insuredNumber: ins?.insuredNumber ?? null,
      };
    });
  }

  private async prescriptionNumbers(manager: EntityManager, dispenseIds: string[]): Promise<Map<string, string>> {
    if (!dispenseIds.length) return new Map();
    const rows: Array<{ id: string; prescription_number: string | null }> = await manager.query(
      `SELECT id, prescription_number FROM pharmacy_dispense WHERE id = ANY($1::uuid[])`,
      [dispenseIds],
    );
    return new Map(rows.filter((r) => r.prescription_number).map((r) => [r.id, r.prescription_number!]));
  }

  private async lockClaim(manager: EntityManager, ctx: PharmacyContext, id: string) {
    const claim = await manager
      .getRepository(ChifaClaimEntity)
      .createQueryBuilder('c')
      .setLock('pessimistic_write')
      .where('c.id = :id AND c.clinicId = :clinicId', { id, clinicId: ctx.clinicId })
      .getOne();
    if (!claim) throw new NotFoundException('Bordereau not found');
    return claim;
  }

  private async recomputeTotals(manager: EntityManager, claim: ChifaClaimEntity, loaded?: ChifaClaimLineEntity[]) {
    const lines = loaded ?? (await manager.find(ChifaClaimLineEntity, { where: { claimId: claim.id } }));
    claim.lineCount = lines.length;
    claim.totalClaimed = lines.reduce((s, l) => s + cents(l.amountClaimed), 0) / 100;
    claim.totalPaid = lines.reduce((s, l) => s + cents(l.amountPaid), 0) / 100;
    claim.totalRejected =
      lines.filter((l) => l.status !== ClaimLineStatus.PENDING && l.status !== ClaimLineStatus.PAID).reduce((s, l) => s + cents(l.amountClaimed), 0) / 100;
    await manager.save(claim);
  }

  private async resolveRejected(ctx: PharmacyContext, lineId: string, lineStatus: ClaimLineStatus, saleStatus: SaleClaimStatus, note: string | null) {
    await this.dataSource.transaction(async (manager) => {
      const line = await manager
        .getRepository(ChifaClaimLineEntity)
        .createQueryBuilder('l')
        .setLock('pessimistic_write')
        .where('l.id = :id AND l.clinicId = :clinicId', { id: lineId, clinicId: ctx.clinicId })
        .getOne();
      if (!line) throw new NotFoundException('Line not found');
      if (line.status !== ClaimLineStatus.REJECTED) throw new BadRequestException('Only a rejected line can be reclaimed or written off');
      line.status = lineStatus;
      if (note) line.rejectionText = `${line.rejectionText ? `${line.rejectionText} · ` : ''}Abandon : ${note.trim()}`.slice(0, 255);
      await manager.save(line);
      await manager.update(PharmacySaleEntity, { id: line.saleId }, { chifaClaimStatus: saleStatus });
      const claim = await this.lockClaim(manager, ctx, line.claimId);
      await this.recomputeTotals(manager, claim);
    });
    return { ok: true };
  }

  private async assertOrganism(id: string) {
    const ok = await this.dataSource.getRepository(InsuranceOrganismEntity).count({ where: { id, isActive: true } });
    if (!ok) throw new BadRequestException('Unknown insurance organism');
  }

  private clean(dto: Partial<InsuranceDto>) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(dto)) {
      if (v === undefined || k === 'isActive') continue;
      out[k] = typeof v === 'string' ? v.trim() || null : v;
    }
    if (out.beneficiaryName === null) throw new BadRequestException('The beneficiary name is required');
    return out;
  }
}

function isoDate(d: Date | string) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
function fmtDate(d: string | null) {
  if (!d) return '';
  const [y, m, day] = d.slice(0, 10).split('-');
  return `${day}/${m}/${y}`;
}
function money(n: number | string) {
  return (Number(n) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, ' ');
}
