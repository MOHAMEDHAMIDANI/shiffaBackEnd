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
    const lastTransaction = await this.repository.findOne({
      where: { branchAssociationId },
      order: { createdAt: 'DESC' },
    });
    return lastTransaction?.balanceAfter ?? 0;
  }

  /**
   * Get current balance for a doctor across all branches
   */
  async getDoctorTotalBalance(doctorId: string): Promise<number> {
    const result = await this.repository
      .createQueryBuilder('txn')
      .select(
        'DISTINCT ON (txn.branch_association_id) txn.balance_after',
        'balance',
      )
      .where('txn.doctor_id = :doctorId', { doctorId })
      .orderBy('txn.branch_association_id')
      .addOrderBy('txn.created_at', 'DESC')
      .getRawMany();

    return result.reduce((sum, row) => sum + (row.balance ?? 0), 0);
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
    const lastTransaction = await manager
      .getRepository(LeaveCreditTransactionEntity)
      .createQueryBuilder('txn')
      .where('txn.branch_association_id = :branchAssociationId', {
        branchAssociationId: input.branchAssociationId,
      })
      .orderBy('txn.created_at', 'DESC')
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
      order: { createdAt: 'DESC' },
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
