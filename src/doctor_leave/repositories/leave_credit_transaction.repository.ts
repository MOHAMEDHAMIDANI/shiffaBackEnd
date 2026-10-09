import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, EntityManager } from 'typeorm';
import {
  LeaveCreditTransactionEntity,
  LeaveCreditTransactionType,
} from '../entity/leave_credit_transaction.entity';

export interface CreateTransactionInput {
  doctorId: string;
  branchAssociationId: string;
  change: number;
  transactionType: LeaveCreditTransactionType;
  reason?: string;
  leaveRequestId?: string;
  reversedTransactionId?: string;
  createdBy?: string;
}

@Injectable()
export class LeaveCreditTransactionRepository {
  constructor(
    @InjectRepository(LeaveCreditTransactionEntity)
    private readonly repository: Repository<LeaveCreditTransactionEntity>,
  ) {}

  /**
   * Get current balance for a branch association
   */
  async getCurrentBalance(branchAssociationId: string): Promise<number> {
    // DB column is "createdAt" (camelCase) — no naming strategy was applied at migration time
    const lastTransaction = await this.repository.findOne({
      where: { branchAssociationId },
      order: { createdAt: 'DESC' } as any,
    });
    return lastTransaction?.balanceAfter ?? 0;
  }

  /**
   * Get current balance for a doctor across all branches
   */
  async getDoctorTotalBalance(doctorId: string): Promise<number> {
    // Use entity property names (camelCase) — this DB was created without a naming strategy
    const result = await this.repository
      .createQueryBuilder('txn')
      .select(
        'DISTINCT ON (txn.branchAssociationId) txn.balanceAfter',
        'balance',
      )
      .where('txn.doctorId = :doctorId', { doctorId })
      .orderBy('txn.branchAssociationId')
      .addOrderBy('txn.createdAt', 'DESC')
      .getRawMany();

    return result.reduce((sum, row) => sum + (Number(row.balance) ?? 0), 0);
  }

  /**
   * Create a transaction and update the cached balance atomically
   * Uses pessimistic locking to prevent race conditions
   */
  async createTransactionWithLock(
    input: CreateTransactionInput,
    manager: EntityManager,
  ): Promise<LeaveCreditTransactionEntity> {
    // Get the last transaction with lock to prevent concurrent modifications
    // NOTE: This DB uses camelCase column names (no naming strategy applied at migration time)
    const lastTransaction = await manager
      .getRepository(LeaveCreditTransactionEntity)
      .createQueryBuilder('txn')
      .where('txn.branchAssociationId = :branchAssociationId', {
        branchAssociationId: input.branchAssociationId,
      })
      .orderBy('txn.createdAt', 'DESC')
      .setLock('pessimistic_write')
      .getOne();

    const currentBalance = lastTransaction?.balanceAfter ?? 0;
    const newBalance = currentBalance + input.change;

    const transaction = manager.create(LeaveCreditTransactionEntity, {
      doctorId: input.doctorId,
      branchAssociationId: input.branchAssociationId,
      change: input.change,
      balanceAfter: newBalance,
      transactionType: input.transactionType,
      reason: input.reason,
      leaveRequestId: input.leaveRequestId,
      reversedTransactionId: input.reversedTransactionId,
      createdBy: input.createdBy,
    });

    return manager.save(transaction);
  }

  /**
   * Create transaction without manager (for non-critical operations)
   */
  async createTransaction(
    input: CreateTransactionInput,
  ): Promise<LeaveCreditTransactionEntity> {
    const currentBalance = await this.getCurrentBalance(
      input.branchAssociationId,
    );
    const newBalance = currentBalance + input.change;

    const transaction = this.repository.create({
      ...input,
      balanceAfter: newBalance,
    });

    return this.repository.save(transaction);
  }

  /**
   * Get transaction history for a branch association
   */
  async getTransactionHistory(
    branchAssociationId: string,
    options: { skip?: number; take?: number } = {},
  ): Promise<{ data: LeaveCreditTransactionEntity[]; total: number }> {
    const { skip = 0, take = 50 } = options;

    const [data, total] = await this.repository.findAndCount({
      where: { branchAssociationId },
      // Use the entity property name that maps to the actual DB column "createdAt"
      order: { createdAt: 'DESC' } as any,
      skip,
      take,
      relations: ['leaveRequest'],
    });

    return { data, total };
  }

  /**
   * Get transactions for a specific leave request
   */
  async getTransactionsForLeave(
    leaveRequestId: string,
  ): Promise<LeaveCreditTransactionEntity[]> {
    return this.repository.find({
      where: { leaveRequestId },
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Find deduction transaction for reversal
   */
  async findDeductionForLeave(
    leaveRequestId: string,
    branchAssociationId: string,
  ): Promise<LeaveCreditTransactionEntity | null> {
    return this.repository.findOne({
      where: {
        leaveRequestId,
        branchAssociationId,
        transactionType: LeaveCreditTransactionType.DEDUCTION,
      },
    });
  }
}
