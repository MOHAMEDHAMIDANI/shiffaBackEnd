import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import {
  LeaveCreditTransactionEntity,
  LeaveCreditTransactionType,
} from 'src/doctor_leave/entity/leave_credit_transaction.entity';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';
import { StaffLeaveCreditTransactionEntity, StaffLeaveCreditType } from 'src/clinic_staff/entity/staff_leave_credit.entity';
import { leave_type, staff_status } from 'src/common/enum/all.enum';
import { LeavePolicyEntity } from './leave-policy.entity';
import {
  DEFAULT_LEAVE_POLICY,
  canTake,
  cappedAmount,
  consumesBalance,
  dueAccruals,
  nextAccrual,
  round2,
  type LeavePolicyRules,
} from './leave-rules';

/** A member's leave account: a doctor in one branch, or a staff member. */
export type LeaveAccount = { kind: 'doctor'; associationId: string } | { kind: 'staff'; staffId: string };

/** Event emitted when someone joins a facility: they get what they have earned at once. */
export const LEAVE_MEMBER_JOINED = 'leave.member.joined';

const isUniqueViolation = (e: any) => e?.code === '23505' || /duplicate key/i.test(String(e?.message));

/**
 * One balance engine for doctors and staff. The ledger is the only source of a
 * balance (doctors: last balanceAfter of the branch link; staff: sum of
 * amounts). Earning follows the facility's policy; each period is written once
 * (cycle_key, unique per account), so running it again never adds twice.
 */
@Injectable()
export class LeaveBalanceService {
  private readonly logger = new Logger(LeaveBalanceService.name);

  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  // ─── Policy ────────────────────────────────────────────────────────────────

  /** The facility's policy, created with the defaults when first read. */
  async policyFor(clinicId: string, manager: EntityManager = this.ds.manager): Promise<LeavePolicyEntity> {
    const repo = manager.getRepository(LeavePolicyEntity);
    const found = await repo.findOne({ where: { clinicId } });
    if (found) return found;
    try {
      return await repo.save(repo.create({ clinicId, ...DEFAULT_LEAVE_POLICY }));
    } catch (e) {
      if (isUniqueViolation(e)) return (await repo.findOne({ where: { clinicId } }))!;
      throw e;
    }
  }

