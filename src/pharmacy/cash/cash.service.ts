import { BadRequestException, ForbiddenException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as PDFDocument from 'pdfkit';
import { san } from 'src/common/pdf/pdf-theme';
import { NotificationChannel, staff_permission } from 'src/common/enum/all.enum';
import { PharmacyContext, requireBranch } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import {
  CashMethod,
  CashMovementEntity,
  CashMovementType,
  CashRegisterEntity,
  CashSessionEntity,
  CashSessionStatus,
} from './entity/cash.entity';
import { embedFonts } from 'src/common/pdf/pdf-fonts';

/** Algerian banknotes and coins (DA) for the closing count. */
export const DENOMINATIONS = [2000, 1000, 500, 200, 100, 50, 20, 10, 5];

export function countTotal(detail: Record<string, number> | null | undefined): number {
  if (!detail) return 0;
  let cents = 0;
  for (const [denom, n] of Object.entries(detail)) cents += Math.round(Number(denom) * 100) * Math.max(0, Math.floor(Number(n) || 0));
  return cents / 100;
}

/**
 * Cash register (plan step 05). Other services call `recordMovement` inside
 * their own transaction so a sale and its cash entry commit together.
 */
@Injectable()
export class CashService {
  constructor(
    @InjectRepository(CashRegisterEntity) private readonly registers: Repository<CashRegisterEntity>,
    @InjectRepository(CashSessionEntity) private readonly sessions: Repository<CashSessionEntity>,
    @InjectRepository(CashMovementEntity) private readonly movements: Repository<CashMovementEntity>,
    private readonly dataSource: DataSource,
    private readonly sequences: PharmacySequenceService,
    private readonly settings: PharmacySettingsService,
    private readonly events: EventEmitter2,
  ) {}

  // ── Registers ───────────────────────────────────────────────────────────

  async listRegisters(ctx: PharmacyContext) {
    const clinicId = ctx.clinicId;
    const where = ctx.branchId ? { clinicId, branchId: ctx.branchId } : { clinicId };
    let rows = await this.registers.find({ where, order: { name: 'ASC' } });
    if (!rows.length && (ctx.branchId || ctx.branchCount <= 1)) {
      await this.registers.save(this.registers.create({ clinicId, branchId: ctx.branchId, name: 'Comptoir 1' }));
      rows = await this.registers.find({ where, order: { name: 'ASC' } });
    }
    const open = await this.sessions.find({ where: { clinicId, status: CashSessionStatus.OPEN } });
    return rows.map((r) => ({ ...r, openSession: open.find((s) => s.registerId === r.id) ?? null }));
  }

  async createRegister(ctx: PharmacyContext, name: string) {
    if (!ctx.isOwner) throw new ForbiddenException('Only the owner can add registers');
    return this.registers.save(
      this.registers.create({ clinicId: ctx.clinicId, branchId: requireBranch(ctx), name: name.trim().slice(0, 60), createdById: ctx.userId }),
    );
  }

  async updateRegister(ctx: PharmacyContext, id: string, dto: { name?: string; isActive?: boolean }) {
    if (!ctx.isOwner) throw new ForbiddenException('Only the owner can change registers');
    const register = await this.registers.findOne({ where: { id, clinicId: ctx.clinicId } });
    if (!register) throw new NotFoundException('Register not found');
    if (dto.name !== undefined) {
      const name = dto.name.trim().slice(0, 60);
      if (!name) throw new BadRequestException('Name required');
      register.name = name;
    }
    if (dto.isActive === false && register.isActive) {
      const open = await this.sessions.findOne({ where: { registerId: id, status: CashSessionStatus.OPEN } });
      if (open) throw new BadRequestException('Close this register before deactivating it');
      const active = await this.registers.count({ where: { clinicId: ctx.clinicId, isActive: true } });
      if (active <= 1) throw new BadRequestException('Keep at least one active register');
    }
    if (dto.isActive !== undefined) register.isActive = dto.isActive;
    return this.registers.save(register);
  }

  // ── Sessions ────────────────────────────────────────────────────────────

  /** The caller's open session (null if none), with live totals. */
  async current(ctx: PharmacyContext) {
    const session = await this.sessions.findOne({ where: { clinicId: ctx.clinicId, openedById: ctx.userId, status: CashSessionStatus.OPEN } });
    if (!session) return null;
    return this.withLiveTotals(session);
  }

  async findOpenSession(manager: EntityManager, clinicId: string, userId: string) {
    return manager.findOne(CashSessionEntity, { where: { clinicId, openedById: userId, status: CashSessionStatus.OPEN } });
  }

  async open(ctx: PharmacyContext, registerId: string, openingFloat: number) {
    const session = await this.dataSource.transaction(async (manager) => {
      const register = await manager.findOne(CashRegisterEntity, { where: { id: registerId, clinicId: ctx.clinicId } });
      if (!register || !register.isActive) throw new BadRequestException('Unknown register');
      if (ctx.branchId && register.branchId && register.branchId !== ctx.branchId) {
        throw new BadRequestException({ code: 'REGISTER_OTHER_BRANCH', message: 'This register belongs to another branch' });
      }
      // Serialize opening on this register
      await manager.query(`SELECT id FROM pharmacy_cash_register WHERE id = $1 FOR UPDATE`, [registerId]);
      const busy = await manager.findOne(CashSessionEntity, { where: { registerId, status: CashSessionStatus.OPEN } });
      if (busy) throw new BadRequestException('This register is already open');
      const mine = await this.findOpenSession(manager, ctx.clinicId, ctx.userId);
      if (mine) throw new BadRequestException('You already have an open cash session');
      const number = await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.CASH);
      return manager.save(
        CashSessionEntity,
        manager.create(CashSessionEntity, {
          clinicId: ctx.clinicId,
          registerId,
          number,
          openedById: ctx.userId,
          openingFloat: Math.max(0, Math.round(openingFloat * 100) / 100),
          status: CashSessionStatus.OPEN,
        }),
      );
    });
    // Same shape as GET /sessions/current (the page reads liveTotals right away)
    return this.withLiveTotals(session);
  }

  /** Called by sales, returns, credit and supplier payments (same transaction). */
  async recordMovement(
    manager: EntityManager,
    m: {
      clinicId: string;
      sessionId: string;
      type: CashMovementType;
      method: CashMethod;
      amount: number;
      userId: string | null;
      label?: string | null;
      source?: { type: string; id?: string | null; number?: string | null };
    },
  ) {
    return manager.save(
      CashMovementEntity,
      manager.create(CashMovementEntity, {
        clinicId: m.clinicId,
        sessionId: m.sessionId,
        type: m.type,
        method: m.method,
        amount: Math.round(m.amount * 100) / 100,
        userId: m.userId,
        label: m.label ?? null,
        sourceType: m.source?.type ?? null,
        sourceId: m.source?.id ?? null,
        sourceNumber: m.source?.number ?? null,
      }),
    );
  }

  /** Petty cash out, cash in, bank deposit. */
  async addManualMovement(ctx: PharmacyContext, sessionId: string, type: CashMovementType, amount: number, label: string) {
    const allowed = [CashMovementType.PETTY_CASH_OUT, CashMovementType.CASH_IN, CashMovementType.BANK_DEPOSIT];
    if (!allowed.includes(type)) throw new BadRequestException('Invalid movement type');
    return this.dataSource.transaction(async (manager) => {
      const session = await this.lockOpenSession(manager, ctx, sessionId);
      const signed = type === CashMovementType.CASH_IN ? Math.abs(amount) : -Math.abs(amount);
      if (signed < 0) {
        const expected = await this.expectedCash(manager, session);
        if (expected + signed < -0.001) throw new BadRequestException('Not enough cash in the drawer');
      }
      return this.recordMovement(manager, {
        clinicId: ctx.clinicId,
        sessionId: session.id,
        type,
        method: CashMethod.CASH,
        amount: signed,
        userId: ctx.userId,
        label: label.trim().slice(0, 255),
      });
    });
  }

  async close(ctx: PharmacyContext, sessionId: string, countDetail: Record<string, number>, countedCash?: number, varianceReason?: string) {
    const settings = await this.settings.get(ctx.clinicId);
    const result = await this.dataSource.transaction(async (manager) => {
      const session = await this.lockOpenSession(manager, ctx, sessionId);
      const counted = countedCash ?? countTotal(countDetail);
      const expected = await this.expectedCash(manager, session);
      const variance = Math.round((counted - expected) * 100) / 100;
      if (Math.abs(variance) > Number(settings.cashVarianceTolerance) && !(varianceReason ?? '').trim()) {
        throw new BadRequestException({ code: 'VARIANCE_REASON_REQUIRED', message: 'Explain the cash difference', expected, counted, variance });
      }
      Object.assign(session, {
        status: CashSessionStatus.CLOSED,
        closedById: ctx.userId,
        closedAt: new Date(),
        countDetail,
        countedCash: counted,
        expectedCash: expected,
        variance,
        varianceReason: varianceReason?.trim() || null,
        totals: await this.totalsByType(manager, session.id),
      });
      return manager.save(CashSessionEntity, session);
    });

    if (Math.abs(Number(result.variance)) > Number(settings.cashVarianceTolerance)) {
      const owners: Array<{ user_id: string }> = await this.dataSource.query(
        `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1`,
        [ctx.clinicId],
      );
      if (owners.length) {
        this.events.emit('cash.variance', {
          eventName: 'cash.variance',
          clinicId: ctx.clinicId,
          recipientIds: owners.map((o) => o.user_id),
          channels: [NotificationChannel.IN_APP],
          context: { sessionNumber: result.number, variance: result.variance },
          data: { sessionId: result.id, route: 'Pharmacy-Cash' },
        });
      }
    }
    return this.withLiveTotals(result);
  }

  async list(ctx: PharmacyContext, q: { from?: string; to?: string; userId?: string; format?: 'csv' | 'xlsx' | 'pdf'; page?: number }) {
    const canSeeAll = ctx.isOwner || ctx.permissions.has(staff_permission.PHARMACY_REPORTS);
    const params: unknown[] = [ctx.clinicId];
    const where = ['s.clinic_id = $1'];
    if (!canSeeAll) { params.push(ctx.userId); where.push(`s.opened_by_id = $${params.length}`); }
    else if (q.userId) { params.push(q.userId); where.push(`s.opened_by_id = $${params.length}`); }
    if (q.from) { params.push(q.from); where.push(`s.opened_at >= $${params.length}::date`); }
    if (q.to) { params.push(q.to); where.push(`s.opened_at < ($${params.length}::date + 1)`); }
    // Branch scoping: sessions of the registers of the active branch
    if (ctx.branchId) { params.push(ctx.branchId); where.push(`r.branch_id = $${params.length}`); }
    const sql = `SELECT s.*, r.name AS register_name,
                        NULLIF(TRIM(CONCAT(uo."firstName", ' ', uo."lastName")), '') AS opened_by_name,
                        NULLIF(TRIM(CONCAT(uc."firstName", ' ', uc."lastName")), '') AS closed_by_name
                   FROM pharmacy_cash_session s
                   JOIN pharmacy_cash_register r ON r.id = s.register_id
                   LEFT JOIN "user" uo ON uo.id = s.opened_by_id
                   LEFT JOIN "user" uc ON uc.id = s.closed_by_id
                  WHERE ${where.join(' AND ')}
                  ORDER BY s.opened_at DESC`;
    const rows = (await this.dataSource.query(`${sql} LIMIT 500`, params)).map(mapSessionRow);
    if (q.format) {
      return buildExport(
        rows,
        [
          { header: 'N°', value: (r: any) => r.number },
          { header: 'Caisse', value: (r: any) => r.registerName },
          { header: 'Ouverte par', value: (r: any) => r.openedByName },
          { header: 'Ouverture', value: (r: any) => new Date(r.openedAt).toISOString().replace('T', ' ').slice(0, 16) },
          { header: 'Clôture', value: (r: any) => (r.closedAt ? new Date(r.closedAt).toISOString().replace('T', ' ').slice(0, 16) : '') },
          { header: 'Fond de caisse', value: (r: any) => r.openingFloat },
          { header: 'Attendu', value: (r: any) => r.expectedCash },
          { header: 'Compté', value: (r: any) => r.countedCash },
          { header: 'Écart', value: (r: any) => r.variance },
          { header: 'Motif écart', value: (r: any) => r.varianceReason },
        ],
        `sessions-caisse-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }
    return rows;
  }

  async get(ctx: PharmacyContext, id: string) {
    const session = await this.sessions.findOne({ where: { id, clinicId: ctx.clinicId } });
    if (!session) throw new NotFoundException('Cash session not found');
    if (session.openedById !== ctx.userId && !ctx.isOwner && !ctx.permissions.has(staff_permission.PHARMACY_REPORTS)) {
      throw new ForbiddenException();
    }
    const movements = await this.movements.find({ where: { sessionId: id }, order: { createdAt: 'DESC' } });
    return { ...(await this.withLiveTotals(session)), movements };
  }

  /** Z report (end-of-shift ticket) on 80 mm paper. */
  async zReport(ctx: PharmacyContext, id: string): Promise<StreamableFile> {
    const s = await this.get(ctx, id);
    const [clinic] = await this.dataSource.query(`SELECT name FROM clinic WHERE id = $1`, [ctx.clinicId]);
    const doc = embedFonts(new PDFDocument({ size: [226, 600], margin: 12 }));
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
    const W = 202;
    const line = (label: string, value: string, bold = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      const y = doc.y;
      doc.text(san(label), 12, y, { width: 120 });
      doc.text(san(value), 132, y, { width: 82, align: 'right' });
      doc.moveDown(0.15);
    };
    const sep = () => { doc.moveDown(0.3); doc.moveTo(12, doc.y).lineTo(12 + W, doc.y).dash(2, { space: 2 }).strokeColor('#999').stroke().undash(); doc.moveDown(0.4); };

    doc.font('Helvetica-Bold').fontSize(11).text(san(clinic?.name ?? 'Pharmacie'), { align: 'center', width: W });
    doc.font('Helvetica-Bold').fontSize(9).text('RAPPORT Z — CLÔTURE DE CAISSE', { align: 'center', width: W });
    doc.font('Helvetica').fontSize(8).text(san(`${s.number} · ${s.registerName ?? ''}`), { align: 'center', width: W });
    sep();
    line('Ouverture', fmtDateTime(s.openedAt));
    line('Clôture', s.closedAt ? fmtDateTime(s.closedAt) : 'en cours');
    sep();
    line('Fond de caisse', money(s.openingFloat));
    for (const [k, v] of Object.entries(s.liveTotals.byType)) line(TYPE_LABEL[k] ?? k, money(v));
    sep();
    for (const [k, v] of Object.entries(s.liveTotals.byMethod)) line(`Total ${METHOD_LABEL[k] ?? k}`, money(v));
    sep();
    line('Espèces attendues', money(s.liveTotals.expectedCash), true);
    if (s.countedCash !== null) {
      line('Espèces comptées', money(s.countedCash), true);
      line('Écart', money(Number(s.variance)), true);
      if (s.varianceReason) { doc.font('Helvetica').fontSize(8).text(san(`Motif : ${s.varianceReason}`), 12, doc.y, { width: W }); }
    }
    sep();
    doc.font('Helvetica').fontSize(7.5).text(san(`Ventes : ${s.liveTotals.salesCount}`), { width: W, align: 'center' });
    doc.end();
    return new StreamableFile(await done, { type: 'application/pdf', disposition: `inline; filename="${s.number}.pdf"` });
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private async lockOpenSession(manager: EntityManager, ctx: PharmacyContext, sessionId: string) {
    const session = await manager
      .getRepository(CashSessionEntity)
      .createQueryBuilder('s')
      .setLock('pessimistic_write')
      .where('s.id = :id AND s.clinic_id = :clinicId', { id: sessionId, clinicId: ctx.clinicId })
      .getOne();
    if (!session) throw new NotFoundException('Cash session not found');
    if (session.status !== CashSessionStatus.OPEN) throw new BadRequestException('This cash session is closed');
    if (session.openedById !== ctx.userId && !ctx.isOwner) throw new ForbiddenException('Only the cashier who opened the session can use it');
    return session;
  }

  async expectedCash(manager: EntityManager, session: CashSessionEntity): Promise<number> {
    const [row] = await manager.query(
      `SELECT COALESCE(SUM(amount) FILTER (WHERE method = 'CASH'), 0)::numeric(14,2) AS cash FROM pharmacy_cash_movement WHERE session_id = $1`,
      [session.id],
    );
    return Math.round((Number(session.openingFloat) + Number(row.cash)) * 100) / 100;
  }

  private async totalsByType(manager: EntityManager, sessionId: string): Promise<Record<string, number>> {
    const rows = await manager.query(
      `SELECT type || ':' || method AS k, SUM(amount)::numeric(14,2) AS v FROM pharmacy_cash_movement WHERE session_id = $1 GROUP BY 1`,
      [sessionId],
    );
    return Object.fromEntries(rows.map((r: any) => [r.k, Number(r.v)]));
  }

  private async withLiveTotals(session: CashSessionEntity) {
    const manager = this.dataSource.manager;
    const [byTypeRows, byMethodRows, [sales], [register]] = await Promise.all([
      manager.query(`SELECT type, SUM(amount)::numeric(14,2) AS v FROM pharmacy_cash_movement WHERE session_id = $1 GROUP BY type`, [session.id]),
      manager.query(`SELECT method, SUM(amount)::numeric(14,2) AS v FROM pharmacy_cash_movement WHERE session_id = $1 GROUP BY method`, [session.id]),
      manager.query(`SELECT COUNT(*)::int AS n FROM pharmacy_sale WHERE cash_session_id = $1 AND status <> 'VOIDED'`, [session.id]),
      manager.query(`SELECT name FROM pharmacy_cash_register WHERE id = $1`, [session.registerId]),
    ]);
    return {
      ...session,
      registerName: register?.name ?? null,
      liveTotals: {
        byType: Object.fromEntries(byTypeRows.map((r: any) => [r.type, Number(r.v)])),
        byMethod: Object.fromEntries(byMethodRows.map((r: any) => [r.method, Number(r.v)])),
        expectedCash: await this.expectedCash(manager, session),
        salesCount: Number(sales?.n ?? 0),
      },
    };
  }
}

const TYPE_LABEL: Record<string, string> = {
  SALE: 'Ventes',
  REFUND: 'Remboursements',
  CREDIT_PAYMENT: 'Règlements crédit',
  SUPPLIER_PAYMENT: 'Paiements fournisseurs',
  PETTY_CASH_OUT: 'Sorties de caisse',
  CASH_IN: 'Entrées de caisse',
  BANK_DEPOSIT: 'Versements banque',
};
const METHOD_LABEL: Record<string, string> = { CASH: 'espèces', CARD: 'carte', CHEQUE: 'chèque' };

function mapSessionRow(r: any) {
  return {
    id: r.id,
    number: r.number,
    registerId: r.register_id,
    registerName: r.register_name,
    status: r.status,
    openedById: r.opened_by_id,
    openedByName: r.opened_by_name,
    closedByName: r.closed_by_name,
    openedAt: r.opened_at,
    closedAt: r.closed_at,
    openingFloat: Number(r.opening_float),
    expectedCash: r.expected_cash === null ? null : Number(r.expected_cash),
    countedCash: r.counted_cash === null ? null : Number(r.counted_cash),
    variance: r.variance === null ? null : Number(r.variance),
    varianceReason: r.variance_reason,
  };
}
function money(n: number) {
  return `${(Number(n) || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | /g, ' ')} DA`;
}
function fmtDateTime(d: Date | string) {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}`;
}