  /** The owner changes the policy (checked here: sensible values only). */
  async updatePolicy(clinicId: string, dto: Partial<LeavePolicyRules>, userId: string): Promise<LeavePolicyEntity> {
    const p = await this.policyFor(clinicId);
    const num = (v: unknown, min: number, max: number, field: string) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < min || n > max) throw new BadRequestException({ code: 'LEAVE_POLICY_INVALID', field, message: `${field} must be between ${min} and ${max}` });
      return round2(n);
    };
    if (dto.annualDays !== undefined) p.annualDays = num(dto.annualDays, 0, 60, 'annualDays');
    if (dto.accrual !== undefined) {
      if (!['MONTHLY', 'YEARLY'].includes(dto.accrual)) throw new BadRequestException({ code: 'LEAVE_POLICY_INVALID', field: 'accrual', message: 'accrual must be MONTHLY or YEARLY' });
      p.accrual = dto.accrual;
    }
    if (dto.maxBalance !== undefined) p.maxBalance = num(dto.maxBalance, 0, 120, 'maxBalance');
    if (dto.advanceDays !== undefined) p.advanceDays = num(dto.advanceDays, 0, 30, 'advanceDays');
    if (dto.consumingTypes !== undefined) {
      const all = Object.values(leave_type) as string[];
      if (!Array.isArray(dto.consumingTypes) || dto.consumingTypes.some((t) => !all.includes(t))) {
        throw new BadRequestException({ code: 'LEAVE_POLICY_INVALID', field: 'consumingTypes', message: 'unknown leave type' });
      }
      p.consumingTypes = [...new Set(dto.consumingTypes)];
    }
    if (p.maxBalance < p.annualDays / 12) throw new BadRequestException({ code: 'LEAVE_POLICY_INVALID', field: 'maxBalance', message: 'maxBalance is below one month of leave' });
    p.updatedBy = userId;
    return this.ds.getRepository(LeavePolicyEntity).save(p);
  }

  // ─── Accounts ──────────────────────────────────────────────────────────────

  /** Facility, join day and whether the account is active. */
  async accountInfo(account: LeaveAccount, manager: EntityManager = this.ds.manager): Promise<{ clinicId: string; joinDate: Date; active: boolean } | null> {
    if (account.kind === 'doctor') {
      const a = await manager.getRepository(DoctorBranchAssociationEntity).findOne({ where: { id: account.associationId }, relations: ['branch'] });
      const clinicId = (a as any)?.branch?.clinicId;
      if (!a || !clinicId) return null;
      return { clinicId, joinDate: new Date((a as any).contractStartDate || a.createdAt), active: a.isActive !== false };
    }
    const s = await manager.getRepository(ClinicStaffEntity).findOne({ where: { id: account.staffId } });
    if (!s) return null;
    return { clinicId: s.clinicId, joinDate: new Date((s as any).hiredAt || (s as any).createdAt), active: s.status !== staff_status.INACTIVE };
  }

  /** Current balance, from the ledger. */
  async balance(account: LeaveAccount, manager: EntityManager = this.ds.manager): Promise<number> {
    if (account.kind === 'doctor') {
      const last = await manager.getRepository(LeaveCreditTransactionEntity).findOne({
        where: { branchAssociationId: account.associationId },
        order: { createdAt: 'DESC' } as any,
      });
      return round2(Number(last?.balanceAfter ?? 0));
    }
    const r = await manager
      .getRepository(StaffLeaveCreditTransactionEntity)
      .createQueryBuilder('tx')
      .select('COALESCE(SUM(tx.amount), 0)', 'b')
      .where('tx.staffId = :id', { id: account.staffId })
      .getRawOne();
    return round2(Number(r?.b ?? 0));
  }

  /**
   * Writes one ledger row (doctor: locked running balance + cached column).
   * Returns null when the cycle key is already there (written by someone else).
   */
  async post(
    account: LeaveAccount,
    entry: { amount: number; kind: 'accrual' | 'adjust' | 'debit' | 'return'; reason: string; cycleKey?: string | null; leaveRequestId?: string | null; reversedId?: string | null; by?: string | null; doctorId?: string },
    manager: EntityManager = this.ds.manager,
  ): Promise<{ balance: number } | null> {
    const run = async (m: EntityManager) => {
      if (account.kind === 'doctor') {
        const repo = m.getRepository(LeaveCreditTransactionEntity);
        const last = await repo
          .createQueryBuilder('txn')
          .where('txn.branchAssociationId = :id', { id: account.associationId })
          .orderBy('txn.createdAt', 'DESC')
          .setLock('pessimistic_write')
          .getOne();
        let doctorId = entry.doctorId;
        if (!doctorId) {
          const a = await m.getRepository(DoctorBranchAssociationEntity).findOne({ where: { id: account.associationId } });
          doctorId = a?.doctorId;
        }
        const balanceAfter = round2(Number(last?.balanceAfter ?? 0) + entry.amount);
        const type = {
          accrual: LeaveCreditTransactionType.ACCRUAL,
          adjust: LeaveCreditTransactionType.ADJUSTMENT,
          debit: LeaveCreditTransactionType.DEDUCTION,
          return: LeaveCreditTransactionType.REVERSAL,
        }[entry.kind];
        await repo.save(
          repo.create({
            doctorId,
            branchAssociationId: account.associationId,
            change: round2(entry.amount),
            balanceAfter,
            transactionType: type,
            reason: entry.reason,
            cycleKey: entry.cycleKey ?? null,
            leaveRequestId: entry.leaveRequestId ?? undefined,
            reversedTransactionId: entry.reversedId ?? undefined,
            createdBy: entry.by ?? undefined,
          } as any),
        );
        await m.update(DoctorBranchAssociationEntity, account.associationId, { leaveCredits: balanceAfter } as any);
        return { balance: balanceAfter };
      }
      const repo = m.getRepository(StaffLeaveCreditTransactionEntity);
      const type = entry.kind === 'debit' || (entry.kind === 'adjust' && entry.amount < 0) ? StaffLeaveCreditType.DEDUCT : StaffLeaveCreditType.GRANT;
      await repo.save(
        repo.create({ staffId: account.staffId, amount: round2(entry.amount), transactionType: type, reason: entry.reason, cycleKey: entry.cycleKey ?? null, grantedById: entry.by ?? null } as any),
      );
      return { balance: await this.balance(account, m) };
    };
    try {
      return manager.queryRunner?.isTransactionActive ? await run(manager) : await this.ds.transaction(run);
    } catch (e) {
      if (entry.cycleKey && isUniqueViolation(e)) return null;
      throw e;
    }
  }

  // ─── Earning ───────────────────────────────────────────────────────────────

  /**
   * Adds what the account has earned and not yet received (caught up if the
   * nightly run missed days), capped at the policy's maximum. Accounts whose
   * ledger started before the facility's policy keep their balance and earn
   * from the policy's start (they already received their initial days).
   */
  async accrue(account: LeaveAccount, asOf: Date = new Date()): Promise<{ added: number; balance: number }> {
    const info = await this.accountInfo(account);
    if (!info || !info.active) return { added: 0, balance: info ? await this.balance(account) : 0 };
    const policy = await this.policyFor(info.clinicId);
    const keys = await this.ledgerKeys(account);
    const legacy = await this.hasRowsBefore(account, policy.createdAt);
    const due = dueAccruals(policy, info.joinDate, asOf, { from: legacy ? policy.createdAt : null, done: keys });
    let balance = await this.balance(account);
    let added = 0;
    for (const d of due) {
      const amount = cappedAmount(d.amount, balance, policy.maxBalance);
      const label = policy.accrual === 'YEARLY' ? 'Droits annuels' : 'Droits du mois';
      // a capped period is still written (0 day) so it is not earned again later
      const res = await this.post(account, {
        amount,
        kind: 'accrual',
        cycleKey: d.key,
        reason: amount < d.amount ? `${label} (plafond ${policy.maxBalance} j atteint)` : label,
      });
      if (res) {
        balance = res.balance;
        added = round2(added + amount);
      }
    }
    return { added, balance };
  }

  private async ledgerKeys(account: LeaveAccount): Promise<Set<string>> {
    const rows =
      account.kind === 'doctor'
        ? await this.ds.getRepository(LeaveCreditTransactionEntity).find({ where: { branchAssociationId: account.associationId, cycleKey: Not(IsNull()) } as any, select: ['cycleKey'] as any })
        : await this.ds.getRepository(StaffLeaveCreditTransactionEntity).find({ where: { staffId: account.staffId, cycleKey: Not(IsNull()) } as any, select: ['cycleKey'] as any });
    return new Set(rows.map((r: any) => r.cycleKey as string));
  }

  private async hasRowsBefore(account: LeaveAccount, before: Date): Promise<boolean> {
    const qb =
      account.kind === 'doctor'
        ? this.ds.getRepository(LeaveCreditTransactionEntity).createQueryBuilder('t').where('t.branchAssociationId = :id', { id: account.associationId })
        : this.ds.getRepository(StaffLeaveCreditTransactionEntity).createQueryBuilder('t').where('t.staffId = :id', { id: account.staffId });
    return (await qb.andWhere('t.createdAt < :before', { before }).getCount()) > 0;
  }

  /** Someone joined: their first days at once (and the rest the nightly run catches up). */
  @OnEvent(LEAVE_MEMBER_JOINED, { async: true })
  async onJoined(account: LeaveAccount) {
    try {
      await this.accrue(account);
    } catch (e: any) {
      // the nightly run retries
      this.logger.warn(`Leave days on joining not added yet (${JSON.stringify(account)}): ${e.message}`);
    }
  }

  /** Every active account (optionally of one facility). Used nightly and by the backfill. */
  async accrueAll(asOf: Date = new Date(), clinicId?: string): Promise<{ accounts: number; credited: number; days: number }> {
    const assocs = await this.ds
      .getRepository(DoctorBranchAssociationEntity)
      .createQueryBuilder('a')
      .innerJoin('a.branch', 'b')
      .select(['a.id'])
      .where('(a.isActive = true OR a.isActive IS NULL)')
      .andWhere(clinicId ? 'b.clinicId = :clinicId' : '1=1', { clinicId })
      .getMany();
    const staff = await this.ds.getRepository(ClinicStaffEntity).find({
      where: { status: In([staff_status.ACTIVE, staff_status.ON_LEAVE]), ...(clinicId ? { clinicId } : {}) },
      select: ['id'],
    });
    const accounts: LeaveAccount[] = [
      ...assocs.map((a) => ({ kind: 'doctor' as const, associationId: a.id })),
      ...staff.map((s) => ({ kind: 'staff' as const, staffId: s.id })),
    ];
    let credited = 0;
    let days = 0;
    for (const acc of accounts) {
      try {
        const r = await this.accrue(acc, asOf);
        if (r.added > 0) {
          credited++;
          days = round2(days + r.added);
        }
      } catch (e: any) {
        this.logger.error(`Leave earning failed for ${JSON.stringify(acc)}: ${e.message}`);
      }
    }
    return { accounts: accounts.length, credited, days };
  }

  /** Daily at 02:00 (central cron): what everyone earned since yesterday. */
  @OnEvent('cron.leave.annual-renewal')
  async nightly(payload?: { asOfDate?: string }) {
    const asOf = payload?.asOfDate ? new Date(payload.asOfDate) : new Date();
    const r = await this.accrueAll(asOf);
    this.logger.log(`Leave earning: ${r.credited}/${r.accounts} accounts credited, ${r.days} day(s)`);
  }

  // ─── Taking leave ──────────────────────────────────────────────────────────

  /** Refuses a leave the balance cannot cover (only for leave types that use the balance). */
  assertCanTake(policy: LeavePolicyRules, leaveType: string, balance: number, days: number) {
    if (!consumesBalance(policy, leaveType)) return;
    if (!canTake(policy, balance, days)) {
      throw new BadRequestException({
        code: 'LEAVE_CREDITS_INSUFFICIENT',
        message: `Insufficient leave credits. Available: ${balance} days, Requested: ${days} days`,
        available: balance,
        requested: days,
      });
    }
  }

  /**
   * The signed-in member's leave accounts: a doctor has one per branch, staff one
   * per facility. Each with its balance, the facility's rules and next earning.
   */
  async mySummaries(userId: string) {
    const out: any[] = [];
    const assocs: any[] = await this.ds.query(
      `SELECT a.id, a.branch_id AS "branchId", b.clinic_id AS "clinicId", b.address AS "branchAddress", c.name AS "clinicName"
         FROM doctor_branch_associations a
         JOIN doctor d ON d.id = a.doctor_id
         JOIN clinic_branch b ON b.id = a.branch_id
         JOIN clinic c ON c.id = b.clinic_id
        WHERE d.user_id = $1 AND (a."isActive" = true OR a."isActive" IS NULL)`,
      [userId],
    );
    for (const a of assocs) {
      const s = await this.summary({ kind: 'doctor', associationId: a.id });
      if (s) out.push({ kind: 'doctor', accountId: a.id, branchId: a.branchId, branchAddress: a.branchAddress, clinicName: a.clinicName, ...s });
    }
    const staff = await this.ds.getRepository(ClinicStaffEntity).find({ where: { userId, status: In([staff_status.ACTIVE, staff_status.ON_LEAVE]) } as any });
    for (const st of staff) {
      const s = await this.summary({ kind: 'staff', staffId: st.id });
      const [c] = await this.ds.query(`SELECT name FROM clinic WHERE id = $1`, [st.clinicId]);
      if (s) out.push({ kind: 'staff', accountId: st.id, branchId: st.branchId ?? null, clinicName: c?.name ?? null, ...s });
    }
    return out;
  }

  /** The history of one of the caller's own accounts (earned, taken, given back, adjusted). */
  async myHistory(userId: string, kind: 'doctor' | 'staff', accountId: string) {
    if (kind === 'doctor') {
      const [own] = await this.ds.query(
        `SELECT 1 FROM doctor_branch_associations a JOIN doctor d ON d.id = a.doctor_id WHERE a.id = $1 AND d.user_id = $2`,
        [accountId, userId],
      );
      if (!own) throw new NotFoundException('Leave account not found');
      return this.ds.query(
        `SELECT id, "change"::float AS amount, "balanceAfter"::float AS "balanceAfter", "transactionType" AS type, cycle_key AS "cycleKey", reason, "createdAt" AS "createdAt"
           FROM leave_credit_transactions WHERE branch_association_id = $1 ORDER BY "createdAt" DESC LIMIT 200`,
        [accountId],
      );
    }
    const [own] = await this.ds.query(`SELECT 1 FROM clinic_staff WHERE id = $1 AND user_id = $2`, [accountId, userId]);
    if (!own) throw new NotFoundException('Leave account not found');
    return this.ds.query(
      `SELECT id, amount::float AS amount, "transactionType" AS type, cycle_key AS "cycleKey", reason, "createdAt" AS "createdAt"
         FROM staff_leave_credit_transaction WHERE staff_id = $1 ORDER BY "createdAt" DESC LIMIT 200`,
      [accountId],
    );
  }

  /** Balance, policy and next earning of one account (for "Mon espace"). */
  async summary(account: LeaveAccount, asOf: Date = new Date()) {
    const info = await this.accountInfo(account);
    if (!info) return null;
    const policy = await this.policyFor(info.clinicId);
    const next = nextAccrual(policy, info.joinDate, asOf);
    return {
      balance: await this.balance(account),
      clinicId: info.clinicId,
      joinDate: info.joinDate,
      next: next ? { date: next.date, amount: next.amount } : null,
      policy: policyView(policy),
    };
  }
}

/** What the screens need of a policy. */
export function policyView(p: LeavePolicyEntity | LeavePolicyRules) {
  return {
    annualDays: Number(p.annualDays),
    accrual: p.accrual,
    maxBalance: Number(p.maxBalance),
    consumingTypes: p.consumingTypes,
    advanceDays: Number(p.advanceDays),
  };
}
